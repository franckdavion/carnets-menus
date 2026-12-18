/* ---------- accounts and cloud (Supabase): shared recipe book, private space per member, admin ---------- */
const SB_URL="https://cluqleqbbidozpioekog.supabase.co",SB_KEY="sb_publishable_aqFMnHwdC6XpnuR3kQJqZQ_AJfMwJyS";
const SHARED_F=["name","cat","cats","time","serves","ing","steps","image","tags","source"],PRIV_F=["fav","ratings","photo","pick","noAuto","autoIdx","noPh","viewServ","autoPick","modes"];
/* Colonnes de recipes_with_author réellement consommées par applyRecipeRow / mergeRecipeShared.
   Liste = vue entière aujourd'hui (pas de réduction de payload vs *) ; explicite pour bloquer
   d'éventuelles colonnes lourdes ajoutées plus tard à la vue. */
const RECIPE_PULL_COLS="id,legacy_id,author_id,author_pseudo,name,cat,cats,time,serves,ing,steps,image,photo_path,tags,source,created_at,updated_at";
let cloud={sb:null,user:null,profile:null,admin:false,busy:false,members:null,msg:"",syncErr:"",initErr:""},acctMode="login",cloudT=null;
let sheetBack=[], sheetPrev=new Set();
function clearSheetBack(){sheetBack=[];}
function loadSb(){return window.supabase?Promise.resolve(window.supabase):new Promise((ok,ko)=>{const sc=document.createElement("script");sc.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";sc.onload=()=>ok(window.supabase);sc.onerror=ko;document.head.appendChild(sc);});}
async function sbc(){if(cloud.sb)return cloud.sb;const S=await loadSb();cloud.sb=S.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,storageKey:"cm_sb_auth"}});return cloud.sb;}
const cloudOn=()=>!!(cloud.user&&cloud.profile&&cloud.profile.status==="active");
function cloudCarnet(){return cloudOn();}
if(typeof cmStartCopyWatch==="function")cmStartCopyWatch(window);
let cloudInitFlight=null,cloudAuthListener=false,cloudAuthSub=null;
function ensureCloudAuthListener(sb){
  if(cloudAuthListener||!sb||!sb.auth||typeof sb.auth.onAuthStateChange!=="function")return;
  cloudAuthListener=true;
  const res=sb.auth.onAuthStateChange((ev,ses)=>{if(ev==="SIGNED_OUT"||ev==="SIGNED_IN")cloudSession(ses);});
  cloudAuthSub=(res&&res.data&&res.data.subscription)||null;
}
async function cloudInit(){if(typeof cmDemoRepas==="function"&&cmDemoRepas())return;if(!LS.get("cm_sb_auth",null)&&!localStorage.getItem("cm_sb_auth"))return;
  if(cloudInitFlight)return cloudInitFlight;
  cloudInitFlight=(async()=>{
    cloud.initErr="";
    const sb=await sbc();const{data}=await sb.auth.getSession();await cloudSession(data.session);
    ensureCloudAuthListener(sb);
  })();
  try{await cloudInitFlight;}catch(e){cloud.initErr=(e&&e.message)||String(e||"init");throw e;}finally{cloudInitFlight=null;}}
let cloudSessionQ=Promise.resolve();
function cmMaisonneeEmbedSync(){
  try{return window.parent!==window&&!!new URLSearchParams(location.search).get("arriere-plan");}
  catch(e){return false;}
}
async function cloudSession(ses){
  const run=async()=>{
  if(typeof cm96StopRealtime==="function")cm96StopRealtime();cloud.user=ses&&ses.user||null;cloud.profile=null;cloud.admin=false;
  if(cloud.user){try{const{data}=await cloud.sb.from("profiles").select("*").eq("id",cloud.user.id).single();cloud.profile=data||null;cloud.admin=!!(data&&data.role==="admin"&&data.status==="active");
      if(!(typeof cmDiagOutboundSuspended==="function"&&cmDiagOutboundSuspended()))
        cloud.sb.from("profiles").update({last_seen:new Date().toISOString()}).eq("id",cloud.user.id).then(()=>{});}catch(e){}
    cloud.owner=null;try{const{data:o,error:oe}=await cloud.sb.rpc("shared_carnet_owner");if(!oe&&o)cloud.owner=o;}catch(e){}}
  setAcctLine();if(!$("#acctSheet").hidden)renderAcct();if(cloudOn()){
    const embed=cmMaisonneeEmbedSync(),diag=typeof cmDiagOutboundSuspended==="function"&&cmDiagOutboundSuspended(),dirty=!!LS.get("cm_cloud_dirty",false);
    if(embed&&!dirty&&!diag){
      const m=$("#ac-sync");if(m)m.textContent="⏳ Lecture cloud…";
      try{await cloudPull();LS.set("cm_cloud_at",Date.now());cloud.msg="";cloud.syncErr="";if(m)m.textContent="✓ À jour · "+new Date().toLocaleTimeString("fr-FR");}
      catch(e){cloud.syncErr=(e&&e.message)||"réseau ?";throw e;}
    }else if(embed&&dirty&&!diag){
      const m=$("#ac-sync");if(m)m.textContent="⏳ Envoi des modifications…";
      try{await cloudPush();await cmPushSettled();
      if(LS.get("cm_cloud_dirty",false)&&!cmOnlyRecipeFailure()&&!(typeof cmHasShopPending==="function"&&cmHasShopPending()&&!(typeof cmHasMenuPending==="function"&&cmHasMenuPending()))){
        /* envoi pas encore terminé à la réouverture : on ne lit pas ici (rien n'est écrasé), mais on ne fait PAS échouer l'initialisation.
           Le Carnet devient « prêt » ; la synchronisation des courses (cloudSync) renvoie puis lit, avec ses propres réessais. */
        cloud.syncErr=cloud.syncErr||"push_pending";if(m)m.textContent="⏳ Envoi des modifications…";
      }else{
      if(m)m.textContent="⏳ Lecture cloud…";await cloudPull();LS.set("cm_cloud_at",Date.now());cloud.msg="";cloud.syncErr="";if(m)m.textContent="✓ À jour · "+new Date().toLocaleTimeString("fr-FR");}}
      catch(e){cloud.syncErr=(e&&e.message)||"réseau ?";throw e;}
    }else await cloudSync();
    cm96StartRealtime();}};
  const p=cloudSessionQ.then(run,run);
  cloudSessionQ=p.catch(()=>{});
  return p;
}
// tools only for the administrator's own setup (GitHub sync, Google Agenda): hidden for the other members
function applyRoleUi(){const isAdmin=!!cloud.admin;document.querySelectorAll(".admin-only").forEach(el=>el.hidden=!isAdmin);}
function setAcctLine(){applyRoleUi();const el=$("#setAcct");if(el)el.textContent=cloud.user?(cloud.profile?`${cloud.profile.pseudo}${cloud.admin?" · 👑 admin":""}${cloud.profile.status==="pending"?" · en attente de validation":cloud.profile.status==="blocked"?" · bloqué":" · synchronisé"}${sharedCarnet()?" · carnet commun du foyer":""}`:"connecté"):"connexion, base de recettes commune";}
function renderAcct(){const b=$("#acctBody");const u=cloud.user,p=cloud.profile;
  if(cloudOn())cloud.sb.from("recipes").select("id",{count:"exact",head:true}).then(({count})=>{const el=$("#ac-count");if(el&&count!=null)el.textContent=`📚 Base commune : ${count} recettes · sur ce téléphone : ${Object.keys(recipes).length}`;});
  if(!u){b.innerHTML=`<p class="muted" style="margin:0;font-size:14px">Avec un compte, vous retrouvez vos menus, courses, cave et favoris sur n'importe quel téléphone, et vous partagez la base de recettes commune avec les membres. Vos menus et courses restent privés : personne d'autre ne peut les voir.</p>
    <div class="row">${[["login","Se connecter"],["signup","Créer un compte"]].map(([v,l])=>`<button type="button" class="chip" data-act="acctMode" data-v="${v}" aria-pressed="${acctMode===v}">${l}</button>`).join("")}</div>
    ${acctMode==="signup"?`<label class="field"><span class="label">Pseudo (affiché sur vos recettes)</span><input id="ac-pseudo" autocomplete="nickname" placeholder="Ex. Franck"></label>`:""}
    <label class="field"><span class="label">E-mail</span><input id="ac-mail" type="email" autocomplete="email" inputmode="email"></label>
    <label class="field"><span class="label">Mot de passe${acctMode==="signup"?" (8 caractères minimum)":""}</span><input id="ac-pass" type="password" autocomplete="${acctMode==="signup"?"new-password":"current-password"}"></label>
    <button type="button" class="btn primary" data-act="acctGo">${acctMode==="signup"?"Créer mon compte":"Se connecter"}</button><div class="muted" id="ac-msg" style="font-size:13px">${esc(cloud.msg||"")}</div>`;return;}
  const st=p?p.status:"";
  b.innerHTML=`<div class="note">Connecté : <b>${esc(p?p.pseudo:u.email)}</b>${cloud.admin?" · 👑 administrateur":""}<br><small class="muted">${esc(u.email||"")}</small></div>
    ${st==="pending"?`<div class="note">⏳ Votre compte attend la validation de l'administrateur. Vous pourrez ensuite accéder à la base commune.</div>`:st==="blocked"?`<div class="note">⛔ Ce compte est bloqué par l'administrateur.</div>`:""}
    ${p?`<label class="field"><span class="label">Pseudo</span><div class="row" style="flex-wrap:nowrap;gap:8px"><input id="ac-pseudo2" value="${esc(p.pseudo)}" style="flex:1;min-width:0"><button type="button" class="btn" data-act="acctPseudo">OK</button></div></label>`:""}
    ${cloudOn()?`<div class="muted" style="font-size:13px" id="ac-count"></div><div class="row"><button type="button" class="btn" data-act="acctSync">🔄 Synchroniser maintenant</button></div><div class="muted" style="font-size:13px" id="ac-sync">${esc(cloud.msg||LS.get("cm_cloud_at","")&&"Dernière synchro : "+new Date(LS.get("cm_cloud_at",0)).toLocaleString("fr-FR")||"")}</div>`:""}
    ${cloud.admin?`<div class="field" style="border-top:1px solid var(--line);padding-top:12px"><span class="label">👑 Administration</span>
      <button type="button" class="btn" data-act="acctMigrate">📤 Envoyer toutes mes recettes dans la base commune</button>
      <button type="button" class="btn" data-act="acctMembers">👥 Gérer les membres</button><div id="memList">${membersHtml()}</div></div>`:""}
    <button type="button" class="btn ghost" data-act="acctOut" style="align-self:flex-start">Se déconnecter</button>`;}
async function acctSubmit(){const mail=$("#ac-mail").value.trim(),pass=$("#ac-pass").value,m=$("#ac-msg");
  if(!/.+@.+\..+/.test(mail)||pass.length<(acctMode==="signup"?8:1)){m.textContent="Vérifiez l'e-mail et le mot de passe.";return;}
  m.textContent="⏳ …";try{const sb=await sbc();
    if(acctMode==="signup"){const ps=$("#ac-pseudo").value.trim();if(ps.length<2){m.textContent="Choisissez un pseudo (2 lettres minimum).";return;}
      const{data,error}=await sb.auth.signUp({email:mail,password:pass,options:{data:{pseudo:ps},emailRedirectTo:APP_URL}});if(error)throw error;
      if(!data.session){cloud.msg="✉️ Un e-mail de confirmation vient de partir : cliquez sur le lien qu'il contient, puis revenez vous connecter.";acctMode="login";renderAcct();return;}
      await cloudSession(data.session);}
    else{const{data,error}=await sb.auth.signInWithPassword({email:mail,password:pass});if(error)throw error;await cloudSession(data.session);}
    cloud.msg="";ensureCloudAuthListener(sb);}
  catch(e){m.textContent=/Invalid login/i.test(e.message||"")?"E-mail ou mot de passe incorrect.":/confirm/i.test(e.message||"")?"Confirmez d'abord votre e-mail (lien reçu par mail).":/registered|exists/i.test(e.message||"")?"Ce compte existe déjà : connectez-vous.":"Échec : "+(e.message||"réseau ?");}}
async function cloudSignOut(){cm96StopRealtime();try{cmCorr.clear();}catch(e){}try{await cloud.sb.auth.signOut();}catch(e){}cloud.user=null;cloud.profile=null;cloud.admin=false;setAcctLine();renderAcct();toast("Déconnecté · vos données restent sur ce téléphone");}
async function savePseudo(){const v=$("#ac-pseudo2").value.trim();if(v.length<2)return;const{error}=await cloud.sb.from("profiles").update({pseudo:v}).eq("id",cloud.user.id);if(error){toast("Pseudo non enregistré");return;}cloud.profile.pseudo=v;setAcctLine();toast("Pseudo enregistré");}
// what of a recipe is shared (in the common book) and what stays private (favourite, ratings, own photo…)
const sharedOf=r=>{const o={};SHARED_F.forEach(k=>{if(r[k]!==undefined)o[k]=r[k];});return o;};
const hashOf=o=>stepHash(J(o));
function recipeCloudOwnerId(id,r,existAuthors){const a=r&&r.cloudAuthor;if(a)return a;if(existAuthors&&existAuthors.has(id))return existAuthors.get(id);return null;}
function canCloudPushRecipe(id,r,existAuthors){if(!r||r.shared)return false;if(cloud.admin)return true;if(!cloud.user)return false;const uid=cloud.user.id,owner=recipeCloudOwnerId(id,r,existAuthors);if(existAuthors&&existAuthors.has(id))return owner===uid;if(owner&&owner!==uid)return false;return true;}
// Un identifiant local qui est en fait l'identifiant de base d'une recette (ou « c-<identifiant> ») n'est qu'un alias d'affichage : ne jamais le publier comme nouvelle recette (doublons).
function cloudAliasId(id,existAuthors,baseIds){if(existAuthors.has(id))return false;const k=String(id);return baseIds.has(k)||(k.startsWith("c-")&&baseIds.has(k.slice(2)));}
function myCloudRecipe(id){const r=recipes[id];if(!r||r.shared)return false;if(cloud.admin)return true;if(!cloud.user)return false;const uid=cloud.user.id;if(r.cloudAuthor)return r.cloudAuthor===uid;if(r.variantOf||String(id).startsWith("variante-"))return true;const H=LS.get("cm_cloudhash",{});if(H.__all)return true;return!H[id]&&!!r.createdAt;}
let cloudPushAgain=false,cloudPushRetry=0,cloudPushRetryT=null;
function cmCloudTellParent(){
  try{
    if(window.parent===window)return;
    window.parent.postMessage({type:"cm-cloud-status",dirty:!!LS.get("cm_cloud_dirty",false),at:LS.get("cm_cloud_at",0)||0,msg:cloud.msg||""},location.origin);
  }catch(e){}
}
function cmDiagSuspended(){return typeof cmDiagOutboundSuspended==="function"&&cmDiagOutboundSuspended();}
function cmNoteRecoverShopFieldsIfNeeded(){
  if(typeof cmNoteField!=="function")return;
  const bm=(cloudBase&&cloudBase.menu)||{},sm=shareMenu();
  ["have","checked","checkedQty","bought","missed","shopBoughtUntil","shopDays","shopViewDays","trips","buyLog"].forEach(f=>{
    if(J(sm[f]||null)===J(bm[f]||null))return;
    cmNoteField(f,bm[f],sm[f]);
  });
}
function cloudSoon(){if(cmDemoRepas()||!cloudOn())return;if(cmDiagSuspended())return;if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier()){mzCloudFirst.refuse();return;}LS.set("cm_cloud_dirty",true);cmCloudTellParent();clearTimeout(cloudT);cloudT=setTimeout(()=>cloudPush(),400);}
function cloudNow(){if(cmDemoRepas()||!cloudOn())return;if(cmDiagSuspended())return;if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier()){mzCloudFirst.refuse();return;}LS.set("cm_cloud_dirty",true);clearTimeout(cloudT);cloudPush();}
function cloudDeleted(id){const r=recipes[id];if(!r||!cloud.user||!(r.cloudAuthor||LS.get("cm_cloudhash",{})[id]))return;const d=LS.get("cm_cloud_del",[]);d.push(id);LS.set("cm_cloud_del",d);cloudSoon();}
/* Une recette ou une photo qui ne part pas ne doit pas bloquer la lecture du menu et des courses (écran « push_pending »).
   Elle reste en attente et sera renvoyée. */
function cmOnlyRecipeFailure(){return !!(cloud&&cloud.recOnly===true)&&!(typeof cmHasMenuPending==="function"&&cmHasMenuPending());}
async function cmPushSettled(){for(let i=0;i<60&&cloud.busy;i++)await new Promise(r=>setTimeout(r,250));}
async function cloudPush(){if(cmDemoRepas())return;
  if(cmDiagSuspended())return;
  if(!cloudOn())return;
  if(cloud.busy){cloudPushAgain=true;return;}cloud.busy=true;cloud.recOnly=false;const sb=cloud.sb,uid=cloud.user.id,H=LS.get("cm_cloudhash",{});
  try{// Les recettes d'abord : le menu référence leurs ids ; envoyer le menu avant la base commune laissait des orphelins.
    const snapMenu=JSON.parse(J(shareMenu()));
    const menuDirty=cloudPh!==hashOf(snapMenu)+hashOf(privNow())||(typeof cmHasMenuPending==="function"&&cmHasMenuPending());
    let recFail=null;
    const previewShopOnly=typeof cmPreviewAbShopOnly==="function"&&cmPreviewAbShopOnly();
    if(!previewShopOnly)try{
    // my recipes in the common book
    const pending=[];for(const[id,r]of Object.entries(recipes)){if(!H.__all&&!r.cloudAuthor&&!H[id]&&!r.createdAt)continue;const sh=sharedOf(r),h=hashOf(sh);if(H[id]===h)continue;
      if(typeof recipeHasContent==="function"&&!recipeHasContent(r))continue;
      pending.push({id,r,h,sh});}
    let existAuthors=new Map();const baseIds=new Set();if(pending.length){let f=0;for(;;){const{data,error}=await sb.from("recipes").select("id,legacy_id,author_id").range(f,f+999);if(error)throw error;(data||[]).forEach(x=>{existAuthors.set(x.legacy_id,x.author_id);baseIds.add(String(x.id));});if(!data||data.length<1000)break;f+=1000;}}
    const hashById=new Map(),rows=[];
    for(const p of pending){if(cloudAliasId(p.id,existAuthors,baseIds)){H[p.id]=p.h;continue;}if(!canCloudPushRecipe(p.id,p.r,existAuthors))continue;if(!myCloudRecipe(p.id)&&!H.__all)continue;
      const{id,r,h}=p;hashById.set(id,h);const arr=v=>Array.isArray(v)?v.filter(x=>typeof x==="string"):[];
      const clearImg=new Set(LS.get("cm_clear_shared_image",[])||[]);
      const row=Object.assign({legacy_id:id,updated_at:new Date().toISOString(),name:String(r.name||"Sans nom").slice(0,300),cat:String(r.cat||"Plat"),cats:arr(r.cats),time:Math.round(Number(r.time)||0),serves:Math.max(1,Math.round(Number(r.serves)||4)),ing:Array.isArray(r.ing)?r.ing:[],steps:Array.isArray(r.steps)?r.steps.join("\n"):String(r.steps||""),tags:arr(r.tags),source:typeof r.source==="string"?r.source:null},r.cloudAuthor?{}:{author_id:uid});
      const imgPlan=typeof recipeImagePushPlan==="function"?recipeImagePushPlan(r,clearImg.has(id))
        : (typeof r.image==="string"&&r.image ? {mode:"set",image:r.image} : {mode:"omit"});
      if(imgPlan.mode==="set")row.image=imgPlan.image;
      else if(!existAuthors.has(id))row.image=null;
      rows.push(row);}
    cloud.lastErr=[];let sent=0;
    const exist=existAuthors;
    const ins=rows.filter(x=>!exist.has(x.legacy_id)).map(x=>Object.assign({},x,{author_id:uid})),upd=rows.filter(x=>exist.has(x.legacy_id)).map(x=>{const y=Object.assign({},x);delete y.author_id;return y;});
    const markRecipeSent=(legacyId)=>{const hh=hashById.get(legacyId);if(hh)H[legacyId]=hh;const lr=recipes[legacyId];if(lr&&!lr.cloudAuthor){lr.cloudAuthor=uid;lr.cloudBy=cloud.profile&&cloud.profile.pseudo||"";}};
    for(let i=0;i<ins.length;i+=200){const part=ins.slice(i,i+200);const{error}=await sb.from("recipes").insert(part);
      if(!error){sent+=part.length;part.forEach(row=>markRecipeSent(row.legacy_id));continue;}
      for(const row of part){const owner=exist.get(row.legacy_id);if(owner&&owner!==uid){cloud.lastErr.push(row.name+" : recette déjà publiée (autre auteur)");continue;}
        const{error:e2}=await sb.from("recipes").insert([row]);if(e2){cloud.lastErr.push(row.name+" : "+e2.message);}else{sent++;markRecipeSent(row.legacy_id);}}}
    for(const row of upd){
      const id=row.legacy_id,h=hashById.get(id);delete row.legacy_id;
      const{data:updRows,error}=await sb.from("recipes").update(row).eq("legacy_id",id).select("id");
      row.legacy_id=id;
      if(error){cloud.lastErr.push(row.name+" : "+error.message);continue;}
      if(updRows&&updRows.length){
        sent++;H[id]=h;
        if(Object.prototype.hasOwnProperty.call(row,"image")&&row.image==null){
          const cleared=(LS.get("cm_clear_shared_image",[])||[]).filter(x=>x!==id);LS.set("cm_clear_shared_image",cleared);
        }
        continue;
      }
      const r=recipes[id],owner=recipeCloudOwnerId(id,r,existAuthors);
      if(owner&&owner!==uid){if(r)r.cloudAuthor=owner;cloud.lastErr.push(row.name+" : recette d'un autre membre (non modifiée)");continue;}
      cloud.lastErr.push(row.name+" : mise à jour refusée");
    }
    cloud.lastSent=sent;
    const PH=LS.get("cm_cloud_photos",{}),pages=LS.get(PAGES,{}),loc=rPhotos();let nUp=0;
    for(const id of Object.keys(recipes)){const r=recipes[id];if(!myCloudRecipe(id))continue;
      try{
      const blob=loc[id]||(typeof rPhotoMem!=="undefined"&&rPhotoMem[id])||"";
      const had=PH[id]||{};
      const plan=typeof recipePhotoPushPlan==="function"?recipePhotoPushPlan(r.photo,!!blob,had.p,r.cloudPhoto):{action:"skip"};
      const wantG=pages[id]?stepHash(pages[id]):(had.g||"");
      if((plan.action==="skip"||plan.action==="keep")&&wantG===(had.g||""))continue;
      const pp={};const up=async(key,data)=>{const bl=await(await fetch(data)).blob();const path=cloudRecipePhotoRel(uid,id,key);const{error}=await sb.storage.from(RECIPE_PHOTO_BUCKET).upload(path,bl,{upsert:true,contentType:"image/jpeg",cacheControl:"3600"});if(error)throw error;if(key.indexOf("photo-")===0)r.cloudPhoto=cloudRecipePhotoUrl(sb,path);return path;};
      if(plan.action==="upload"&&blob)pp.p=await up("photo-"+plan.p,blob);
      if(wantG)pp.g=wantG!==(had.g||"")&&pages[id]?await up("page",pages[id]):cloudRecipePhotoRel(uid,id,"page");
      if(plan.action==="clear"){delete pp.p;delete r.cloudPhoto;}
      if((plan.action==="skip"||plan.action==="keep")&&!Object.keys(pp).length)continue;
      if(plan.action!=="clear"&&!pp.p&&!pp.g)continue;
      /* Cohérence image ↔ photo_path : après upload perso, propager l'URL publique dans image.
         clear photo_path ne touche pas image ici (retrait perso ≠ wipe URL partagée/externe). */
      const phPatch={photo_path:Object.keys(pp).length?J(pp):null,updated_at:new Date().toISOString()};
      if(plan.action==="upload"&&r.cloudPhoto){r.image=r.cloudPhoto;phPatch.image=r.cloudPhoto;}
      const{data:phRows,error}=await sb.from("recipes").update(phPatch).eq("legacy_id",id).select("photo_path");
      if(error)throw error;
      if(!phRows||!phRows.length)throw new Error("photo_path non enregistré dans le carnet commun");
      PH[id]={p:plan.action==="clear"?"":(plan.p||had.p||""),g:wantG};nUp++;if(nUp%20===0)LS.set("cm_cloud_photos",PH);
      }catch(e){cloud.lastErr=cloud.lastErr||[];cloud.lastErr.push((recipes[id]&&recipes[id].name||id)+" photo : "+(e.message||"envoi impossible"));recFail=e;}}
    LS.set("cm_cloud_photos",PH);
    const del=LS.get("cm_cloud_del",[]);if(del.length){await sb.from("recipes").delete().in("legacy_id",del);del.forEach(k=>delete H[k]);LS.set("cm_cloud_del",[]);}
    LS.set("cm_cloudhash",H);if(rows.length)LS.set("cm_recipes",recipes);
    }catch(e){recFail=e;}
    // private space: menus, courses, cave — même si une recette / photo a échoué
    let priv=privNow();
    if(menuDirty){
      priv=privNow();
      const payload={menu:shareMenu(),priv,at:LS.get("cm_menu_at",0)||Date.now()};
      if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier())throw new Error(mzCloudFirst.MSG);
      if(typeof cmCommitMenu!=="function")throw new Error("Enregistrement du menu indisponible");
      cmNoteRecoverShopFieldsIfNeeded();
      let committed=await cmCommitMenu(sb);
      const weeksDirty=J((shareMenu()||{}).weeks||{})!==J(((cloudBase&&cloudBase.menu)||{}).weeks||{});
      if(committed&&committed.empty&&weeksDirty&&typeof cmNoteMenuDiff==="function"&&!previewShopOnly){
        cmNoteMenuDiff((cloudBase&&cloudBase.menu)||{weeks:{}},shareMenu());
        committed=await cmCommitMenu(sb);
      }
      if(!committed||committed.ok===false)throw new Error((committed&&committed.message)||"Menu non enregistré");
      const bm=(cloudBase&&cloudBase.menu)||{};
      const extrasDirty=J((payload.menu.extras||[]))!==J(bm.extras||[]);
      const haveDirty=J((payload.menu.have||{}))!==J(bm.have||{});
      if(committed.empty&&!previewShopOnly&&(weeksDirty||extrasDirty||haveDirty))
        throw new Error("Menu modifié mais non enregistré");
      const ph=hashOf(payload.menu)+hashOf(priv);
      const at=new Date().toISOString();
      stateSeen=at;
      cloudPh=ph;cloudBase={menu:JSON.parse(J(payload.menu)),priv};LS.set("cm_cloud_ph",ph);LS.set("cm_cloud_base",cloudBase);
      // Si le menu a été modifié PENDANT l'envoi (import, repas choisi…), on garde ces modifications et on renvoie :
      // remplacer le menu par la version envoyée les effaçait (repas placé qui disparaissait).
      const editedMeanwhile=J((shareMenu()||{}).weeks||{})!==J(snapMenu.weeks||{});
      if(editedMeanwhile){cloudPushAgain=true;LS.set("cm_cloud_dirty",true);}
      else if(J(payload.menu.weeks)!==J(menu.weeks||{})||J(payload.menu.checked)!==J(menu.checked||{})){
        menu=normMenu(Object.assign({},menu,{weeks:payload.menu.weeks,checked:payload.menu.checked,checkedQty:payload.menu.checkedQty||menu.checkedQty}));
        try{LS.set("cm_menu",menu);if(typeof cmStoreMenuRaw==="function")cmStoreMenuRaw(menu);}catch(e){}
      }
      // Empreinte de référence = celle du menu LOCAL après fusion. Calculée sur le menu envoyé (fusionné avec le serveur), elle
      // ne correspondait jamais au menu local (champs repris du serveur seulement) : l'appli se croyait toujours « modifiée »
      // et renvoyait en boucle toutes les 4 à 5 s. Si le menu a changé pendant l'envoi, on garde l'ancienne empreinte : il sera renvoyé.
      if(!editedMeanwhile){cloudPh=hashOf(shareMenu())+hashOf(priv);LS.set("cm_cloud_ph",cloudPh);}
      if(!previewShopOnly&&typeof mealsPushFromCarnet==="function")setTimeout(mealsPushFromCarnet,400);}
    LS.set("cm_cloud_at",Date.now());
    if(recFail||(cloud.lastErr&&cloud.lastErr.length)){
      cloud.recOnly=true; /* le menu et les courses sont passés : seule une recette ou une photo reste à envoyer */
      LS.set("cm_cloud_dirty",true);cmCloudTellParent();
      clearTimeout(cloudPushRetryT);cloudPushRetryT=setTimeout(()=>cloudPush(),Math.min(60000,3000*Math.pow(2,Math.min(cloudPushRetry++,5))));
    } else {
      const keepDirty=typeof cmHasOpenIntent==="function"&&cmHasOpenIntent();
      if(!keepDirty)LS.set("cm_cloud_dirty",false);
      cloud.msg="";cmCloudTellParent();cloudPushRetry=0;
    }}
  catch(e){cloud.msg="Synchro en attente (réseau ?)";LS.set("cm_cloud_dirty",true);cmCloudTellParent();
    clearTimeout(cloudPushRetryT);cloudPushRetryT=setTimeout(()=>cloudPush(),Math.min(60000,3000*Math.pow(2,Math.min(cloudPushRetry++,5))));}
  finally{cloud.busy=false;if(cloudPushAgain){cloudPushAgain=false;cloudPush();}}}
/* ---------- carnet partagé du foyer (Maisonnée) ---------- */
// Reference copy for merging, kept PER OPEN COPY of the Carnet (read once from the phone's storage at start).
// Two copies open at once in the same browser (a tab, Maisonnée's background Carnet) used to share it,
// each then believed its own week was the newer one and they kept overwriting each other.
let cloudBase=LS.get("cm_cloud_base",null), cloudPh=LS.get("cm_cloud_ph","");
const stateUid=()=>cloud.owner||cloud.user.id;
// menu.mzBase is this copy's own bookmark for the Maisonnée bridge (what its week and Maisonnée's meals last agreed on).
// It never travels: mixed with another copy's bookmark it made the bridge undo or delete meals.
const noMz=m=>{const o=Object.assign({},m||{});delete o.mzBase;return o;};
const shareMenu=()=>noMz(menu);
const sharedCarnet=()=>!!(cloud.owner&&cloud.user&&cloud.owner!==cloud.user.id);
/* Carnet lié au foyer (Maisonnée) : même règle de fusion pour propriétaire et membres. */
const householdCarnet=()=>!!(cloud.owner&&cloud.user);
/* Foyer : ne pas ré-hydrater les semaines locales (backup / IDB) sauf pending menu. */
function cmAllowLocalWeekHydrate(){
  try{
    if(typeof cmDemoRepas==="function"&&cmDemoRepas())return true;
    if(householdCarnet()){
      if(typeof cmHasMenuPending==="function"&&cmHasMenuPending())return true;
      return false;
    }
  }catch(e){}
  return true;
}
function cmMergeWeeksPendingSlots(serverW,localW){
  const out=JSON.parse(J(serverW||{}));
  if(typeof cmIntentOpen!=="function")return out;
  for(const [wk,slots] of Object.entries(localW||{})){
    for(const [key,sl] of Object.entries(slots||{})){
      if(String(key).indexOf("__")===0||!sl)continue;
      if(!cmIntentOpen(wk,key))continue;
      out[wk]=out[wk]||{};
      out[wk][key]=JSON.parse(J(sl));
    }
  }
  return out;
}
function cmMenuLocalAuthoritative(remoteAt){
  try{if(typeof cmHasMenuPending==="function"&&cmHasMenuPending())return true;}catch(e){}
  if(householdCarnet())return false;
  return Number(LS.get("cm_menu_at",0)||0)>(Number(remoteAt)||0);
}
// favourites, chosen photos… of recipes this phone does not have (yet): kept as they are, never dropped from the shared carnet
/* Favori : le registre d'enregistrement ne transporte pas l'espace privé. On envoie donc ce seul changement au serveur,
   par la même fonction protégée (numéro de révision, fusion à trois voies). Rien d'autre du menu n'est modifié. */
async function cmCommitFav(id,on){
  if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier())return false;
  try{
    const sb=await sbc(),owner=stateUid();if(!owner)return false;
    for(let i=0;i<3;i++){
      const{data:st,error}=await sb.from("user_state").select("menu,menu_rev").eq("user_id",owner).maybeSingle();
      if(error||!st||!st.menu)return false;
      const was=!!(st.menu.priv&&st.menu.priv[id]&&st.menu.priv[id].fav);
      let done=was===on,o=st.menu.priv&&st.menu.priv[id];
      if(!done){
        const next=JSON.parse(J(st.menu));next.priv=next.priv||{};
        o=Object.assign({},next.priv[id]);if(on)o.fav=true;else delete o.fav;
        if(Object.keys(o).length)next.priv[id]=o;else delete next.priv[id];
        const r=await sb.rpc("user_state_commit",{p_owner:owner,p_expected_rev:st.menu_rev,p_base:st.menu,p_next:next,p_touched:{slots:[],fields:["priv"]}});
        if(r.data&&r.data.error==="rev_mismatch")continue;
        if(r.error||!r.data||r.data.ok!==true)return false;
        const p=r.data.menu&&r.data.menu.priv;done=!!(p&&p[id]&&p[id].fav)===on;
      }
      if(done){
        if(recipes[id]){if(on)recipes[id].fav=true;else delete recipes[id].fav;LS.set("cm_recipes",recipes);}
        if(cloudBase){cloudBase.priv=cloudBase.priv||{};const b=Object.assign({},cloudBase.priv[id]);if(on)b.fav=true;else delete b.fav;
          if(Object.keys(b).length)cloudBase.priv[id]=b;else delete cloudBase.priv[id];LS.set("cm_cloud_base",cloudBase);}
      }
      return done;
    }
  }catch(e){console.warn("favori",e);}
  return false;
}
function privNow(){const priv={},po=LS.get("cm_priv_other",{});for(const id in po)if(!recipes[id])priv[id]=po[id];for(const[id,r]of Object.entries(recipes)){const o={};PRIV_F.forEach(k=>{if(r[k]!==undefined&&r[k]!==false)o[k]=r[k];});if(Object.keys(o).length)priv[id]=o;}return priv;}
// remote = {menu, priv, at}: three-way merge with the last copy both sides agreed on (cm_cloud_base)
function applyRemoteState(remote){
  try{if(menu&&menu.weeks){localStorage.setItem("cm_menu_backup",J({at:Date.now(),menu}));if(typeof cmMenuIdbPut==="function")cmMenuIdbPut(menu);}}catch(e){}
  const remoteAt=Number(remote&&remote.at)||0;
  const R0={menu:noMz(remote.menu),priv:remote.priv||{}},local={menu:shareMenu(),priv:privNow()},myMz=menu.mzBase;
  const localMenuAt=Number(LS.get("cm_menu_at",0)||0);
  const menuPending=typeof cmHasMenuPending==="function"?cmHasMenuPending():false;
  const remoteWinsWeeks=remoteAt>0&&(remoteAt>=localMenuAt||householdCarnet())&&!menuPending;
  const switched=LS.get("cm_state_owner","")!==stateUid(),base=switched||!cloudBase?null:{menu:noMz(cloudBase.menu),priv:cloudBase.priv||{}};
  let m;
  if(switched){
    // joining another carnet, or this copy connects for the first time while the account already has a carnet:
    // take it as it is (a copy left offline must not replace the household's week), keep a copy of this phone's
    if(householdCarnet()||LS.get("cm_state_owner","")||Object.keys((remote.menu||{}).weeks||{}).length){
      try{localStorage.setItem("cm_menu_backup",J({at:Date.now(),menu,priv:local.priv}));}catch(e){}
      m=menuPending?local:(remoteAt>0?R0:local);}
    else m=(remote.at||0)>LS.get("cm_menu_at",0)?R0:local; // own carnet, first time: the newest copy, as before
    LS.set("cm_state_owner",stateUid());}
  else if(!base){
    if(householdCarnet()) m=menuPending?local:(remoteAt>0?R0:local);
    else if(cmMenuLocalAuthoritative(remoteAt)) m=local;
    else m=remoteAt>localMenuAt?R0:local;
  }
  else m=merge3(base,local,R0);
  if(m&&m.menu){
  const lm=local.menu||{};
  const shopEditing=typeof cmShopEditingNow==="function"?cmShopEditingNow():false;
  const menuTouches=typeof menuMapTouchSnap==="function"?menuMapTouchSnap():{};
  const mergeMenuMapOpts=(field)=>{const o={field,touches:menuTouches};const intent=typeof cmPendingFieldIntent==="function"?cmPendingFieldIntent(field):null;if(intent){o.ledgerWanted=intent.wanted;o.ledgerBefore=intent.before;}else if(shopEditing)o.preferLocalWhileEditing=true;if(base&&base.menu&&base.menu[field]&&typeof base.menu[field]==="object")o.base=base.menu[field];return o;};
  if(typeof mergeWeeksPreferFuller==="function"){
    const rw=(R0.menu||{}).weeks||{}, lw=lm.weeks||{};
    if(remoteWinsWeeks&&householdCarnet()&&!menuPending) m.menu.weeks=cmMergeWeeksPendingSlots(rw,lw);
    else m.menu.weeks=remoteWinsWeeks?mergeWeeksPreferFuller(rw,lw):mergeWeeksPreferFuller(lw,rw);
  }else m.menu.weeks=((R0.menu||{}).weeks)||{};
  try{for(const w of Object.values(m.menu.weeks||{})){for(const s of Object.values(w||{})){if(!s||s.__removed||s.label||!s.id)continue;const r=recipes[s.id];if(r&&r.name)s.label=r.name;}}}catch(e){}
  if((R0.menu||{}).shopBoughtUntil) m.menu.shopBoughtUntil=(R0.menu||{}).shopBoughtUntil;
  else if(lm.shopBoughtUntil) m.menu.shopBoughtUntil=lm.shopBoughtUntil;
  if(typeof cmReconcileShoppingDays==="function"){
    menu=m.menu;
    if(householdCarnet()&&!menuPending){
      if(Array.isArray((R0.menu||{}).shopDays)) menu.shopDays=(R0.menu||{}).shopDays.slice();
      if(Array.isArray((R0.menu||{}).shopViewDays)) menu.shopViewDays=(R0.menu||{}).shopViewDays.slice();
    }else if(Array.isArray((R0.menu||{}).shopDays)||Array.isArray(lm.shopDays)){
      const hint=[...(lm.shopDays||[]),...((R0.menu||{}).shopDays||[])];
      if(hint.length) menu.shopDays=[...new Set(hint)].sort();
    }
    cmReconcileShoppingDays({ dry:true, noPush:true });
    m.menu=menu;
  } else if(Object.prototype.hasOwnProperty.call(R0.menu||{},"shopDays")&&Array.isArray((R0.menu||{}).shopDays)) m.menu.shopDays=(R0.menu||{}).shopDays.slice();
  if(Object.prototype.hasOwnProperty.call(R0.menu||{},"shopHold")) m.menu.shopHold=!!R0.menu.shopHold;
  else if(lm.shopHold) m.menu.shopHold=true;
  const bmTrips=base&&base.menu;
  m.menu.trips=Array.isArray((R0.menu||{}).trips)?(R0.menu||{}).trips.slice():[];
  /* Une sortie « Courses terminées » faite ici et pas encore connue du serveur ne doit pas être effacée par une relecture :
     on garde les sorties locales absentes du serveur ET de la dernière copie commune (= créées depuis). */
  try{
    if(base){
      const rd=new Set(m.menu.trips.map(t=>t&&t.d)),bd=new Set(((base.menu||{}).trips||[]).map(t=>t&&t.d));
      const add=(lm.trips||[]).filter(t=>t&&t.d&&!rd.has(t.d)&&!bd.has(t.d));
      if(add.length){
        m.menu.trips=[...add,...m.menu.trips].sort((a,b)=>String(b.d).localeCompare(String(a.d))).slice(0,20);
        setTimeout(()=>{try{if(typeof cloudPush==="function")cloudPush();}catch(e){}},1500);
      }
    }
  }catch(e){console.warn("trips",e);}
  if(!(typeof cmPreviewAbShopOnly==="function"&&cmPreviewAbShopOnly())){
    try{ if(typeof healMealsBoughtFromTrips==="function") healMealsBoughtFromTrips(m.menu, typeof recipes!=="undefined"?recipes:{}, ymd(new Date())); }catch(e){}
  }
  m.menu.checked=typeof mergeCheckedMaps==="function"?mergeCheckedMaps(lm.checked,(R0.menu||{}).checked,shopEditing,mergeMenuMapOpts("checked")):(shopEditing?lm.checked:(R0.menu||{}).checked);
  m.menu.have=typeof mergeCheckedMaps==="function"?mergeCheckedMaps(lm.have,(R0.menu||{}).have,shopEditing,mergeMenuMapOpts("have")):(shopEditing?lm.have:Object.assign({},(R0.menu||{}).have||{},lm.have||{}));
  if(shopEditing) m.menu.checkedQty=Object.assign({},lm.checkedQty||{});
  else if(typeof checkedCount==="function"&&checkedCount((R0.menu||{}).checkedQty)>checkedCount(lm.checkedQty)) m.menu.checkedQty=Object.assign({},(R0.menu||{}).checkedQty||{});
  if(shopEditing) m.menu.extras=(lm.extras||[]).slice();
  else if(!switched){
    const bm=base&&base.menu;
    m.menu.extrasGone=typeof mergeGoneMaps==="function"?mergeGoneMaps(bm&&bm.extrasGone,lm.extrasGone,(R0.menu||{}).extrasGone):Object.assign({},lm.extrasGone||{},(R0.menu||{}).extrasGone||{});
    m.menu.shopGone=typeof mergeGoneMaps==="function"?mergeGoneMaps(bm&&bm.shopGone,lm.shopGone,(R0.menu||{}).shopGone):Object.assign({},lm.shopGone||{},(R0.menu||{}).shopGone||{});
    m.menu.extras=Array.isArray(R0.menu&&R0.menu.extras)?R0.menu.extras.slice():[];
    if(typeof applyExtrasGone==="function") m.menu.extras=applyExtrasGone(m.menu.extras,m.menu.extrasGone);
    if(typeof cmHonorShopGone==="function") cmHonorShopGone(m.menu.shopGone);
    m.menu.daily=mergeNamedList(bm&&bm.daily,local.menu&&local.menu.daily,R0.menu&&R0.menu.daily);
    if(Array.isArray((R0.menu||{}).dailyFav)) m.menu.dailyFav=(R0.menu||{}).dailyFav.slice();
    else if(Array.isArray(lm.dailyFav)) m.menu.dailyFav=lm.dailyFav.slice();
  }}
  cloudBase=JSON.parse(J(R0));LS.set("cm_cloud_base",cloudBase);
  const nm=noMz(m.menu);if(myMz)nm.mzBase=myMz;
  if(J(nm)!==J(menu)){menu=normMenu(nm);LS.set("cm_menu",menu);}
  if(householdCarnet()&&!menuPending&&remoteAt>0){
    try{localStorage.setItem("cm_menu_backup",J({at:Date.now(),menu}));if(typeof cmMenuIdbPut==="function")cmMenuIdbPut(menu);}catch(e){}
  }
  try{
    if(menuPending) LS.set("cm_menu_at",Math.max(remoteAt||0,Number(LS.get("cm_menu_at",0)||0)));
    else if(householdCarnet()&&remoteAt>0){
      LS.set("cm_menu_at",remoteAt);
      if(remote&&remote.serverStamp) LS.set("cm_menu_server_stamp",remote.serverStamp);
    }else LS.set("cm_menu_at",Math.max(remoteAt||0,Number(LS.get("cm_menu_at",0)||0)));
  }catch(e){}
  if(typeof cmReconcileShoppingDays==="function"){try{cmReconcileShoppingDays({dry:true,noPush:true});}catch(e){}}
  let chg=false;const mp=m.priv||{};
  for(const id of new Set([...Object.keys(local.priv),...Object.keys(mp)])){if(!recipes[id]||J(local.priv[id])===J(mp[id]))continue;
    PRIV_F.forEach(k=>delete recipes[id][k]);Object.assign(recipes[id],mp[id]||{});chg=true;}
  if(chg)LS.set("cm_recipes",recipes);
  const po={};for(const id in mp)if(!recipes[id])po[id]=mp[id];LS.set("cm_priv_other",po);
}
/* V9.6 — Réception rapide des changements du carnet partagé.
   Le canal ne transporte pas les courses : il déclenche une relecture du serveur.
   Le contrôle périodique existant reste le repli si Realtime n'est pas activé. */
let cm96Channel=null,cm96Timer=null,cm96Syncing=false,cm96Pending=false;
function cm96StopRealtime(){
  clearTimeout(cm96Timer);cm96Timer=null;cm96Pending=false;
  if(cm96Channel&&cloud.sb){try{cloud.sb.removeChannel(cm96Channel);}catch(e){}}
  cm96Channel=null;
}
function cm96StartRealtime(){
  if(typeof cmDiagRealtimeOff==="function"&&cmDiagRealtimeOff())return;
  cm96StopRealtime();
  if(!cloudOn()||!cloud.sb)return;
  const owner=stateUid();
  cm96Channel=cloud.sb.channel('cm-courses-v96-'+owner)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'user_state',filter:'user_id=eq.'+owner},event=>{
      const at=event.new&&event.new.updated_at;
      if(at&&sameStamp(at,stateSeen))return; // notre propre écriture ou déjà traitée (le serveur écrit « +00:00 », le navigateur « Z » : on compare les instants)
      cm96Pending=true;
      if(cm96PageVisible())cm96Schedule();
    })
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'household_correction_settings'},()=>{cm96Pending=true;if(cm96PageVisible())cm96Schedule();})
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'recipes'},()=>{cm96Pending=true;if(cm96PageVisible())cm96Schedule();})
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'recipes'},()=>{cm96Pending=true;if(cm96PageVisible())cm96Schedule();})
    .subscribe();
}
function cm96PageVisible(){
  try{if(window.frameElement&&window.parent&&window.parent.document)return window.parent.document.visibilityState==="visible";}catch(e){}
  return document.visibilityState==="visible";
}
function cm96Schedule(){
  if(cm96Timer||!cm96Pending||!cloudOn()||!cm96PageVisible())return;
  cm96Timer=setTimeout(async()=>{
    cm96Timer=null;
    if(cm96Syncing||cloud.busy){cm96Schedule();return;}
    cm96Pending=false;cm96Syncing=true;
    try{if(cmDiagSuspended())await cloudPull();else await cloudSync();}catch(e){}finally{cm96Syncing=false;if(cm96Pending)cm96Schedule();}
  },450);
}
function cm96WantWatch(){
  try{if(window.parent!==window&&window.parent.mzRepasActive)return true;}catch(e){}
  if($("#storeSheet")&&!$("#storeSheet").hidden)return true;
  return typeof view!=="undefined"&&view==="shop";
}
function cm96OnVisibilityWake(){
  if(!cm96PageVisible()||!cloudOn())return;
  if(cm96Pending||cm96WantWatch()){cm96Pending=true;cm96Schedule();}
}
document.addEventListener("visibilitychange",cm96OnVisibilityWake);
function cm96BindParentVisibility(){
  try{
    if(!window.frameElement||!window.parent||!window.parent.document)return;
    const p=window.parent,pd=p.document,prev=p.__cm96VisHandler;
    if(typeof prev==="function"){try{pd.removeEventListener("visibilitychange",prev);}catch(e){}}
    p.__cm96VisHandler=cm96OnVisibilityWake;
    pd.addEventListener("visibilitychange",cm96OnVisibilityWake);
  }catch(e){}
}
function cm96UnbindParentVisibility(){
  try{
    const p=window.parent;
    if(!p||p.__cm96VisHandler!==cm96OnVisibilityWake||!p.document)return;
    p.document.removeEventListener("visibilitychange",cm96OnVisibilityWake);
    p.__cm96VisHandler=null;
  }catch(e){}
}
cm96BindParentVisibility();
try{window.addEventListener("pagehide",cm96UnbindParentVisibility);}catch(e){}
/* Articles encore à acheter : ingrédients des repas verrouillés ET articles saisis à la main. */
function cm96Lines(){
  const lines=[];
  try{for(const i of shopping()) if(i&&i.n&&!menu.checked[i.key]) lines.push(["k:"+i.key,i.n]);}catch(e){}
  for(const x of menu.extras||[]) if(x&&x.t&&!x.done) lines.push(["x:"+norm(x.t),x.t]);
  return lines;
}
let cm96Fresh=new Set(),cm96FreshNames=[],cm96FreshTimer=null,cm96Flight=null;
function cm96IsFresh(name){return cm96Fresh.has(norm(name));}
function cm96PaintAlert(){
  const el=$("#storeAlert"); if(!el) return;
  const names=cm96FreshNames;
  if(!names.length||!$("#storeSheet")||$("#storeSheet").hidden){el.hidden=true;el.innerHTML="";return;}
  el.hidden=false;
  el.innerHTML=`<strong>${names.length===1?"Nouvel article":names.length+" nouveaux articles"}</strong><span>${esc(names.join(", "))}</span><button type="button" data-act="storeAlertClear">Vu</button>`;
}
function cm96ClearAlert(){
  clearTimeout(cm96FreshTimer);cm96Fresh=new Set();cm96FreshNames=[];cm96PaintAlert();
  if($("#storeSheet")&&!$("#storeSheet").hidden) renderStore();
}
function cm96Ping(body){
  /* Notifications Courses désactivées : cloudSync continue sans toast ni push. */
}
function cm96Note(names){
  /* Alertes « nouveaux articles » / toasts Realtime Courses désactivés.
     La relecture serveur (cm96Schedule → cloudSync) n'est pas coupée. */
}
function cm96Diff(before){
  const watched=LS.get("cm_shop_watch",false);
  LS.set("cm_shop_watch",true);
  if(!watched&&!before.length) return;
  const prev=new Set(before.map(x=>x[0])), added=[];
  for(const [k,n] of cm96Lines()) if(!prev.has(k)&&!added.includes(n)) added.push(n);
  if(added.length) cm96Note(added);
}
// the others' changes arrive every minute while the carnet is open
// inside Maisonnée (hidden copy): only while its Repas page is open, so two copies never work at once
const bgIdle=()=>{try{return window.frameElement&&!(window.parent&&window.parent.mzRepasActive);}catch(e){return false;}};
const pageVisible=()=>{try{if(window.frameElement&&window.parent&&window.parent.document)return window.parent.document.visibilityState==="visible";}catch(e){}return document.visibilityState==="visible";};
// every 15 s a light look at the date of the shared carnet; the whole sync only when it changed (and every minute anyway)
let stateSeen="",peekN=0;
const sameStamp=(a,b)=>!!a&&!!b&&(a===b||Date.parse(a)===Date.parse(b));
/* Ne met PAS à jour stateSeen : sinon un peek « changé » suivi d'un cloudSync en échec
   ferait croire que l'état distant est déjà intégré et bloquerait les retries jusqu'au floor 3 min. */
async function cloudPeek(){try{const{data}=await cloud.sb.from("user_state").select("updated_at").eq("user_id",stateUid()).maybeSingle();
  const u=(data&&data.updated_at)||"";if(!u)return true;if(sameStamp(u,stateSeen))return false;return true;}catch(e){return true;}}
/* Économie de données : la synchronisation complète (menu ≈ 83 Ko + liste des recettes) ne part plus toutes les 10 s.
   Elle part si le serveur a changé (coup d'œil léger), s'il reste des changements locaux à envoyer, ou au plus tard toutes les 3 minutes.
   cloudPollTick : entrée unique pour les timers (Carnet + Maisonnée) — peek d'abord, pas de sync concurrente. */
let cmLastFullSync=0, cloudPollInflight=null;
/* fromParent=true : tick demandé par Maisonnée (repas.js) — ne pas appliquer bgIdle,
   sinon Accueil/Courses ne se rafraîchiraient plus quand Repas n'est pas l'écran actif. */
async function cloudPollTick(fromParent){
  if(!pageVisible()||!cloudOn()||!cloud.owner)return;
  if(!fromParent&&bgIdle())return;
  if(cloud.busy||cm96Syncing)return;
  if(cloudPollInflight)return cloudPollInflight;
  cloudPollInflight=(async()=>{
    try{
      const changed=await cloudPeek();
      if(changed||LS.get("cm_cloud_dirty",false)||Date.now()-cmLastFullSync>=18e4)await cloudSync();
    }catch(e){/* reprise : peek inchangé + prochain tick / Realtime / cloudSoon */}
    finally{cloudPollInflight=null;}
  })();
  return cloudPollInflight;
}
setInterval(()=>{cloudPollTick(false);},5e3);
async function cloudPull(){const sb=cloud.sb,uid=cloud.user.id;
  // 1. the carnet (menus, courses, cave, favourites…): shared by the household, merged with what changed here
  const{data:st}=await sb.from("user_state").select("menu,updated_at,menu_rev").eq("user_id",stateUid()).maybeSingle();
  if(st&&st.updated_at)stateSeen=st.updated_at;
  if(st&&st.menu&&st.menu.menu){
    const env=Object.assign({},st.menu,{at:Number(st.menu.at)||0,serverStamp:st.updated_at||""});
    applyRemoteState(env);
    if(typeof cmAdoptRemote==="function") cmAdoptRemote(st.menu,st.menu_rev,st.updated_at);
  }
  // 2. the common book (only what changed since last time)
  if(!LS.get("cm_photo_unique",false)){LS.set("cm_cloud_since","1970-01-01T00:00:00Z");LS.set("cm_photo_unique",true);}
  const since=LS.get("cm_cloud_since","1970-01-01T00:00:00Z");let rows=[],from=0;
  for(;;){const{data,error}=await sb.from("recipes_with_author").select(RECIPE_PULL_COLS).gt("updated_at",since).order("updated_at").range(from,from+999);if(error)throw error;rows=rows.concat(data||[]);if(!data||data.length<1000)break;from+=1000;}
  const H=LS.get("cm_cloudhash",{});let added=0;
  const applyRecipeRow=x=>{
    const id=x.legacy_id||("c-"+x.id),old=recipes[id],sh={};SHARED_F.forEach(k=>{if(x[k]!==null&&x[k]!==undefined)sh[k]=x[k];});
    if(!old)added++;
    const merged=typeof mergeRecipeShared==="function"?mergeRecipeShared(old||{createdAt:x.created_at},sh):Object.assign({},old||{createdAt:x.created_at},sh);
    recipes[id]=Object.assign(merged,{cloudAuthor:x.author_id,cloudBy:x.author_pseudo||"",updatedAt:x.updated_at});if(!x.image)delete recipes[id].image;
    {let pp={};try{pp=x.photo_path?JSON.parse(x.photo_path):{};}catch(e){pp={p:x.photo_path};}const pub=k=>cloudRecipePhotoUrl(sb,k);
     if(pp.p)recipes[id].cloudPhoto=pub(pp.p);else delete recipes[id].cloudPhoto;if(pp.g)recipes[id].cloudPage=pub(pp.g);else delete recipes[id].cloudPage;}H[id]=hashOf(sharedOf(recipes[id]));
    if(x.updated_at>LS.get("cm_cloud_since",""))LS.set("cm_cloud_since",x.updated_at);
    return id;
  };
  for(const x of rows)applyRecipeRow(x);
  const need=[];
  for(const w of Object.values((menu&&menu.weeks)||{})){
    for(const s of Object.values(w||{})){
      const id=s&&s.id;if(!id||need.includes(id))continue;
      const r=recipes[id];
      if(!r||(typeof recipeHasContent==="function"?!recipeHasContent(r):!(r.ing&&r.ing.length)))need.push(id);
    }
  }
  for(let i=0;i<need.length;i+=80){
    const part=need.slice(i,i+80);
    const{data:fill,error:fe}=await sb.from("recipes_with_author").select("*").in("legacy_id",part);
    if(fe)break;
    for(const x of fill||[])applyRecipeRow(x);
  }
  // recipes removed from the common book by their author
  /* Vérification des suppressions : toutes les 30 min seulement (la liste des ~960 identifiants pèse ≈ 40 Ko à chaque fois). */
  if(Date.now()-Number(LS.get("cm_rec_gc_at",0)||0)>=18e5){
    const{data:ids}=await sb.from("recipes").select("legacy_id");
    /* Mes propres recettes aussi, si elles étaient déjà envoyées et n'ont pas changé ici (doublons retirés de la base). 1000 lignes = liste peut-être coupée : on n'enlève rien. */
    if(ids&&ids.length&&ids.length<1000){LS.set("cm_rec_gc_at",Date.now());const live=new Set(ids.map(x=>x.legacy_id));for(const[id,r]of Object.entries(recipes))if(r.cloudAuthor&&!live.has(id)&&(r.cloudAuthor!==uid||H[id]===hashOf(sharedOf(r)))){delete recipes[id];delete H[id];}}
  }
  {const po=LS.get("cm_priv_other",{});let n=0;for(const id in po)if(recipes[id]){PRIV_F.forEach(k=>delete recipes[id][k]);Object.assign(recipes[id],po[id]);delete po[id];n++;}if(n)LS.set("cm_priv_other",po);}
  // my photos already online: the phone no longer keeps its own copy (they are shown from the household's storage)
  {const m=Object.assign({},LS.get(RPH,{})),PH=LS.get("cm_cloud_photos",{});let n=0;for(const id of Object.keys(m)){const r=recipes[id];
    if(r&&r.photo&&r.cloudPhoto&&(PH[id]||{}).p===String(r.photo)&&r.cloudPhoto.includes("-photo-"+r.photo+".jpg")){delete m[id];n++;}}
   if(n)try{localStorage.setItem(RPH,JSON.stringify(m));}catch(e){}}
  if(typeof collapseDuplicateRecipes==="function")try{collapseDuplicateRecipes();}catch(e){}
  LS.set("cm_cloudhash",H);LS.set("cm_recipes",recipes);
  try{await cmCorrectionsRefresh(sb,uid);}catch(e){}
  return added;}
/* Corrections du foyer : relues à chaque synchronisation. Vide tant qu'elles ne sont pas activées sur le serveur. */
async function cmCorrectionsRefresh(sb,uid){
  const res=await cmCorr.refresh(sb,uid);
  if(!res.changed)return false;
  let moved=false;
  for(const it of res.updated){
    if(((menu.corrCarried||{})[it.recipe_id]||0)>=it.rev)continue; // déjà reporté (par cet appareil ou un autre)
    const pairs=CarnetCorrections.renames(it.content,toBase);
    if(!pairs.length)continue;
    CarnetCorrections.carry(menu,pairs);(menu.corrCarried||(menu.corrCarried={}))[it.recipe_id]=it.rev;moved=true;
  }
  if(moved)saveMenu();
  lastRecHtml="";if(typeof render==="function")render();
  return true;
}
function confirmNewer(){return true;}
async function cloudSync(manual){
  if(cmDemoRepas())return;
  if(!cloudOn())return;
  if(cm96Flight) return cm96Flight;
  const before=cm96Lines(), m=$("#ac-sync");
  const pullOnly=cmDiagSuspended();
  cloud.syncErr="";
  cm96Flight=(async()=>{
    try{if(m)m.textContent=pullOnly?"⏳ Lecture cloud…":"⏳ Synchronisation…";
    let n=0;
    if(!pullOnly&&LS.get("cm_cloud_dirty",false)){await cloudPush();await cmPushSettled();}
    if(LS.get("cm_cloud_dirty",false)&&!pullOnly){
      const shopOnlyPending=typeof cmHasShopPending==="function"&&cmHasShopPending()&&!(typeof cmHasMenuPending==="function"&&cmHasMenuPending());
      if(!shopOnlyPending&&!cmOnlyRecipeFailure()){
        const err=cloud.syncErr||(cloud.lastErr&&cloud.lastErr[0])||"push_pending";
        throw new Error(err&&String(err).length<120?"cloud_sync:"+err:"cloud");
      }
    }
    n=await cloudPull();
    if(!pullOnly)await cloudPush();
    cmLastFullSync=Date.now();
    render();LS.set("cm_cloud_at",Date.now());cloud.msg="";cloud.syncErr="";if(m)m.textContent="✓ À jour · "+new Date().toLocaleTimeString("fr-FR");if(n&&!manual&&!pullOnly)toast(`🆕 ${n} recette${n>1?"s":""} de la base commune`);if(!pullOnly)cm96Diff(before);}
    catch(e){cloud.syncErr=(e&&e.message)||"réseau ?";if(m)m.textContent="Synchro impossible pour l'instant : "+cloud.syncErr;throw e;}
    finally{cm96Flight=null;}
  })();
  return cm96Flight;
}
async function cloudMigrate(){if(!cloud.admin)return;const sb=cloud.sb;toast("⏳ Vérification de la base commune…");
  // what is really in the common book (not what this phone believes)
  const exist=new Map(),baseIds=new Set();let f=0;for(;;){const{data,error}=await sb.from("recipes").select("id,legacy_id,author_id").range(f,f+999);if(error){toast("Base inaccessible : "+error.message);return;}(data||[]).forEach(x=>{exist.set(x.legacy_id,x.author_id);baseIds.add(String(x.id));});if(!data||data.length<1000)break;f+=1000;}
  let fixed=0;for(const[id,r]of Object.entries(recipes))if(exist.has(id)&&!r.cloudAuthor){r.cloudAuthor=exist.get(id);fixed++;}
  if(fixed)LS.set("cm_recipes",recipes);
  const todo=Object.keys(recipes).filter(id=>!recipes[id].shared&&!exist.has(id)&&!cloudAliasId(id,exist,baseIds));
  if(!todo.length){cloud.msg=`✓ Tout est déjà dans la base commune (${exist.size} recettes).`;toast(cloud.msg);renderAcct();return;}
  if(!confirm(`${todo.length} recette${todo.length>1?"s":""} de ce téléphone ne ${todo.length>1?"sont":"est"} pas encore dans la base commune. Les envoyer à votre nom ?`))return;
  const H=LS.get("cm_cloudhash",{});todo.forEach(id=>{delete H[id];delete recipes[id].cloudAuthor;});H.__all=1;LS.set("cm_cloudhash",H);toast("⏳ Envoi des recettes…");
  await cloudPush();const H2=LS.get("cm_cloudhash",{});delete H2.__all;LS.set("cm_cloudhash",H2);
  const{count}=await sb.from("recipes").select("id",{count:"exact",head:true});const err=cloud.lastErr||[];
  cloud.msg=`Base commune : ${count??"?"} recettes · ${cloud.lastSent||0} envoyées maintenant`+(err.length?` · ${err.length} refusée${err.length>1?"s":""} (${err.slice(0,3).join(" ; ")})`:"");
  toast(err.length?"Envoi terminé avec des erreurs (voir Mon compte)":`✓ ${count} recettes dans la base commune`);renderAcct();}
async function loadMembers(){const{data,error}=await cloud.sb.rpc("admin_members");cloud.members=error?[]:data;if(error)toast("Liste impossible : "+error.message);$("#memList").innerHTML=membersHtml();}
function membersHtml(){const l=cloud.members;if(!l)return"";if(!l.length)return`<p class="muted">Aucun membre.</p>`;
  const S={pending:"⏳ en attente",active:"✅ actif",blocked:"⛔ bloqué"};
  return l.map(m=>`<div class="mem"><div><b>${esc(m.pseudo)}</b>${m.role==="admin"?" 👑":""} <span class="muted">· ${S[m.status]||m.status}</span><br><small class="muted">${esc(m.email||"")} · inscrit le ${new Date(m.created_at).toLocaleDateString("fr-FR")}${m.last_seen?" · vu "+ago(Date.parse(m.last_seen)):""} · ${m.recipes_count} recette${m.recipes_count>1?"s":""}</small></div>
    ${m.id===cloud.user.id?"":`<div class="row" style="gap:6px">${m.status!=="active"?`<button type="button" class="btn primary" data-act="memSet" data-id="${m.id}" data-s="active">Valider</button>`:`<button type="button" class="btn" data-act="memSet" data-id="${m.id}" data-s="blocked">Bloquer</button>`}${m.status==="active"?(m.role==="admin"?`<button type="button" class="btn ghost" data-act="memSet" data-id="${m.id}" data-s="active" data-r="member">Retirer admin</button>`:`<button type="button" class="btn ghost" data-act="memSet" data-id="${m.id}" data-s="active" data-r="admin">Rendre admin</button>`):""}</div>`}</div>`).join("");}
async function setMember(id,st,role){const{error}=await cloud.sb.rpc("admin_set_member",{member:id,new_status:st,new_role:role});if(error){toast("Refusé : "+error.message);return;}toast("Accès mis à jour");loadMembers();}
// Ouverture directe de l’éditeur de variante depuis Maisonnée.
(function(){const q=new URLSearchParams(location.search),id=q.get("variante");if(!id)return;
  let attempts=0;const timer=setInterval(()=>{if(!recipes||!recipes[id]){if(++attempts>100)clearInterval(timer);return;}
    clearInterval(timer);createRecipeVariant(id,q.get("repasSemaine"),q.get("repasCase"));
    history.replaceState(null,"",location.pathname);
  },300);
})();
// opened from Maisonnée on a recipe (?recette=<id>): its sheet (read, cook, edit), over whatever page is behind
// closing that sheet takes you back to Maisonnée (same week, the meal open again)
var fromMz=false;
(function(){const u=new URL(location.href),id=u.searchParams.get("recette");if(!id||u.searchParams.get("arriere-plan"))return;fromMz=true;
  u.searchParams.delete("recette");history.replaceState(null,"",u.pathname+u.search+u.hash);
  let n=0;const t=setInterval(()=>{n++;if(typeof recipes!=="undefined"&&recipes[id]){clearInterval(t);openRecSheet(id);if(u.searchParams.get("photoDirecte")==="1")setTimeout(()=>openPhotoPick(id),120);}else if(n>60)clearInterval(t);},250);})();
// « ＋ Recette » depuis Maisonnée (?ajouter=1) : la page Recettes avec le menu « Ajouter » ouvert
(function(){const u=new URL(location.href);if(u.searchParams.get("ajouter")!=="1"||u.searchParams.get("arriere-plan"))return;
  u.searchParams.delete("ajouter");history.replaceState(null,"",u.pathname+u.search+u.hash);
  setTimeout(()=>{view="rec";render();const m=$("#recActions");if(m)m.open=true;},400);})();
// Partage depuis l'iPhone (Raccourci « Ajouter au Carnet ») : ?lien=<adresse ou texte> ouvre Recettes, le panneau « Coller un lien » et préremplit la zone. Un appui sur « Importer » termine ; rien n'est envoyé tout seul.
(function(){const u=new URL(location.href),l=u.searchParams.get("lien");if(!l||u.searchParams.get("arriere-plan"))return;
  u.searchParams.delete("lien");history.replaceState(null,"",u.pathname+u.search+u.hash);
  let n=0;const t=setInterval(()=>{n++;const box=document.getElementById("linksIn");
    const b=document.getElementById("linksIn");
    if(b&&n>=4){clearInterval(t);if(typeof render==="function"&&view!=="rec"){view="rec";render();}const a=document.getElementById("recActions");if(a)a.open=false;const w=document.getElementById("recWebPanel");if(w)w.open=true;b.value=l.slice(0,4000);b.scrollIntoView({block:"center"});}
    else if(n>40)clearInterval(t);},250);})();
// hidden copy inside Maisonnée: no password field, so the iPhone never offers to save a password for it
if(new URLSearchParams(location.search).get("arriere-plan")){const strip=()=>document.querySelectorAll('input[type=password]').forEach(i=>{i.type="text";i.autocomplete="off";i.value="";});
  strip();new MutationObserver(strip).observe(document.body,{childList:true,subtree:true});}
(function mzBgAuthBridge(){
  const bg=new URLSearchParams(location.search).get("arriere-plan");
  if(!bg||window.parent===window){setTimeout(()=>{cloudInit().catch(()=>{});},800);return;}
  let bootT=null,booted=false;
  const runInit=()=>{if(booted)return;booted=true;clearTimeout(bootT);cloudInit().catch(()=>{});};
  window.addEventListener("message",async e=>{
    if(e.origin!==location.origin||!e.data||e.data.type!=="cm-seed-auth"||!e.data.session) return;
    try{const sb=await sbc();const{error}=await sb.auth.setSession(e.data.session);if(error)throw error;await cloudSession((await sb.auth.getSession()).data.session);runInit();}
    catch(err){cloud.initErr=(err&&err.message)||String(err||"auth");}
  });
  try{window.parent.postMessage({type:"cm-request-auth"},location.origin);}catch(e){}
  bootT=setTimeout(runInit,5000);
})();
function cmDeferCloudFlushForShop(){
  try{
    if(typeof cmHasShopPending==="function"&&cmHasShopPending())return true;
    const raw=localStorage.getItem("cm_shop_pending");
    if(raw&&raw.length>2) return true;
  }catch(e){}
  return false;
}
applyRoleUi();document.addEventListener("visibilitychange",()=>{
  if(!cloudOn())return;
  if(document.visibilityState==="hidden"){if(!cmDeferCloudFlushForShop())cloudNow();}
  else cloudSync();
});
window.addEventListener("pagehide",()=>{if(cloudOn()&&!cmDeferCloudFlushForShop())cloudNow();});
/* ---------- boot ---------- */
{const v=$("#v-wine"),inn=$("#winesIn");while(inn.firstChild)v.appendChild(inn.firstChild);const h=v.querySelector(".row");if(h){h.querySelector("[data-act=closeWines]")?.remove();}
  const b=document.createElement("p");b.className="muted";b.style.cssText="margin:0;font-size:13px";b.textContent="Vos bouteilles : ajoutez-les avec leur appellation, type, millésime et quantité ; touchez − / + quand vous en ouvrez ou en achetez. Liez un vin à une recette ou à un repas prévu dans sa fiche.";h&&h.after(b);}
(()=>{const w=$("#welcome");if(!w)return;const h=new Date().getHours(),nm=myName&&myName();
  $("#welcomeSub").textContent=(h<11?"Bonjour":h<18?"Bon après-midi":"Bonsoir")+(nm?" "+nm:"")+" · "+new Date().toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long"});
  w.hidden=false;const close=()=>{if(w.hidden)return;w.classList.add("out");setTimeout(()=>{w.hidden=true;w.classList.remove("out");},400);};w.addEventListener("click",close);setTimeout(close,3500);})();
const SEED={"blanquette-veau": {"cat": "Plat", "ing": [{"n": "veau à blanquette", "q": 800, "r": "Boucherie & poisson", "u": "g"}, {"n": "carottes", "q": 3, "r": "Fruits & légumes", "u": "pièce"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "champignons", "q": 250, "r": "Fruits & légumes", "u": "g"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "beurre", "q": 40, "r": "Crémerie", "u": "g"}, {"n": "farine", "q": 40, "r": "Épicerie", "u": "g"}, {"n": "cubes de bouillon", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "riz", "q": 300, "r": "Épicerie", "u": "g"}], "name": "Blanquette de veau", "serves": 4, "steps": "Couvrir la viande d'eau avec le bouillon, l'oignon et les carottes, cuire 1 h 30.\nPoêler les champignons.\nFaire un roux beurre-farine, mouiller avec le bouillon filtré.\nAjouter crème, viande et champignons. Servir avec le riz.", "time": 120}, "boeuf-bourguignon": {"cat": "Plat", "ing": [{"n": "bœuf à braiser", "q": 1, "r": "Boucherie & poisson", "u": "kg"}, {"n": "lardons", "q": 200, "r": "Boucherie & poisson", "u": "g"}, {"n": "vin rouge", "q": 75, "r": "Épicerie", "u": "cl"}, {"n": "carottes", "q": 4, "r": "Fruits & légumes", "u": "pièce"}, {"n": "oignons", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "champignons", "q": 250, "r": "Fruits & légumes", "u": "g"}, {"n": "farine", "q": 2, "r": "Épicerie", "u": "c. à s."}, {"n": "pommes de terre", "q": 1, "r": "Fruits & légumes", "u": "kg"}], "name": "Bœuf bourguignon", "serves": 4, "steps": "Dorer la viande et les lardons.\nAjouter oignons, carottes, farine, puis le vin.\nMijoter 2 h 30 à couvert.\nAjouter les champignons 20 min avant la fin. Servir avec des pommes de terre vapeur.", "time": 180}, "cabillaud-papillote": {"cat": "Rapide", "ing": [{"n": "dos de cabillaud", "q": 4, "r": "Boucherie & poisson", "u": "pièce"}, {"n": "courgettes", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "tomates cerises", "q": 250, "r": "Fruits & légumes", "u": "g"}, {"n": "citrons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "huile d'olive", "q": 2, "r": "Épicerie", "u": "c. à s."}, {"n": "semoule", "q": 300, "r": "Épicerie", "u": "g"}], "name": "Cabillaud en papillote", "serves": 4, "steps": "Répartir légumes en dés sur 4 feuilles de papier cuisson.\nPoser le poisson, citron et huile, fermer.\nCuire 15 min à 200 °C.\nServir avec la semoule.", "time": 25}, "chili-con-carne": {"cat": "Plat", "ing": [{"n": "bœuf haché", "q": 500, "r": "Boucherie & poisson", "u": "g"}, {"n": "haricots rouges", "q": 2, "r": "Épicerie", "u": "boîte"}, {"n": "coulis de tomate", "q": 70, "r": "Épicerie", "u": "cl"}, {"n": "oignons", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "poivrons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "cumin", "q": 1, "r": "Épicerie", "u": "c. à s."}, {"n": "riz", "q": 300, "r": "Épicerie", "u": "g"}], "name": "Chili con carne", "serves": 4, "steps": "Faire revenir oignons et poivron.\nAjouter la viande et le cumin.\nVerser coulis et haricots égouttés, mijoter 30 min.\nServir avec le riz.", "time": 50}, "crepes": {"cat": "Dessert", "ing": [{"n": "farine", "q": 250, "r": "Épicerie", "u": "g"}, {"n": "œufs", "q": 4, "r": "Crémerie", "u": "pièce"}, {"n": "lait", "q": 50, "r": "Crémerie", "u": "cl"}, {"n": "beurre", "q": 50, "r": "Crémerie", "u": "g"}, {"n": "sucre vanillé", "q": 1, "r": "Épicerie", "u": "sachet"}], "name": "Crêpes", "serves": 4, "steps": "Mélanger farine et œufs, puis le lait petit à petit.\nAjouter le beurre fondu et le sucre vanillé.\nLaisser reposer 30 min si possible.\nCuire à la poêle chaude.", "time": 30}, "croque-monsieur": {"cat": "Rapide", "ing": [{"n": "pain de mie", "q": 16, "r": "Boulangerie", "u": "tranche"}, {"n": "jambon", "q": 8, "r": "Boucherie & poisson", "u": "tranche"}, {"n": "emmental", "q": 8, "r": "Crémerie", "u": "tranche"}, {"n": "beurre", "q": 40, "r": "Crémerie", "u": "g"}, {"n": "salade verte", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Croque-monsieur", "serves": 4, "steps": "Beurrer le pain.\nGarnir de jambon et d'emmental.\nCuire 10 min à 200 °C ou à la poêle.\nServir avec la salade.", "time": 20}, "croziflette": {"cat": "Plat", "ing": [{"n": "crozets", "q": 400, "r": "Épicerie", "u": "g"}, {"n": "lardons", "q": 200, "r": "Boucherie & poisson", "u": "g"}, {"n": "oignons", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "reblochon", "q": 1, "r": "Crémerie", "u": "pièce"}], "name": "Croziflette", "serves": 4, "steps": "Cuire les crozets 15 min.\nDorer oignons et lardons.\nMélanger avec la crème dans un plat, couvrir de reblochon.\nGratiner 20 min à 200 °C.", "time": 45}, "crumble-pommes": {"cat": "Dessert", "ing": [{"n": "pommes", "q": 6, "r": "Fruits & légumes", "u": "pièce"}, {"n": "farine", "q": 150, "r": "Épicerie", "u": "g"}, {"n": "sucre", "q": 100, "r": "Épicerie", "u": "g"}, {"n": "beurre", "q": 100, "r": "Crémerie", "u": "g"}, {"n": "cannelle", "q": 1, "r": "Épicerie", "u": "c. à c."}], "name": "Crumble aux pommes", "serves": 4, "steps": "Couper les pommes en dés, les mettre dans un plat avec la cannelle.\nSabler farine, sucre et beurre du bout des doigts.\nRecouvrir les pommes.\nCuire 30 min à 180 °C.", "time": 45}, "curry-pois-chiches": {"cat": "Végé", "ing": [{"n": "pois chiches", "q": 2, "r": "Épicerie", "u": "boîte"}, {"n": "lait de coco", "q": 40, "r": "Épicerie", "u": "cl"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "épinards", "q": 200, "r": "Fruits & légumes", "u": "g"}, {"n": "pâte de curry", "q": 2, "r": "Épicerie", "u": "c. à s."}, {"n": "riz", "q": 300, "r": "Épicerie", "u": "g"}], "name": "Curry de pois chiches", "serves": 4, "steps": "Faire revenir l'oignon avec la pâte de curry.\nAjouter pois chiches égouttés et lait de coco, mijoter 15 min.\nIncorporer les épinards en fin de cuisson.\nServir avec le riz.", "time": 30}, "dahl-lentilles": {"cat": "Végé", "ing": [{"n": "lentilles corail", "q": 300, "r": "Épicerie", "u": "g"}, {"n": "lait de coco", "q": 40, "r": "Épicerie", "u": "cl"}, {"n": "tomates concassées", "q": 1, "r": "Épicerie", "u": "boîte"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "curry en poudre", "q": 2, "r": "Épicerie", "u": "c. à c."}, {"n": "gingembre", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "riz basmati", "q": 300, "r": "Épicerie", "u": "g"}], "name": "Dahl de lentilles corail", "serves": 4, "steps": "Faire revenir oignon, gingembre râpé et curry.\nAjouter lentilles, tomates, lait de coco et 50 cl d'eau.\nCuire 20 min en remuant.\nServir avec le riz.", "time": 30}, "gateau-yaourt": {"cat": "Dessert", "ing": [{"n": "yaourts nature", "q": 1, "r": "Crémerie", "u": "pièce"}, {"n": "œufs", "q": 3, "r": "Crémerie", "u": "pièce"}, {"n": "farine", "q": 250, "r": "Épicerie", "u": "g"}, {"n": "sucre", "q": 150, "r": "Épicerie", "u": "g"}, {"n": "huile", "q": 10, "r": "Épicerie", "u": "cl"}, {"n": "levure chimique", "q": 1, "r": "Épicerie", "u": "sachet"}], "name": "Gâteau au yaourt", "serves": 4, "steps": "Mélanger yaourt, sucre et œufs.\nAjouter farine, levure puis huile.\nVerser dans un moule beurré.\nCuire 35 min à 180 °C.", "time": 45}, "gratin-courgettes": {"cat": "Végé", "ing": [{"n": "courgettes", "q": 4, "r": "Fruits & légumes", "u": "pièce"}, {"n": "œufs", "q": 2, "r": "Crémerie", "u": "pièce"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "gruyère râpé", "q": 100, "r": "Crémerie", "u": "g"}, {"n": "gousses d'ail", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Gratin de courgettes", "serves": 4, "steps": "Couper les courgettes en rondelles et les faire revenir avec l'ail.\nLes mettre dans un plat.\nVerser œufs battus avec la crème, couvrir de gruyère.\nCuire 25 min à 200 °C.", "time": 45}, "gratin-dauphinois": {"cat": "Plat", "ing": [{"n": "pommes de terre", "q": 1, "r": "Fruits & légumes", "u": "kg"}, {"n": "lait", "q": 50, "r": "Crémerie", "u": "cl"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "gousses d'ail", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "jambon", "q": 4, "r": "Boucherie & poisson", "u": "tranche"}, {"n": "salade verte", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Gratin dauphinois et jambon", "serves": 4, "steps": "Trancher finement les pommes de terre.\nLes cuire 10 min dans le lait avec l'ail.\nVerser dans un plat avec la crème.\nCuire 50 min à 180 °C, servir avec jambon et salade.", "time": 75}, "hachis-parmentier": {"cat": "Plat", "ing": [{"n": "pommes de terre", "q": 1, "r": "Fruits & légumes", "u": "kg"}, {"n": "bœuf haché", "q": 500, "r": "Boucherie & poisson", "u": "g"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "lait", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "beurre", "q": 50, "r": "Crémerie", "u": "g"}, {"n": "gruyère râpé", "q": 80, "r": "Crémerie", "u": "g"}], "name": "Hachis parmentier", "serves": 4, "steps": "Cuire les pommes de terre, écraser en purée avec lait et beurre.\nFaire revenir l'oignon et la viande.\nMonter viande puis purée dans un plat, parsemer de gruyère.\nGratiner 20 min à 200 °C.", "time": 60}, "lasagnes-bolognaises": {"cat": "Plat", "ing": [{"n": "feuilles de lasagne", "q": 250, "r": "Épicerie", "u": "g"}, {"n": "bœuf haché", "q": 500, "r": "Boucherie & poisson", "u": "g"}, {"n": "coulis de tomate", "q": 70, "r": "Épicerie", "u": "cl"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "carottes", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "lait", "q": 50, "r": "Crémerie", "u": "cl"}, {"n": "beurre", "q": 40, "r": "Crémerie", "u": "g"}, {"n": "farine", "q": 40, "r": "Épicerie", "u": "g"}, {"n": "gruyère râpé", "q": 100, "r": "Crémerie", "u": "g"}], "name": "Lasagnes bolognaises", "serves": 4, "steps": "Préparer la bolognaise : oignon, carottes, viande, coulis, 20 min.\nFaire une béchamel avec beurre, farine et lait.\nAlterner pâtes, bolognaise et béchamel.\nParsemer de gruyère, cuire 35 min à 180 °C.", "time": 75}, "minestrone": {"cat": "Soupe", "ing": [{"n": "carottes", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "courgettes", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "haricots blancs", "q": 1, "r": "Épicerie", "u": "boîte"}, {"n": "tomates concassées", "q": 1, "r": "Épicerie", "u": "boîte"}, {"n": "petites pâtes", "q": 100, "r": "Épicerie", "u": "g"}, {"n": "cubes de bouillon", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "parmesan", "q": 40, "r": "Crémerie", "u": "g"}], "name": "Minestrone", "serves": 4, "steps": "Faire revenir les légumes en dés.\nAjouter tomates, bouillon et 1 l d'eau, cuire 20 min.\nAjouter haricots et pâtes, 10 min.\nServir avec le parmesan.", "time": 45}, "omelette-champignons": {"cat": "Rapide", "ing": [{"n": "œufs", "q": 8, "r": "Crémerie", "u": "pièce"}, {"n": "champignons", "q": 250, "r": "Fruits & légumes", "u": "g"}, {"n": "ciboulette", "q": 1, "r": "Fruits & légumes", "u": "botte"}, {"n": "salade verte", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "baguette", "q": 1, "r": "Boulangerie", "u": "pièce"}], "name": "Omelette aux champignons", "serves": 4, "steps": "Poêler les champignons émincés.\nBattre les œufs avec la ciboulette.\nVerser sur les champignons, cuire à feu doux.\nServir avec salade et baguette.", "time": 15}, "pates-carbonara": {"cat": "Rapide", "ing": [{"n": "spaghetti", "q": 400, "r": "Épicerie", "u": "g"}, {"n": "lardons", "q": 200, "r": "Boucherie & poisson", "u": "g"}, {"n": "œufs", "q": 3, "r": "Crémerie", "u": "pièce"}, {"n": "parmesan", "q": 60, "r": "Crémerie", "u": "g"}, {"n": "poivre", "q": 0, "r": "Épicerie", "u": "pièce"}], "name": "Pâtes carbonara", "serves": 4, "steps": "Cuire les pâtes.\nDorer les lardons à sec.\nBattre œufs et parmesan, poivrer.\nHors du feu, mélanger pâtes, lardons et œufs avec un peu d'eau de cuisson.", "time": 20}, "pates-pesto": {"cat": "Rapide", "ing": [{"n": "pâtes", "q": 400, "r": "Épicerie", "u": "g"}, {"n": "pots de pesto", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "tomates cerises", "q": 250, "r": "Fruits & légumes", "u": "g"}, {"n": "mozzarella", "q": 125, "r": "Crémerie", "u": "g"}, {"n": "pignons de pin", "q": 30, "r": "Épicerie", "u": "g"}], "name": "Pâtes au pesto et tomates cerises", "serves": 4, "steps": "Cuire les pâtes.\nCouper tomates cerises et mozzarella.\nMélanger pâtes chaudes et pesto.\nAjouter tomates, mozzarella et pignons grillés.", "time": 15}, "poulet-basquaise": {"cat": "Plat", "ing": [{"n": "cuisses de poulet", "q": 4, "r": "Boucherie & poisson", "u": "pièce"}, {"n": "poivrons", "q": 3, "r": "Fruits & légumes", "u": "pièce"}, {"n": "tomates", "q": 4, "r": "Fruits & légumes", "u": "pièce"}, {"n": "oignons", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "gousses d'ail", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "huile d'olive", "q": 2, "r": "Épicerie", "u": "c. à s."}, {"n": "riz", "q": 300, "r": "Épicerie", "u": "g"}, {"n": "piment d'Espelette", "q": 1, "r": "Épicerie", "u": "pincée"}], "name": "Poulet basquaise", "serves": 4, "steps": "Dorer le poulet dans l'huile, réserver.\nFaire revenir oignons, ail et poivrons en lanières.\nAjouter les tomates, le piment et le poulet, couvrir 40 min.\nServir avec le riz.", "time": 60}, "poulet-roti": {"cat": "Plat", "ing": [{"n": "poulet entier", "q": 1, "r": "Boucherie & poisson", "u": "pièce"}, {"n": "pommes de terre", "q": 1, "r": "Fruits & légumes", "u": "kg"}, {"n": "citrons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "gousses d'ail", "q": 4, "r": "Fruits & légumes", "u": "pièce"}, {"n": "beurre", "q": 30, "r": "Crémerie", "u": "g"}, {"n": "thym", "q": 1, "r": "Fruits & légumes", "u": "botte"}], "name": "Poulet rôti et pommes de terre", "serves": 4, "steps": "Glisser citron, ail et thym dans le poulet, beurrer la peau.\nEntourer de pommes de terre en quartiers.\nRôtir 1 h 15 à 200 °C en arrosant.\nLaisser reposer 10 min avant de découper.", "time": 90}, "quiche-lorraine": {"cat": "Plat", "ing": [{"n": "pâte brisée", "q": 1, "r": "Crémerie", "u": "pièce"}, {"n": "lardons", "q": 200, "r": "Boucherie & poisson", "u": "g"}, {"n": "œufs", "q": 3, "r": "Crémerie", "u": "pièce"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "lait", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "salade verte", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Quiche lorraine", "serves": 4, "steps": "Étaler la pâte dans un moule.\nDorer les lardons et les répartir.\nBattre œufs, crème et lait, verser.\nCuire 35 min à 180 °C, servir avec la salade.", "time": 50}, "risotto-champignons": {"cat": "Végé", "ing": [{"n": "riz arborio", "q": 300, "r": "Épicerie", "u": "g"}, {"n": "champignons", "q": 400, "r": "Fruits & légumes", "u": "g"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "vin blanc", "q": 10, "r": "Épicerie", "u": "cl"}, {"n": "cubes de bouillon", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "parmesan", "q": 60, "r": "Crémerie", "u": "g"}, {"n": "beurre", "q": 30, "r": "Crémerie", "u": "g"}], "name": "Risotto aux champignons", "serves": 4, "steps": "Poêler les champignons, réserver.\nNacrer le riz avec l'oignon, déglacer au vin blanc.\nAjouter le bouillon louche par louche pendant 18 min.\nFinir avec champignons, beurre et parmesan.", "time": 35}, "salade-cesar": {"cat": "Rapide", "ing": [{"n": "laitues romaines", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "blancs de poulet", "q": 400, "r": "Boucherie & poisson", "u": "g"}, {"n": "parmesan", "q": 60, "r": "Crémerie", "u": "g"}, {"n": "croûtons", "q": 1, "r": "Boulangerie", "u": "sachet"}, {"n": "sauce César", "q": 3, "r": "Épicerie", "u": "c. à s."}], "name": "Salade César", "serves": 4, "steps": "Cuire le poulet à la poêle, le trancher.\nLaver et couper la salade.\nAssembler avec croûtons et copeaux de parmesan.\nAssaisonner au dernier moment.", "time": 25}, "saumon-riz-brocoli": {"cat": "Rapide", "ing": [{"n": "pavés de saumon", "q": 4, "r": "Boucherie & poisson", "u": "pièce"}, {"n": "riz", "q": 300, "r": "Épicerie", "u": "g"}, {"n": "brocoli", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "citrons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "sauce soja", "q": 3, "r": "Épicerie", "u": "c. à s."}], "name": "Saumon, riz et brocoli", "serves": 4, "steps": "Cuire le riz.\nCuire le brocoli à la vapeur 8 min.\nPoêler le saumon 4 min par face.\nArroser de soja et de citron.", "time": 25}, "soupe-legumes": {"cat": "Soupe", "ing": [{"n": "carottes", "q": 3, "r": "Fruits & légumes", "u": "pièce"}, {"n": "poireaux", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "pommes de terre", "q": 500, "r": "Fruits & légumes", "u": "g"}, {"n": "navets", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "cubes de bouillon", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "baguette", "q": 1, "r": "Boulangerie", "u": "pièce"}, {"n": "emmental râpé", "q": 100, "r": "Crémerie", "u": "g"}], "name": "Soupe de légumes", "serves": 4, "steps": "Éplucher et couper les légumes.\nCouvrir d'eau avec le bouillon, cuire 30 min.\nMixer.\nServir avec baguette et fromage râpé.", "time": 45}, "soupe-potiron": {"cat": "Soupe", "ing": [{"n": "potiron", "q": 1, "r": "Fruits & légumes", "u": "kg"}, {"n": "pommes de terre", "q": 300, "r": "Fruits & légumes", "u": "g"}, {"n": "oignons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "cubes de bouillon", "q": 1, "r": "Épicerie", "u": "pièce"}, {"n": "crème fraîche", "q": 10, "r": "Crémerie", "u": "cl"}, {"n": "pain de campagne", "q": 1, "r": "Boulangerie", "u": "pièce"}], "name": "Velouté de potiron", "serves": 4, "steps": "Faire revenir l'oignon.\nAjouter potiron et pommes de terre en dés, couvrir d'eau avec le bouillon.\nCuire 25 min puis mixer avec la crème.\nServir avec le pain.", "time": 40}, "tacos-maison": {"cat": "Rapide", "ing": [{"n": "tortillas", "q": 8, "r": "Boulangerie", "u": "pièce"}, {"n": "bœuf haché", "q": 400, "r": "Boucherie & poisson", "u": "g"}, {"n": "tomates", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "avocats", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "cheddar râpé", "q": 100, "r": "Crémerie", "u": "g"}, {"n": "salade verte", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "oignons rouges", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Tacos maison", "serves": 4, "steps": "Cuire la viande avec l'oignon rouge.\nCouper tomates, avocats et salade.\nChauffer les tortillas.\nChacun garnit à table.", "time": 25}, "tarte-poireaux": {"cat": "Végé", "ing": [{"n": "pâte brisée", "q": 1, "r": "Crémerie", "u": "pièce"}, {"n": "poireaux", "q": 4, "r": "Fruits & légumes", "u": "pièce"}, {"n": "œufs", "q": 3, "r": "Crémerie", "u": "pièce"}, {"n": "crème fraîche", "q": 20, "r": "Crémerie", "u": "cl"}, {"n": "gruyère râpé", "q": 80, "r": "Crémerie", "u": "g"}, {"n": "beurre", "q": 20, "r": "Crémerie", "u": "g"}], "name": "Tarte aux poireaux", "serves": 4, "steps": "Émincer les poireaux et les fondre 15 min au beurre.\nÉtaler la pâte, garnir de poireaux.\nVerser œufs battus avec la crème, parsemer de gruyère.\nCuire 30 min à 180 °C.", "time": 50}, "wok-poulet": {"cat": "Rapide", "ing": [{"n": "blancs de poulet", "q": 500, "r": "Boucherie & poisson", "u": "g"}, {"n": "nouilles chinoises", "q": 300, "r": "Épicerie", "u": "g"}, {"n": "carottes", "q": 2, "r": "Fruits & légumes", "u": "pièce"}, {"n": "poivrons", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "courgettes", "q": 1, "r": "Fruits & légumes", "u": "pièce"}, {"n": "sauce soja", "q": 4, "r": "Épicerie", "u": "c. à s."}, {"n": "gingembre", "q": 1, "r": "Fruits & légumes", "u": "pièce"}], "name": "Wok de poulet aux légumes", "serves": 4, "steps": "Cuire les nouilles.\nSaisir le poulet en lanières au wok.\nAjouter les légumes en julienne et le gingembre, 5 min.\nMélanger nouilles et sauce soja.", "time": 25}};
mode="local";
/* recipe packs: added once to the notebook (a deleted recipe is not brought back) */
const PACKS={"sushi1":{"sushi-au-saumon": {"name": "Sushi au saumon", "cat": "Entrée", "cats": ["Plat"], "serves": 4, "time": 75, "tags": [], "ing": [{"q": 300, "u": "g", "n": "riz à sushi", "r": "Épicerie"}, {"q": 5, "u": "c. à s.", "n": "vinaigre de riz", "r": "Épicerie"}, {"q": 1, "u": "c. à s.", "n": "sucre", "r": "Épicerie"}, {"q": 1, "u": "c. à c.", "n": "sel", "r": "Épicerie"}, {"q": 300, "u": "g", "n": "saumon frais extra-frais (qualité sashimi)", "r": "Boucherie & poisson"}, {"q": 1, "u": "c. à c.", "n": "wasabi", "r": "Épicerie"}, {"q": 1, "u": "pièce", "n": "sauce soja (flacon)", "r": "Épicerie"}, {"q": 1, "u": "pièce", "n": "gingembre mariné (pot)", "r": "Épicerie"}], "steps": "Rincez le riz à sushi dans un saladier d'eau froide en le frottant doucement entre vos mains, videz l'eau trouble et recommencez 4 à 5 fois, jusqu'à ce que l'eau reste presque claire. Égouttez 15 min dans une passoire.\nMettez le riz dans une casserole avec son volume d'eau froide plus 10 % (pour 300 g de riz : 33 cl d'eau). Couvrez, portez à ébullition à feu vif (8/9), puis baissez à feu doux (2/9) et cuisez 12 min sans soulever le couvercle. Éteignez et laissez reposer 10 min, toujours couvert.\nPendant ce temps, mélangez le vinaigre de riz, le sucre et le sel dans un bol jusqu'à ce qu'ils fondent (passez 20 secondes au micro-ondes si besoin).\nÉtalez le riz chaud dans un grand plat. Versez le vinaigre en pluie et mélangez en « coupant » le riz avec une spatule (sans l'écraser), en l'éventant pour le faire refroidir et briller. Couvrez d'un torchon humide : il doit être à température ambiante avant de l'utiliser.\nCoupez le saumon (sans peau ni arêtes) en tranches de 5 mm d'épaisseur, en biais, de la taille d'un doigt (7 × 2,5 cm). Gardez-le au frais jusqu'au dernier moment.\nPréparez un bol d'eau froide avec un trait de vinaigre de riz : mouillez-vous les mains avant chaque sushi pour que le riz ne colle pas.\nPrenez 20 g de riz (une grosse noix) et formez une petite boule allongée en la pressant doucement dans le creux de la main : elle doit tenir sans être tassée.\nPosez une pointe de wasabi sur une tranche de saumon, posez la boulette de riz dessus et pressez légèrement avec deux doigts pour que le poisson épouse le riz. Retournez : le saumon dessus.\nServez aussitôt avec la sauce soja, le gingembre mariné et un peu de wasabi. Trempez le côté poisson (pas le riz) dans la sauce soja."}, "maki-au-saumon": {"name": "Maki au saumon", "cat": "Entrée", "cats": ["Plat"], "serves": 4, "time": 75, "tags": [], "ing": [{"q": 300, "u": "g", "n": "riz à sushi", "r": "Épicerie"}, {"q": 5, "u": "c. à s.", "n": "vinaigre de riz", "r": "Épicerie"}, {"q": 1, "u": "c. à s.", "n": "sucre", "r": "Épicerie"}, {"q": 1, "u": "c. à c.", "n": "sel", "r": "Épicerie"}, {"q": 250, "u": "g", "n": "saumon frais extra-frais (qualité sashimi)", "r": "Boucherie & poisson"}, {"q": 4, "u": "pièce", "n": "feuilles d'algue nori", "r": "Épicerie"}, {"q": 1, "u": "c. à c.", "n": "wasabi", "r": "Épicerie"}, {"q": 1, "u": "pièce", "n": "sauce soja (flacon)", "r": "Épicerie"}], "steps": "Rincez le riz à sushi dans un saladier d'eau froide en le frottant doucement entre vos mains, videz l'eau trouble et recommencez 4 à 5 fois, jusqu'à ce que l'eau reste presque claire. Égouttez 15 min dans une passoire.\nMettez le riz dans une casserole avec son volume d'eau froide plus 10 % (pour 300 g de riz : 33 cl d'eau). Couvrez, portez à ébullition à feu vif (8/9), puis baissez à feu doux (2/9) et cuisez 12 min sans soulever le couvercle. Éteignez et laissez reposer 10 min, toujours couvert.\nPendant ce temps, mélangez le vinaigre de riz, le sucre et le sel dans un bol jusqu'à ce qu'ils fondent (passez 20 secondes au micro-ondes si besoin).\nÉtalez le riz chaud dans un grand plat. Versez le vinaigre en pluie et mélangez en « coupant » le riz avec une spatule (sans l'écraser), en l'éventant pour le faire refroidir et briller. Couvrez d'un torchon humide : il doit être à température ambiante avant de l'utiliser.\nCoupez le saumon en bâtonnets de 1 cm de côté, de la longueur de la feuille.\nCoupez chaque feuille de nori en deux dans la largeur. Posez une demi-feuille sur la natte de bambou (couverte de film alimentaire), face brillante en dessous, le long côté vers vous.\nLes mains mouillées, étalez une fine couche de riz (environ 90 g) sur la feuille en laissant 1 cm libre en haut. Ne tassez pas.\nTracez un trait de wasabi au milieu du riz et posez un bâtonnet de saumon dessus.\nSoulevez le bord de la natte et roulez en serrant fermement avec les doigts pour que la garniture reste au centre, jusqu'à la bande libre. Mouillez-la légèrement pour coller. Pressez le rouleau dans la natte pour le rendre bien rond.\nAvec un couteau bien aiguisé et mouillé, coupez chaque rouleau en deux, puis chaque moitié en 3 : 6 makis par rouleau. Essuyez et remouillez la lame entre chaque coupe.\nServez avec la sauce soja et le wasabi."}, "futomakis-avocat-concombre-gambas": {"name": "Futomakis avocat, concombre et gambas", "cat": "Entrée", "cats": ["Plat"], "serves": 4, "time": 80, "tags": [], "ing": [{"q": 300, "u": "g", "n": "riz à sushi", "r": "Épicerie"}, {"q": 5, "u": "c. à s.", "n": "vinaigre de riz", "r": "Épicerie"}, {"q": 1, "u": "c. à s.", "n": "sucre", "r": "Épicerie"}, {"q": 1, "u": "c. à c.", "n": "sel", "r": "Épicerie"}, {"q": 8, "u": "pièce", "n": "gambas crues", "r": "Boucherie & poisson"}, {"q": 1, "u": "pièce", "n": "avocat mûr", "r": "Fruits & légumes"}, {"q": 0.5, "u": "pièce", "n": "concombre", "r": "Fruits & légumes"}, {"q": 4, "u": "pièce", "n": "feuilles d'algue nori", "r": "Épicerie"}, {"q": 1, "u": "c. à s.", "n": "mayonnaise", "r": "Épicerie"}, {"q": 1, "u": "pièce", "n": "citron vert", "r": "Fruits & légumes"}, {"q": 1, "u": "pièce", "n": "sauce soja (flacon)", "r": "Épicerie"}], "steps": "Rincez le riz à sushi dans un saladier d'eau froide en le frottant doucement entre vos mains, videz l'eau trouble et recommencez 4 à 5 fois, jusqu'à ce que l'eau reste presque claire. Égouttez 15 min dans une passoire.\nMettez le riz dans une casserole avec son volume d'eau froide plus 10 % (pour 300 g de riz : 33 cl d'eau). Couvrez, portez à ébullition à feu vif (8/9), puis baissez à feu doux (2/9) et cuisez 12 min sans soulever le couvercle. Éteignez et laissez reposer 10 min, toujours couvert.\nPendant ce temps, mélangez le vinaigre de riz, le sucre et le sel dans un bol jusqu'à ce qu'ils fondent (passez 20 secondes au micro-ondes si besoin).\nÉtalez le riz chaud dans un grand plat. Versez le vinaigre en pluie et mélangez en « coupant » le riz avec une spatule (sans l'écraser), en l'éventant pour le faire refroidir et briller. Couvrez d'un torchon humide : il doit être à température ambiante avant de l'utiliser.\nDécortiquez les gambas en gardant la queue si vous voulez, retirez le filament noir du dos. Plongez-les 2 min dans de l'eau bouillante salée : elles deviennent roses. Refroidissez-les dans l'eau froide, retirez la queue et coupez-les en deux dans la longueur.\nCoupez l'avocat en deux, retirez le noyau, pelez-le et coupez-le en lamelles ; arrosez de jus de citron vert pour qu'il ne noircisse pas. Coupez le concombre en bâtonnets de 1 cm sans les graines.\nPosez une feuille de nori entière sur la natte (couverte de film), face brillante en dessous. Les mains mouillées, étalez une couche de riz (environ 120 g) en laissant 2 cm libres en haut.\nAu milieu du riz, alignez les gambas, l'avocat et le concombre, et ajoutez un petit trait de mayonnaise. Ne mettez pas trop de garniture, sinon le rouleau ne fermera pas.\nRoulez en serrant avec la natte jusqu'à la bande libre, mouillez-la pour coller, puis pressez le rouleau pour le rendre régulier. Laissez reposer 5 min, collure en dessous.\nCoupez chaque futomaki en 8 tranches avec un couteau mouillé, en essuyant la lame entre chaque coupe. Servez avec la sauce soja."}},"sante1":{"ratatouille": {"name": "Ratatouille", "cat": "Végé", "serves": 4, "time": 60, "tags": ["legumes", "reequilibrage", "lowcarb"], "light": true, "ing": [{"n": "aubergines", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "courgettes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "poivrons", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "gousses d'ail", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "herbes de Provence", "q": 1, "u": "c. à s.", "r": "Épicerie"}, {"n": "huile d'olive", "q": 3, "u": "c. à s.", "r": "Épicerie"}], "steps": "Couper tous les légumes en dés.\nFaire revenir oignons et ail dans l'huile, puis les poivrons 5 min.\nAjouter aubergines et courgettes, 10 min, puis tomates et herbes.\nMijoter 35 min à couvert. Servir chaud ou froid, avec un œuf au plat si besoin."}, "tian-provencal": {"name": "Tian provençal", "cat": "Végé", "serves": 4, "time": 60, "tags": ["legumes", "lowcarb"], "light": true, "ing": [{"n": "courgettes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "aubergines", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "gousses d'ail", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "thym", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "huile d'olive", "q": 3, "u": "c. à s.", "r": "Épicerie"}, {"n": "feta", "q": 100, "u": "g", "r": "Crémerie"}], "steps": "Émincer l'oignon et l'étaler au fond d'un plat avec l'ail.\nCouper les légumes en rondelles fines et les alterner debout dans le plat.\nArroser d'huile, parsemer de thym, saler, poivrer.\nCuire 45 min à 180 °C, émietter la feta 10 min avant la fin."}, "veloute-brocoli": {"name": "Velouté de brocoli", "cat": "Soupe", "serves": 4, "time": 30, "tags": ["legumes", "lowcarb", "reequilibrage"], "light": true, "ing": [{"n": "brocoli", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "cubes de bouillon", "q": 1, "u": "pièce", "r": "Épicerie"}, {"n": "fromage frais", "q": 100, "u": "g", "r": "Crémerie"}, {"n": "graines de courge", "q": 30, "u": "g", "r": "Épicerie"}], "steps": "Faire revenir l'oignon émincé.\nAjouter le brocoli en bouquets, couvrir d'eau avec le bouillon.\nCuire 20 min puis mixer avec le fromage frais.\nServir parsemé de graines de courge grillées."}, "chili-sin-carne": {"name": "Chili sin carne", "cat": "Végé", "serves": 4, "time": 40, "tags": ["legumes", "reequilibrage"], "light": true, "ing": [{"n": "haricots rouges", "q": 2, "u": "boîte", "r": "Épicerie"}, {"n": "maïs (conserve)", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "tomates concassées", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "poivrons", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "carottes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "cumin", "q": 1, "u": "c. à s.", "r": "Épicerie"}, {"n": "riz complet", "q": 250, "u": "g", "r": "Épicerie"}], "steps": "Faire revenir oignon, poivrons et carottes en dés.\nAjouter cumin, tomates, haricots et maïs égouttés.\nMijoter 25 min.\nServir avec le riz complet."}, "poivrons-farcis-quinoa": {"name": "Poivrons farcis au quinoa", "cat": "Végé", "serves": 4, "time": 50, "tags": ["legumes", "reequilibrage"], "light": true, "ing": [{"n": "poivrons", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "quinoa", "q": 150, "u": "g", "r": "Épicerie"}, {"n": "courgettes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates cerises", "q": 200, "u": "g", "r": "Fruits & légumes"}, {"n": "feta", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "basilic", "q": 1, "u": "botte", "r": "Fruits & légumes"}], "steps": "Cuire le quinoa 12 min.\nFaire revenir oignon et courgette en dés, ajouter les tomates coupées.\nMélanger avec le quinoa, la feta et le basilic, garnir les poivrons évidés.\nCuire 30 min à 180 °C."}, "bowl-patate-douce": {"name": "Bowl patate douce et pois chiches", "cat": "Végé", "serves": 4, "time": 35, "tags": ["legumes", "reequilibrage"], "light": true, "ing": [{"n": "patates douces", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "pois chiches", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "jeunes pousses d'épinards", "q": 150, "u": "g", "r": "Fruits & légumes"}, {"n": "avocats", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "concombre", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "yaourt grec", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "paprika", "q": 1, "u": "c. à c.", "r": "Épicerie"}], "steps": "Couper les patates douces en cubes, rôtir 25 min à 200 °C avec les pois chiches et le paprika.\nPréparer une sauce yaourt, citron, sel.\nGarnir les bols de pousses d'épinards, concombre et avocat.\nAjouter patates douces et pois chiches, napper de sauce."}, "poelee-legumes-quinoa": {"name": "Poêlée de légumes d'automne au quinoa", "cat": "Végé", "serves": 4, "time": 35, "tags": ["legumes", "reequilibrage"], "light": true, "ing": [{"n": "quinoa", "q": 250, "u": "g", "r": "Épicerie"}, {"n": "butternut", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "champignons", "q": 250, "u": "g", "r": "Fruits & légumes"}, {"n": "poireaux", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "noisettes", "q": 40, "u": "g", "r": "Épicerie"}, {"n": "huile d'olive", "q": 2, "u": "c. à s.", "r": "Épicerie"}], "steps": "Cuire le quinoa.\nPoêler la butternut en dés 15 min dans l'huile.\nAjouter poireaux émincés et champignons, 10 min.\nMélanger avec le quinoa et les noisettes concassées."}, "gratin-chou-fleur": {"name": "Gratin de chou-fleur léger", "cat": "Végé", "serves": 4, "time": 45, "tags": ["legumes", "lowcarb"], "light": false, "ing": [{"n": "chou-fleur", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "lait demi-écrémé", "q": 40, "u": "cl", "r": "Crémerie"}, {"n": "maïzena", "q": 2, "u": "c. à s.", "r": "Épicerie"}, {"n": "gruyère râpé", "q": 60, "u": "g", "r": "Crémerie"}, {"n": "muscade", "q": 1, "u": "pincée", "r": "Épicerie"}, {"n": "jambon", "q": 4, "u": "tranche", "r": "Boucherie & poisson"}], "steps": "Cuire le chou-fleur en bouquets 10 min à la vapeur.\nÉpaissir le lait chaud avec la maïzena, ajouter muscade, sel et poivre.\nMettre le chou-fleur dans un plat, napper de sauce, parsemer de gruyère.\nGratiner 20 min à 200 °C, servir avec le jambon."}, "aubergines-farcies": {"name": "Aubergines farcies à la viande", "cat": "Plat", "serves": 4, "time": 55, "tags": ["legumes", "lowcarb"], "light": true, "ing": [{"n": "aubergines", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "bœuf haché 5 %", "q": 400, "u": "g", "r": "Boucherie & poisson"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates concassées", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "gousses d'ail", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "persil", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "parmesan", "q": 40, "u": "g", "r": "Crémerie"}], "steps": "Couper les aubergines en deux, quadriller la chair, cuire 20 min à 200 °C.\nFaire revenir oignon, ail et viande, ajouter les tomates, 10 min.\nPrélever la chair des aubergines, la mélanger à la farce avec le persil.\nGarnir, parsemer de parmesan, cuire 15 min à 200 °C."}, "poulet-haricots-riz-complet": {"name": "Poulet, haricots verts et riz complet", "cat": "Plat", "serves": 4, "time": 30, "tags": ["reequilibrage"], "light": true, "ing": [{"n": "blancs de poulet", "q": 500, "u": "g", "r": "Boucherie & poisson"}, {"n": "haricots verts", "q": 600, "u": "g", "r": "Surgelés"}, {"n": "riz complet", "q": 250, "u": "g", "r": "Épicerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "huile d'olive", "q": 1, "u": "c. à s.", "r": "Épicerie"}, {"n": "herbes de Provence", "q": 1, "u": "c. à c.", "r": "Épicerie"}], "steps": "Cuire le riz complet (environ 25 min).\nCuire les haricots verts 10 min à la vapeur.\nPoêler le poulet en tranches avec l'huile et les herbes.\nServir avec un filet de citron."}, "saumon-quinoa-epinards": {"name": "Saumon, quinoa et épinards", "cat": "Rapide", "serves": 4, "time": 25, "tags": ["reequilibrage"], "light": true, "ing": [{"n": "pavés de saumon", "q": 4, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "quinoa", "q": 250, "u": "g", "r": "Épicerie"}, {"n": "épinards", "q": 400, "u": "g", "r": "Fruits & légumes"}, {"n": "gousses d'ail", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "graines de sésame", "q": 1, "u": "c. à s.", "r": "Épicerie"}], "steps": "Cuire le quinoa 12 min.\nFaire tomber les épinards avec l'ail dans une poêle.\nCuire le saumon 4 min par face.\nServir avec citron et sésame."}, "colin-puree-patate-douce": {"name": "Colin et purée de patate douce", "cat": "Plat", "serves": 4, "time": 35, "tags": ["reequilibrage"], "light": true, "ing": [{"n": "filets de colin", "q": 4, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "patates douces", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "carottes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "lait demi-écrémé", "q": 10, "u": "cl", "r": "Crémerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "ciboulette", "q": 1, "u": "botte", "r": "Fruits & légumes"}], "steps": "Cuire patates douces et carottes en morceaux 20 min.\nLes écraser avec le lait chaud.\nCuire le colin 10 min à la vapeur ou en papillote.\nServir avec citron et ciboulette."}, "salade-lentilles-oeuf": {"name": "Salade de lentilles, œuf et crudités", "cat": "Rapide", "serves": 4, "time": 25, "tags": ["reequilibrage", "legumes"], "light": true, "ing": [{"n": "lentilles vertes (cuites)", "q": 2, "u": "boîte", "r": "Épicerie"}, {"n": "œufs", "q": 4, "u": "pièce", "r": "Crémerie"}, {"n": "carottes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "échalotes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "persil", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "moutarde", "q": 1, "u": "c. à c.", "r": "Épicerie"}, {"n": "vinaigre", "q": 2, "u": "c. à s.", "r": "Épicerie"}], "steps": "Cuire les œufs 9 min, les écaler.\nRâper les carottes, couper les tomates, émincer l'échalote.\nPréparer une vinaigrette moutarde, vinaigre, un peu d'huile.\nMélanger lentilles et légumes, ajouter les œufs et le persil."}, "bowl-poulet-boulgour": {"name": "Bowl poulet, boulgour et crudités", "cat": "Rapide", "serves": 4, "time": 25, "tags": ["reequilibrage"], "light": true, "ing": [{"n": "blancs de poulet", "q": 400, "u": "g", "r": "Boucherie & poisson"}, {"n": "boulgour", "q": 200, "u": "g", "r": "Épicerie"}, {"n": "concombre", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates cerises", "q": 250, "u": "g", "r": "Fruits & légumes"}, {"n": "carottes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "yaourt grec", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "menthe", "q": 1, "u": "botte", "r": "Fruits & légumes"}], "steps": "Cuire le boulgour 10 min.\nPoêler le poulet en lanières.\nCouper concombre et tomates, râper les carottes.\nComposer les bols, servir avec une sauce yaourt et menthe."}, "dinde-champignons-pates-completes": {"name": "Dinde aux champignons et pâtes complètes", "cat": "Plat", "serves": 4, "time": 30, "tags": ["reequilibrage"], "light": true, "ing": [{"n": "escalopes de dinde", "q": 4, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "champignons", "q": 300, "u": "g", "r": "Fruits & légumes"}, {"n": "pâtes complètes", "q": 250, "u": "g", "r": "Épicerie"}, {"n": "crème légère", "q": 15, "u": "cl", "r": "Crémerie"}, {"n": "échalotes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "haricots verts", "q": 400, "u": "g", "r": "Surgelés"}], "steps": "Cuire les pâtes et les haricots verts.\nDorer la dinde en lanières, réserver.\nFaire revenir échalote et champignons, ajouter la crème.\nRemettre la dinde, servir avec pâtes et haricots."}, "curry-legumes-lentilles": {"name": "Curry de légumes et lentilles", "cat": "Végé", "serves": 4, "time": 35, "tags": ["reequilibrage", "legumes"], "light": true, "ing": [{"n": "lentilles corail", "q": 200, "u": "g", "r": "Épicerie"}, {"n": "chou-fleur", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "carottes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "épinards", "q": 150, "u": "g", "r": "Fruits & légumes"}, {"n": "lait de coco léger", "q": 20, "u": "cl", "r": "Épicerie"}, {"n": "tomates concassées", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "curry en poudre", "q": 2, "u": "c. à c.", "r": "Épicerie"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Faire revenir l'oignon avec le curry.\nAjouter chou-fleur en bouquets, carottes, lentilles, tomates et 40 cl d'eau.\nCuire 20 min, ajouter le lait de coco et les épinards.\nServir tel quel ou avec un peu de riz basmati."}, "spaghettis-courgettes-bolognaise": {"name": "Spaghettis de courgettes bolognaise", "cat": "Plat", "serves": 4, "time": 30, "tags": ["lowcarb", "legumes"], "light": true, "ing": [{"n": "courgettes", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "bœuf haché 5 %", "q": 400, "u": "g", "r": "Boucherie & poisson"}, {"n": "coulis de tomate", "q": 50, "u": "cl", "r": "Épicerie"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "carottes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "gousses d'ail", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "parmesan", "q": 40, "u": "g", "r": "Crémerie"}], "steps": "Préparer la bolognaise : oignon, carotte, ail, viande, puis coulis, 20 min.\nTailler les courgettes en spaghettis (spiraliseur ou économe).\nLes poêler 3 min seulement.\nServir avec la sauce et le parmesan."}, "riz-chou-fleur-crevettes": {"name": "Riz de chou-fleur sauté aux crevettes", "cat": "Rapide", "serves": 4, "time": 25, "tags": ["lowcarb", "legumes"], "light": true, "ing": [{"n": "chou-fleur", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "crevettes décortiquées", "q": 400, "u": "g", "r": "Surgelés"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "petits pois", "q": 150, "u": "g", "r": "Surgelés"}, {"n": "oignons nouveaux", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "sauce soja", "q": 3, "u": "c. à s.", "r": "Épicerie"}, {"n": "gingembre", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Mixer le chou-fleur en grains de la taille du riz.\nSauter crevettes et gingembre au wok, réserver.\nSauter le chou-fleur et les petits pois 6 min, pousser sur le côté et brouiller les œufs.\nRemettre les crevettes, ajouter soja et oignons nouveaux."}, "omelette-epinards-feta": {"name": "Omelette épinards et feta", "cat": "Rapide", "serves": 4, "time": 15, "tags": ["lowcarb"], "light": true, "ing": [{"n": "œufs", "q": 8, "u": "pièce", "r": "Crémerie"}, {"n": "épinards", "q": 200, "u": "g", "r": "Fruits & légumes"}, {"n": "feta", "q": 100, "u": "g", "r": "Crémerie"}, {"n": "tomates cerises", "q": 200, "u": "g", "r": "Fruits & légumes"}, {"n": "salade verte", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Faire tomber les épinards dans une poêle.\nVerser les œufs battus, parsemer de feta émiettée.\nCuire à feu doux, couvert.\nServir avec les tomates cerises et la salade."}, "saumon-haricots-citron": {"name": "Saumon, haricots verts et sauce citron", "cat": "Rapide", "serves": 4, "time": 20, "tags": ["lowcarb", "reequilibrage"], "light": true, "ing": [{"n": "pavés de saumon", "q": 4, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "haricots verts", "q": 600, "u": "g", "r": "Surgelés"}, {"n": "yaourt grec", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "aneth", "q": 1, "u": "botte", "r": "Fruits & légumes"}], "steps": "Cuire les haricots verts 10 min à la vapeur.\nCuire le saumon au four 12 min à 200 °C.\nMélanger yaourt, jus et zeste de citron, aneth.\nServir le saumon et les haricots avec la sauce."}, "poulet-legumes-soleil": {"name": "Poulet aux légumes du soleil", "cat": "Plat", "serves": 4, "time": 50, "tags": ["lowcarb", "legumes"], "light": true, "ing": [{"n": "cuisses de poulet", "q": 4, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "courgettes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "poivrons", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons rouges", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates cerises", "q": 250, "u": "g", "r": "Fruits & légumes"}, {"n": "olives noires", "q": 50, "u": "g", "r": "Épicerie"}, {"n": "herbes de Provence", "q": 1, "u": "c. à s.", "r": "Épicerie"}, {"n": "huile d'olive", "q": 2, "u": "c. à s.", "r": "Épicerie"}], "steps": "Couper les légumes en gros morceaux, les étaler dans un plat avec l'huile et les herbes.\nPoser les cuisses de poulet dessus.\nRôtir 45 min à 200 °C.\nAjouter les olives 5 min avant la fin."}, "salade-nicoise": {"name": "Salade niçoise sans féculents", "cat": "Rapide", "serves": 4, "time": 20, "tags": ["lowcarb"], "light": true, "ing": [{"n": "thon au naturel", "q": 2, "u": "boîte", "r": "Épicerie"}, {"n": "œufs", "q": 4, "u": "pièce", "r": "Crémerie"}, {"n": "haricots verts", "q": 300, "u": "g", "r": "Surgelés"}, {"n": "tomates", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "poivrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "olives noires", "q": 60, "u": "g", "r": "Épicerie"}, {"n": "salade verte", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "anchois", "q": 1, "u": "boîte", "r": "Épicerie"}], "steps": "Cuire œufs (9 min) et haricots verts (10 min), refroidir.\nCouper tomates et poivron.\nDisposer salade, légumes, thon, œufs et olives.\nAjouter les anchois et une vinaigrette légère."}, "quiche-sans-pate-poireaux-saumon": {"name": "Quiche sans pâte poireaux et saumon", "cat": "Plat", "serves": 4, "time": 45, "tags": ["lowcarb"], "light": true, "ing": [{"n": "poireaux", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "saumon fumé", "q": 150, "u": "g", "r": "Boucherie & poisson"}, {"n": "œufs", "q": 4, "u": "pièce", "r": "Crémerie"}, {"n": "lait demi-écrémé", "q": 25, "u": "cl", "r": "Crémerie"}, {"n": "fromage frais", "q": 100, "u": "g", "r": "Crémerie"}, {"n": "salade verte", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Émincer les poireaux et les faire fondre 15 min.\nBattre œufs, lait et fromage frais.\nMettre poireaux et saumon en morceaux dans un plat, verser l'appareil.\nCuire 30 min à 180 °C, servir avec la salade."}, "brochettes-dinde-taboule-chou-fleur": {"name": "Brochettes de dinde et taboulé de chou-fleur", "cat": "Plat", "serves": 4, "time": 35, "tags": ["lowcarb", "reequilibrage"], "light": true, "ing": [{"n": "escalopes de dinde", "q": 500, "u": "g", "r": "Boucherie & poisson"}, {"n": "chou-fleur", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "concombre", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "tomates", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "menthe", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "persil", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "citrons", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "paprika", "q": 1, "u": "c. à c.", "r": "Épicerie"}], "steps": "Couper la dinde en cubes, mariner avec paprika et jus d'un citron, embrocher.\nMixer le chou-fleur cru en semoule.\nMélanger avec concombre, tomates, herbes et jus du second citron.\nGriller les brochettes 10 min, servir avec le taboulé."}},"desserts1":{"carrot-cake": {"name": "Carrot cake", "cat": "Dessert", "serves": 6, "time": 60, "tags": ["legumes", "dessert-legumes"], "ing": [{"n": "carottes", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "farine", "q": 200, "u": "g", "r": "Épicerie"}, {"n": "sucre roux", "q": 120, "u": "g", "r": "Épicerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "huile", "q": 10, "u": "cl", "r": "Épicerie"}, {"n": "noix", "q": 60, "u": "g", "r": "Épicerie"}, {"n": "cannelle", "q": 2, "u": "c. à c.", "r": "Épicerie"}, {"n": "levure chimique", "q": 1, "u": "sachet", "r": "Épicerie"}, {"n": "fromage frais", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "sucre glace", "q": 40, "u": "g", "r": "Épicerie"}], "steps": "Râper finement les carottes.\nFouetter œufs, sucre et huile, ajouter farine, levure et cannelle.\nIncorporer carottes et noix concassées, verser dans un moule.\nCuire 40 min à 180 °C. Laisser refroidir, napper de fromage frais mélangé au sucre glace."}, "fondant-chocolat-courgette": {"name": "Fondant chocolat-courgette", "cat": "Dessert", "serves": 6, "time": 45, "tags": ["legumes", "dessert-legumes", "reequilibrage"], "ing": [{"n": "courgettes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "chocolat noir", "q": 150, "u": "g", "r": "Épicerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "sucre", "q": 60, "u": "g", "r": "Épicerie"}, {"n": "poudre d'amande", "q": 50, "u": "g", "r": "Épicerie"}, {"n": "farine", "q": 30, "u": "g", "r": "Épicerie"}], "steps": "Râper la courgette sans la peler, bien l'essorer.\nFaire fondre le chocolat.\nFouetter œufs et sucre, ajouter chocolat, poudre d'amande, farine et courgette.\nCuire 25 min à 180 °C : le cœur reste fondant."}, "tarte-potiron": {"name": "Tarte au potiron à la cannelle", "cat": "Dessert", "serves": 6, "time": 65, "tags": ["legumes", "dessert-legumes"], "ing": [{"n": "potiron", "q": 600, "u": "g", "r": "Fruits & légumes"}, {"n": "pâte sablée", "q": 1, "u": "pièce", "r": "Crémerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "sucre roux", "q": 80, "u": "g", "r": "Épicerie"}, {"n": "lait", "q": 15, "u": "cl", "r": "Crémerie"}, {"n": "cannelle", "q": 1, "u": "c. à c.", "r": "Épicerie"}, {"n": "gingembre en poudre", "q": 1, "u": "pincée", "r": "Épicerie"}], "steps": "Cuire le potiron en dés 15 min à la vapeur, l'écraser en purée.\nMélanger avec œufs, sucre, lait et épices.\nVerser sur la pâte étalée dans le moule.\nCuire 40 min à 180 °C. Servir tiède ou froid."}, "brownie-haricots-rouges": {"name": "Brownie aux haricots rouges", "cat": "Dessert", "serves": 6, "time": 40, "tags": ["legumes", "dessert-legumes", "reequilibrage"], "ing": [{"n": "haricots rouges", "q": 1, "u": "boîte", "r": "Épicerie"}, {"n": "chocolat noir", "q": 120, "u": "g", "r": "Épicerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "sucre", "q": 70, "u": "g", "r": "Épicerie"}, {"n": "cacao en poudre", "q": 2, "u": "c. à s.", "r": "Épicerie"}, {"n": "noix de pécan", "q": 50, "u": "g", "r": "Épicerie"}], "steps": "Rincer et égoutter les haricots, les mixer en purée très lisse.\nFaire fondre le chocolat, l'ajouter avec œufs, sucre et cacao, mixer encore.\nVerser dans un moule, parsemer de noix de pécan.\nCuire 25 min à 180 °C, laisser refroidir avant de couper."}, "muffins-courgette-citron": {"name": "Muffins courgette et citron", "cat": "Dessert", "serves": 12, "time": 35, "tags": ["legumes", "dessert-legumes"], "ing": [{"n": "courgettes", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "farine", "q": 200, "u": "g", "r": "Épicerie"}, {"n": "sucre", "q": 100, "u": "g", "r": "Épicerie"}, {"n": "œufs", "q": 2, "u": "pièce", "r": "Crémerie"}, {"n": "yaourts nature", "q": 1, "u": "pièce", "r": "Crémerie"}, {"n": "huile", "q": 6, "u": "cl", "r": "Épicerie"}, {"n": "levure chimique", "q": 1, "u": "sachet", "r": "Épicerie"}], "steps": "Râper la courgette et l'essorer, râper le zeste du citron.\nMélanger œufs, sucre, yaourt, huile et jus de citron.\nAjouter farine, levure, zeste et courgette.\nRemplir 12 moules à muffins, cuire 20 min à 180 °C."}, "gateau-betterave-chocolat": {"name": "Gâteau betterave et chocolat", "cat": "Dessert", "serves": 6, "time": 55, "tags": ["legumes", "dessert-legumes"], "ing": [{"n": "betteraves cuites", "q": 250, "u": "g", "r": "Fruits & légumes"}, {"n": "chocolat noir", "q": 150, "u": "g", "r": "Épicerie"}, {"n": "beurre", "q": 80, "u": "g", "r": "Crémerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "sucre", "q": 100, "u": "g", "r": "Épicerie"}, {"n": "farine", "q": 80, "u": "g", "r": "Épicerie"}, {"n": "levure chimique", "q": 1, "u": "c. à c.", "r": "Épicerie"}], "steps": "Mixer les betteraves en purée.\nFaire fondre chocolat et beurre.\nFouetter œufs et sucre, ajouter le chocolat, la betterave, la farine et la levure.\nCuire 35 min à 180 °C."}, "flan-butternut": {"name": "Flan de butternut à la vanille", "cat": "Dessert", "serves": 6, "time": 50, "tags": ["legumes", "dessert-legumes", "lowcarb"], "ing": [{"n": "butternut", "q": 500, "u": "g", "r": "Fruits & légumes"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "lait", "q": 30, "u": "cl", "r": "Crémerie"}, {"n": "sucre roux", "q": 50, "u": "g", "r": "Épicerie"}, {"n": "sucre vanillé", "q": 1, "u": "sachet", "r": "Épicerie"}, {"n": "cannelle", "q": 1, "u": "pincée", "r": "Épicerie"}], "steps": "Cuire la butternut en dés 15 min à la vapeur.\nMixer avec le lait, les œufs, les sucres et la cannelle.\nVerser dans des ramequins.\nCuire 30 min à 160 °C au bain-marie, servir frais."}, "cake-patate-douce": {"name": "Cake moelleux à la patate douce", "cat": "Dessert", "serves": 6, "time": 55, "tags": ["legumes", "dessert-legumes"], "ing": [{"n": "patates douces", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "farine", "q": 180, "u": "g", "r": "Épicerie"}, {"n": "sucre roux", "q": 90, "u": "g", "r": "Épicerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "beurre", "q": 60, "u": "g", "r": "Crémerie"}, {"n": "levure chimique", "q": 1, "u": "sachet", "r": "Épicerie"}, {"n": "cannelle", "q": 1, "u": "c. à c.", "r": "Épicerie"}, {"n": "noix de coco râpée", "q": 30, "u": "g", "r": "Épicerie"}], "steps": "Cuire la patate douce en dés 15 min, l'écraser.\nMélanger avec œufs, sucre et beurre fondu.\nAjouter farine, levure, cannelle et noix de coco.\nCuire 40 min à 180 °C dans un moule à cake."}},"fetes1":{"fete-saint-jacques": {"name": "Noix de Saint-Jacques poêlées, fondue de poireaux", "cat": "Entrée", "serves": 6, "time": 30, "tags": ["fete", "lowcarb"], "ing": [{"n": "noix de Saint-Jacques", "q": 18, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "poireaux", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "crème fraîche", "q": 15, "u": "cl", "r": "Crémerie"}, {"n": "beurre", "q": 40, "u": "g", "r": "Crémerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Émincer les poireaux et les faire fondre 15 min au beurre, ajouter la crème.\nSécher les noix de Saint-Jacques.\nLes saisir 1 min 30 par face dans une poêle très chaude avec un peu de beurre.\nServir sur la fondue de poireaux, un filet de citron."}, "fete-veloute-chataignes": {"name": "Velouté de châtaignes", "cat": "Entrée", "serves": 6, "time": 40, "tags": ["fete"], "ing": [{"n": "châtaignes cuites", "q": 400, "u": "g", "r": "Épicerie"}, {"n": "oignons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "cubes de bouillon", "q": 1, "u": "pièce", "r": "Épicerie"}, {"n": "crème fraîche", "q": 15, "u": "cl", "r": "Crémerie"}, {"n": "lardons", "q": 100, "u": "g", "r": "Boucherie & poisson"}], "steps": "Faire revenir l'oignon.\nAjouter les châtaignes et 1 l de bouillon, cuire 20 min.\nMixer avec la crème.\nServir avec des lardons grillés."}, "fete-verrines-avocat-crevettes": {"name": "Verrines avocat, crevettes et pamplemousse", "cat": "Entrée", "serves": 6, "time": 20, "tags": ["fete", "lowcarb"], "ing": [{"n": "avocats", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "crevettes décortiquées", "q": 250, "u": "g", "r": "Surgelés"}, {"n": "pamplemousse", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "citrons verts", "q": 1, "u": "pièce", "r": "Fruits & légumes"}, {"n": "fromage frais", "q": 100, "u": "g", "r": "Crémerie"}, {"n": "ciboulette", "q": 1, "u": "botte", "r": "Fruits & légumes"}], "steps": "Écraser les avocats avec le jus de citron vert.\nCouper le pamplemousse en suprêmes.\nFouetter le fromage frais avec la ciboulette.\nMonter les verrines : avocat, fromage, crevettes, pamplemousse. Servir frais."}, "fete-gravlax": {"name": "Saumon gravlax à l'aneth", "cat": "Entrée", "serves": 6, "time": 20, "tags": ["fete"], "ing": [{"n": "filet de saumon", "q": 600, "u": "g", "r": "Boucherie & poisson"}, {"n": "gros sel", "q": 100, "u": "g", "r": "Épicerie"}, {"n": "sucre", "q": 80, "u": "g", "r": "Épicerie"}, {"n": "aneth", "q": 2, "u": "botte", "r": "Fruits & légumes"}, {"n": "baies roses", "q": 1, "u": "c. à s.", "r": "Épicerie"}, {"n": "blinis", "q": 12, "u": "pièce", "r": "Boulangerie"}], "steps": "Mélanger sel, sucre, aneth haché et baies roses.\nEn recouvrir le saumon, filmer, laisser 24 h au frais en le retournant à mi-temps.\nRincer, sécher, trancher finement.\nServir avec des blinis et un peu de crème à l'aneth."}, "fete-foie-gras-mi-cuit": {"name": "Foie gras mi-cuit au torchon simplifié", "cat": "Entrée", "serves": 6, "time": 40, "tags": ["fete"], "ing": [{"n": "lobe de foie gras cru", "q": 500, "u": "g", "r": "Boucherie & poisson"}, {"n": "sel", "q": 8, "u": "g", "r": "Épicerie"}, {"n": "poivre", "q": 1, "u": "pincée", "r": "Épicerie"}, {"n": "porto", "q": 3, "u": "cl", "r": "Épicerie"}, {"n": "pain de campagne", "q": 1, "u": "pièce", "r": "Boulangerie"}], "steps": "Dénerver le foie gras à température ambiante.\nAssaisonner sel, poivre, arroser de porto, laisser 2 h au frais.\nRouler serré dans du film, pocher 20 min à 70 °C dans l'eau.\nRefroidir 24 h au frais. Servir tranché sur du pain grillé."}, "fete-chapon-marrons": {"name": "Chapon rôti aux marrons", "cat": "Plat", "serves": 8, "time": 180, "tags": ["fete"], "ing": [{"n": "chapon", "q": 1, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "marrons cuits", "q": 400, "u": "g", "r": "Épicerie"}, {"n": "échalotes", "q": 4, "u": "pièce", "r": "Fruits & légumes"}, {"n": "beurre", "q": 60, "u": "g", "r": "Crémerie"}, {"n": "cubes de bouillon", "q": 1, "u": "pièce", "r": "Épicerie"}, {"n": "pommes de terre", "q": 1, "u": "kg", "r": "Fruits & légumes"}], "steps": "Badigeonner le chapon de beurre, saler, poivrer.\nRôtir 2 h 30 à 180 °C en arrosant souvent, avec un verre de bouillon.\n30 min avant la fin, ajouter marrons, échalotes et pommes de terre autour.\nLaisser reposer 10 min avant de découper."}, "fete-boeuf-wellington": {"name": "Filet de bœuf en croûte (Wellington)", "cat": "Plat", "serves": 6, "time": 90, "tags": ["fete"], "ing": [{"n": "filet de bœuf", "q": 1, "u": "kg", "r": "Boucherie & poisson"}, {"n": "pâte feuilletée", "q": 2, "u": "pièce", "r": "Crémerie"}, {"n": "champignons", "q": 500, "u": "g", "r": "Fruits & légumes"}, {"n": "jambon cru", "q": 6, "u": "tranche", "r": "Boucherie & poisson"}, {"n": "échalotes", "q": 2, "u": "pièce", "r": "Fruits & légumes"}, {"n": "œufs", "q": 1, "u": "pièce", "r": "Crémerie"}, {"n": "moutarde", "q": 2, "u": "c. à s.", "r": "Épicerie"}], "steps": "Saisir le filet de tous côtés, le badigeonner de moutarde.\nHacher champignons et échalotes, cuire jusqu'à évaporation complète.\nEnvelopper le filet de jambon cru et de champignons, puis de pâte feuilletée.\nDorer à l'œuf, cuire 35 min à 200 °C. Reposer 10 min avant de trancher."}, "fete-magret-figues": {"name": "Magrets de canard aux figues", "cat": "Plat", "serves": 6, "time": 35, "tags": ["fete", "lowcarb"], "ing": [{"n": "magrets de canard", "q": 3, "u": "pièce", "r": "Boucherie & poisson"}, {"n": "figues", "q": 9, "u": "pièce", "r": "Fruits & légumes"}, {"n": "miel", "q": 2, "u": "c. à s.", "r": "Épicerie"}, {"n": "porto", "q": 10, "u": "cl", "r": "Épicerie"}, {"n": "haricots verts", "q": 600, "u": "g", "r": "Surgelés"}], "steps": "Quadriller la peau des magrets, les cuire 8 min côté peau puis 4 min côté chair.\nLes laisser reposer sous aluminium.\nDans la poêle, faire caraméliser les figues coupées avec le miel, déglacer au porto.\nTrancher les magrets, servir avec les figues et les haricots verts."}, "fete-gigot-7-heures": {"name": "Gigot d'agneau de 7 heures", "cat": "Plat", "serves": 8, "time": 450, "tags": ["fete"], "ing": [{"n": "gigot d'agneau", "q": 2.2, "u": "kg", "r": "Boucherie & poisson"}, {"n": "gousses d'ail", "q": 10, "u": "pièce", "r": "Fruits & légumes"}, {"n": "carottes", "q": 6, "u": "pièce", "r": "Fruits & légumes"}, {"n": "oignons", "q": 3, "u": "pièce", "r": "Fruits & légumes"}, {"n": "vin blanc", "q": 50, "u": "cl", "r": "Épicerie"}, {"n": "thym", "q": 1, "u": "botte", "r": "Fruits & légumes"}, {"n": "cubes de bouillon", "q": 1, "u": "pièce", "r": "Épicerie"}], "steps": "Dorer le gigot dans une cocotte en fonte.\nAjouter légumes, ail en chemise, thym, vin et bouillon.\nFermer et cuire 7 h à 120 °C.\nLa viande se découpe à la cuillère. Servir avec son jus et les légumes."}, "fete-saumon-croute": {"name": "Saumon en croûte aux épinards", "cat": "Plat", "serves": 6, "time": 60, "tags": ["fete"], "ing": [{"n": "filet de saumon", "q": 1, "u": "kg", "r": "Boucherie & poisson"}, {"n": "pâte feuilletée", "q": 2, "u": "pièce", "r": "Crémerie"}, {"n": "épinards", "q": 400, "u": "g", "r": "Fruits & légumes"}, {"n": "fromage frais", "q": 150, "u": "g", "r": "Crémerie"}, {"n": "œufs", "q": 1, "u": "pièce", "r": "Crémerie"}, {"n": "citrons", "q": 1, "u": "pièce", "r": "Fruits & légumes"}], "steps": "Faire tomber les épinards, bien les essorer, les mélanger au fromage frais.\nPoser le saumon sur une pâte, le recouvrir des épinards.\nCouvrir de la seconde pâte, souder les bords, dorer à l'œuf.\nCuire 35 min à 200 °C. Servir avec du citron."}, "fete-buche-chocolat": {"name": "Bûche de Noël au chocolat", "cat": "Dessert", "serves": 8, "time": 60, "tags": ["fete"], "ing": [{"n": "œufs", "q": 4, "u": "pièce", "r": "Crémerie"}, {"n": "sucre", "q": 120, "u": "g", "r": "Épicerie"}, {"n": "farine", "q": 80, "u": "g", "r": "Épicerie"}, {"n": "cacao en poudre", "q": 20, "u": "g", "r": "Épicerie"}, {"n": "chocolat noir", "q": 200, "u": "g", "r": "Épicerie"}, {"n": "crème liquide entière", "q": 40, "u": "cl", "r": "Crémerie"}, {"n": "sucre glace", "q": 20, "u": "g", "r": "Épicerie"}], "steps": "Biscuit : fouetter œufs et sucre, ajouter farine et cacao, étaler sur une plaque, cuire 8 min à 200 °C.\nRouler le biscuit chaud dans un torchon.\nGanache : verser la crème chaude sur le chocolat, laisser refroidir puis fouetter.\nDérouler, garnir de ganache, rouler, couvrir du reste. Strier à la fourchette, saupoudrer de sucre glace."}, "fete-buche-marrons": {"name": "Bûche aux marrons sans cuisson", "cat": "Dessert", "serves": 8, "time": 30, "tags": ["fete"], "ing": [{"n": "crème de marrons", "q": 500, "u": "g", "r": "Épicerie"}, {"n": "beurre", "q": 125, "u": "g", "r": "Crémerie"}, {"n": "chocolat noir", "q": 100, "u": "g", "r": "Épicerie"}, {"n": "biscuits boudoirs", "q": 12, "u": "pièce", "r": "Épicerie"}, {"n": "marrons glacés", "q": 6, "u": "pièce", "r": "Épicerie"}], "steps": "Faire fondre le chocolat, le mélanger avec le beurre mou et la crème de marrons.\nTapisser un moule à cake de film, alterner crème et boudoirs.\nLaisser prendre 6 h au frais.\nDémouler, décorer de marrons glacés."}, "fete-galette-rois": {"name": "Galette des rois à la frangipane", "cat": "Dessert", "serves": 8, "time": 50, "tags": ["fete"], "ing": [{"n": "pâte feuilletée", "q": 2, "u": "pièce", "r": "Crémerie"}, {"n": "poudre d'amande", "q": 125, "u": "g", "r": "Épicerie"}, {"n": "sucre", "q": 100, "u": "g", "r": "Épicerie"}, {"n": "beurre", "q": 100, "u": "g", "r": "Crémerie"}, {"n": "œufs", "q": 3, "u": "pièce", "r": "Crémerie"}, {"n": "rhum", "q": 1, "u": "c. à s.", "r": "Épicerie"}], "steps": "Mélanger beurre mou, sucre, poudre d'amande, 2 œufs et le rhum.\nÉtaler la frangipane sur une pâte, sans oublier la fève.\nCouvrir de la seconde pâte, souder, dorer à l'œuf, dessiner au couteau.\nCuire 30 min à 180 °C."}, "fete-vacherin": {"name": "Vacherin glacé aux fruits rouges", "cat": "Dessert", "serves": 8, "time": 30, "tags": ["fete"], "ing": [{"n": "meringues", "q": 8, "u": "pièce", "r": "Épicerie"}, {"n": "glace vanille", "q": 500, "u": "ml", "r": "Surgelés"}, {"n": "sorbet framboise", "q": 500, "u": "ml", "r": "Surgelés"}, {"n": "fruits rouges", "q": 300, "u": "g", "r": "Surgelés"}, {"n": "crème liquide entière", "q": 25, "u": "cl", "r": "Crémerie"}, {"n": "sucre glace", "q": 30, "u": "g", "r": "Épicerie"}], "steps": "Tapisser un moule de film, alterner meringues émiettées, glace vanille et sorbet.\nRemettre au congélateur 4 h.\nFouetter la crème en chantilly avec le sucre glace.\nDémouler, couvrir de chantilly et de fruits rouges juste avant de servir."}}};
function applyPacks(){
  if(typeof cmDemoRepas==="function"&&cmDemoRepas())return;
  if(mode==="loading"||!menu||!recipes)return;
  const done=menu.packs||[]; let added=0;
  for(const[pid,list]of Object.entries(PACKS)){
    if(done.includes(pid))continue;
    for(const[id,r]of Object.entries(list))if(!recipes[id]&&!Object.values(recipes).some(x=>norm(x.name)===norm(r.name))){recipes[id]=Object.assign(JSON.parse(JSON.stringify(r)),{createdAt:new Date().toISOString()});added++;}
    menu.packs=[...(menu.packs||[]),pid];
  }
  if(menu.packs&&menu.packs.length!==done.length){LS.set("cm_recipes",recipes);LS.set("cm_menu",menu);scheduleSync();
    if(added)setTimeout(()=>toast(added+" nouvelles recettes ajoutées au carnet"),400);}
}
try{
if(typeof ensureDemoRepasData==="function")ensureDemoRepasData();
if(typeof cmDemoRepas==="function"&&cmDemoRepas()){recipes=LS.get("cm_recipes",{});menu=normMenu(LS.get("cm_menu",{}));}
else{const storedR=LS.get("cm_recipes",null);recipes=(storedR&&typeof storedR==="object"&&Object.keys(storedR).length)?storedR:JSON.parse(JSON.stringify(SEED));menu=normMenu(LS.get("cm_menu",{}));
  try{if(cmAllowLocalWeekHydrate()){const b=JSON.parse(localStorage.getItem("cm_menu_backup")||"null");if(b&&b.menu&&b.menu.weeks&&typeof mergeWeeksPreferFuller==="function"){const mw=mergeWeeksPreferFuller(b.menu.weeks,menu.weeks||{});if(J(mw)!==J(menu.weeks||{})){menu=normMenu(Object.assign({},menu,{weeks:mw}));try{cmStoreMenuRaw(menu);}catch(e){}}}}}catch(e){}
  if(typeof cmMenuIdbHydrate==="function")cmMenuIdbHydrate();
  try{if(typeof collapseDuplicateRecipes==="function")collapseDuplicateRecipes();}catch(e){}} // copie : la graine intégrée ne doit jamais bouger
render();
setStatus(sync?"pending":"off");
if(sync&&typeof runSync==="function")runSync();
if(typeof startImportPolling==="function")startImportPolling();
renderNow(); setInterval(renderNow,20000);
setTimeout(resumeIfNeeded,120); // back from a website after the phone closed the app: reopen the same place
}catch(e){console.warn("Démarrage Carnet",e);try{if(typeof render==="function")render();}catch(_){}}
// the link stays in the address: an app added to the home screen from it keeps following the book (on iPhone its storage is separate from Safari)
(()=>{const m=location.search.match(/[?&]carnet=([^&]+)/);if(m){const u=followUrl(decodeURIComponent(m[1]));if(u&&!follows.some(f=>f.url===u))addFollow(u);}
  refreshFollows();pollSubs();pollPropAcks();document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){refreshFollows();pollSubs();pollPropAcks();}});})();
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&sync)runSync();});
setInterval(()=>{if(sync&&document.visibilityState==="visible"&&!syncBusy)runSync();},30000);
/* keep open windows inside the visible area (keyboard on iPhone) */
(()=>{const vv=window.visualViewport;if(!vv)return;const d=document.documentElement;
  let tall=vv.height;const typing=()=>{const a=document.activeElement;return!!a&&(a.tagName==="TEXTAREA"||(a.tagName==="INPUT"&&!/^(checkbox|radio|button|submit|file|range)$/.test(a.type)));};
  const fit=()=>{d.style.setProperty("--vvh",vv.height+"px");d.style.setProperty("--vvt",vv.offsetTop+"px");
    tall=Math.max(tall,vv.height);
    const kb=typing()||Date.now()-blurAt<400||tall-vv.height>150||window.innerHeight-vv.height>150;d.classList.toggle("kb",kb); // keyboard open: tab bar hidden, window uses all the room
    const t=document.querySelector(".tabs");if(t&&!kb)d.style.setProperty("--tabh",t.offsetHeight+"px");};
  vv.addEventListener("resize",fit);vv.addEventListener("scroll",fit);window.addEventListener("orientationchange",()=>{tall=0;setTimeout(fit,400);});
  let blurAt=0;document.addEventListener("focusout",e=>{const t=e.target;if(t&&(t.tagName==="TEXTAREA"||(t.tagName==="INPUT"&&!/^(checkbox|radio|button|submit|file|range)$/.test(t.type))))blurAt=Date.now();}); // only leaving a text field
  document.addEventListener("focusin",fit);document.addEventListener("focusout",()=>setTimeout(fit,450)); // late enough for the tap on "Ajouter" or "Enregistrer" to land before the layout moves
  new MutationObserver(fit).observe(document.body,{subtree:true,attributes:true,attributeFilter:["hidden"]});fit();})();
/* inside a window, a drag only scrolls the window's own content: no bounce of the whole window */
(()=>{let y0=0,x0=0;
  document.addEventListener("touchstart",e=>{const t=e.touches[0];y0=t.clientY;x0=t.clientX;},{passive:true});
  document.addEventListener("touchmove",e=>{
    const sheet=e.target.closest&&e.target.closest(".sheet");if(!sheet||sheet.hidden)return;
    const t=e.touches[0],dy=t.clientY-y0,dx=t.clientX-x0;
    if(Math.abs(dx)<6&&Math.abs(dy)<6)return;
    if(Math.abs(dx)>Math.abs(dy)){let el=e.target;while(el&&el!==sheet){const cs=getComputedStyle(el);if(/(auto|scroll)/.test(cs.overflowX)&&el.scrollWidth>el.clientWidth)return;el=el.parentElement;}e.preventDefault();return;}
    const sc=e.target.closest(".sheet-in");
    if(!sc||sc.scrollHeight<=sc.clientHeight+1){e.preventDefault();return;}
    if((dy>0&&sc.scrollTop<=0)||(dy<0&&sc.scrollTop+sc.clientHeight>=sc.scrollHeight-1))e.preventDefault();
  },{passive:false});})();
/* leaving for a website (Google Images, a recipe site, a drive…): remember where we were, in case the phone restarts the app on return */
document.addEventListener("click",e=>{const a=e.target.closest&&e.target.closest('a[target="_blank"]');if(!a)return;
  const open=id=>!$("#"+id).hidden;
  LS.set("cm_resume",{at:Date.now(),view,y:window.scrollY,week:curWeek,rec:open("recSheet")||open("photoSheet")?recSheetId:null,photo:open("photoSheet")?photoId:null,review:open("reviewSheet"),slot:open("slotSheet")?slotK:null,openId});},true);
function resumeIfNeeded(){const r=LS.get("cm_resume",null);if(!r)return;LS.set("cm_resume",null);if(Date.now()-r.at>45*60e3)return;
  view=r.view||view;if(r.week)curWeek=r.week;if(r.openId)openId=r.openId;render();setTimeout(()=>window.scrollTo(0,r.y||0),50);
  if(r.review){reviewMode="all";reviewLimit=60;renderReview();$("#reviewSheet").hidden=false;}
  if(r.slot&&W()[r.slot]!==undefined){slotK=r.slot;renderSlotSheet();$("#slotSheet").hidden=false;}
  if(r.rec&&recipes[r.rec]){openRecSheet(r.rec);}
  if(r.photo&&recipes[r.photo])setTimeout(()=>openPhotoPick(r.photo),60);}
// the app is still alive when we come back: nothing to restore
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")LS.set("cm_resume",null);});
/* swipe left / right on a page to go to the next / previous tab */
(()=>{const ORDER=["menu","week","rec","shop","wine"];let x0=0,y0=0,t0=0,ok=false;
  document.addEventListener("touchstart",e=>{const t=e.touches[0];ok=e.touches.length===1;x0=t.clientX;y0=t.clientY;t0=Date.now();
    const el=e.target;if([...document.querySelectorAll(".sheet")].some(s=>!s.hidden)||el.closest(".sheet,.tabs,input,textarea,select,.undo-bar")){ok=false;return;}
    for(let n=el;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(/(auto|scroll)/.test(cs.overflowX)&&n.scrollWidth>n.clientWidth+2){ok=false;return;}} // a row that scrolls sideways keeps the gesture
  },{passive:true});
  document.addEventListener("touchend",e=>{if(!ok)return;ok=false;const t=e.changedTouches[0],dx=t.clientX-x0,dy=t.clientY-y0;
    if(Date.now()-t0>700||Math.abs(dx)<70||Math.abs(dx)<Math.abs(dy)*1.8)return;
    const i=ORDER.indexOf(view),j=i+(dx<0?1:-1);if(i<0||j<0||j>=ORDER.length)return;
    view=ORDER[j];LS.set("cm_view",view);render();window.scrollTo(0,0);
    const v=$("#v-"+view);if(v){v.classList.remove("swipe-l","swipe-r");void v.offsetWidth;v.classList.add(dx<0?"swipe-l":"swipe-r");}},{passive:true});})();
/* going back: when a window opened from another one is closed, the first one comes back */
(()=>{const openSet=()=>new Set([...document.querySelectorAll(".sheet")].filter(s=>!s.hidden).map(s=>s.id));
  let t=null;
  const check=()=>{t=null;const now=openSet(),opened=[...now].filter(x=>!sheetPrev.has(x)),closed=[...sheetPrev].filter(x=>!now.has(x));
    if(opened.length&&closed.length)closed.forEach(c=>sheetBack.push({id:c,by:opened[0]}));
    else if(closed.length&&!now.size){const top=sheetBack[sheetBack.length-1];
      if(top&&closed.includes(top.by)){sheetBack.pop();const el=document.getElementById(top.id);
        if(el){if(top.id==="slotSheet"&&slotK)renderSlotSheet();if(top.id==="recSheet")renderRecSheet();el.hidden=false;sheetPrev=openSet();return;}}
      else sheetBack=[];}
    sheetPrev=now;};
  const mo=new MutationObserver(()=>{if(!t)t=setTimeout(check,0);});
  document.querySelectorAll(".sheet").forEach(s=>mo.observe(s,{attributes:true,attributeFilter:["hidden"]}));sheetPrev=openSet();})();
/* freeze the page behind any open sheet (iPhone keeps scrolling the background otherwise) */
(()=>{let y=0,frozen=false;
  const sync=()=>{const open=[...document.querySelectorAll(".sheet")].some(s=>!s.hidden);
    if(open&&!frozen){y=window.scrollY;document.body.style.top=(-y)+"px";document.body.classList.add("frozen");frozen=true;}
    else if(!open&&frozen){document.body.classList.remove("frozen");document.body.style.top="";window.scrollTo(0,y);frozen=false;}};
  const mo=new MutationObserver(sync);
  document.querySelectorAll(".sheet").forEach(s=>mo.observe(s,{attributes:true,attributeFilter:["hidden"]}));
  sync();})();
/* updates: check on every opening and reload as soon as a new version is published */
if("serviceWorker" in navigator && !new URLSearchParams(location.search).get("arriere-plan")){
  const hadSW=!!navigator.serviceWorker.controller; let reloading=false;
  navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(reg=>{
    const check=()=>{try{reg.update();}catch(e){}};
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")check();});
    setInterval(check,30*60*1000);
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener("controllerchange",()=>{
    if(!hadSW||reloading)return;
    const busy=[...document.querySelectorAll(".sheet")].some(s=>!s.hidden);
    if(busy){toast("Nouvelle version de l'app : elle s'appliquera à la prochaine ouverture");return;}
    reloading=true;location.reload();
  });
}

/* ---------- ✏️ Noter un repas et 🥡 Restes (sans recette) : mêmes données que Maisonnée ---------- */
let slotFree=null;
const FREE_NOTES=["Pizza","Restaurant","Sandwichs","Chez des amis","Croque-monsieur","Plateau-repas","Pâtes vite faites","Omelette","Raclette","Fast-food"];
function freeRecent(k){
  const[dn,m]=k.split("|"),day=addDays(weekStartDate(),DAYS.indexOf(dn)),out=[],seen=new Set();
  for(let i=0;i<=3;i++){const d=addDays(day,-i),w=ymd(mondayOf(d)),dname=DAYS[(d.getDay()+6)%7];
    for(const mm of["soir","midi"]){if(i===0&&(m==="midi"||mm==="soir"))continue;const s=((menu.weeks||{})[w]||{})[slotKey(dname,mm)],r=s&&recipes[s.id];
      if(r&&!seen.has(r.name)){seen.add(r.name);out.push({name:r.name,when:i===0?"ce midi":i===1?"hier "+mm:dname.toLowerCase()+" "+mm});}}}
  return out;}
function renderSlotFree(){
  const k=slotK,note=slotFree==="note",bt=(t,lab)=>`<button type="button" class="btn" data-act="freePut" data-t="${esc(t)}">${esc(lab||t)}</button>`;
  let h=`<p class="muted" style="font-size:14px;margin:0 0 10px">${note?(isPast(k)?"Qu'avez-vous mangé ? ":"Notez simplement le repas. ")+"Aucune recette n'est créée, rien ne part aux courses.":"Un repas fait avec ce qui reste : rien ne part aux courses."}</p>`;
  if(note)h+=`<div class="chips" style="flex-wrap:wrap;overflow:visible">${FREE_NOTES.map(t=>`<button type="button" class="chip" data-act="freePut" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;
  else{const rec=freeRecent(k);h+=rec.length?`<div class="slot-acts2" style="flex-direction:column;align-items:stretch">${rec.map(x=>bt(x.name,x.name+" · "+x.when)).join("")}</div>`:`<p class="muted" style="font-size:14px">Pas de plat noté ces 3 derniers jours.</p>`;}
  h+=`<div class="row" style="margin-top:12px;flex-wrap:nowrap"><input class="search" id="freeQ" maxlength="80" placeholder="${note?"ex. crêpes avec les enfants":"ex. lasagnes de dimanche"}" style="flex:1;margin:0;min-width:0"><button type="button" class="btn primary" data-act="freePut">OK</button></div>`;
  h+=`<div class="slot-acts2" style="margin-top:12px">${note?`<button type="button" class="btn" data-act="freeLeft">🥡 C'était des restes</button>`:bt("du frigo","🥡 Restes du frigo")}<button type="button" class="btn ghost" data-act="freeBack">← Retour</button></div>`;
  $("#slotTitle").textContent=(note?"✏️ ":"🥡 Restes · ")+slotLabel(k);
  $("#slotBody").innerHTML=h;
}
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-act=freeNote],[data-act=freeLeft],[data-act=freePut],[data-act=freeBack]");if(!b)return;
  const a=b.dataset.act;
  if(a==="freeNote"||a==="freeLeft"){if(!$("#pickSheet").hidden){slotK=pickKey;$("#pickSheet").hidden=true;}if(!slotK)return;slotFree=a==="freeNote"?"note":"left";renderSlotSheet();$("#slotSheet").hidden=false;$("#slotSheet .sheet-in").scrollTop=0;return;}
  if(a==="freeBack"){slotFree=null;if(W()[slotK]||isPast(slotK))renderSlotSheet();else{$("#slotSheet").hidden=true;openPick(slotK,"main",true);}return;}
  const k=slotK;if(!k)return;
  const t=String(b.dataset.t!=null?b.dataset.t:(($("#freeQ")||{}).value||"").trim()||(slotFree==="left"?"du frigo":"")).slice(0,80);
  if(!t){toast("Écrivez ce que vous avez mangé, ou touchez un choix");return;}
  const f=slotFree==="note"?"note":"left",o=W()[k]||{};
  W()[k]=Object.assign({},o,{[f]:t,keep:true,n:o.n||menu.people});["id","lock","noIng",f==="note"?"left":"note"].forEach(x=>delete W()[k][x]);
  slotFree=null;if(typeof clearSheetBack==="function")clearSheetBack();$("#slotSheet").hidden=true;slotK=null;render();saveMenu();toast(f==="note"?"✏️ "+t+" : noté":"🥡 Restes ("+t+") : rien à acheter");
});

(function(){
  const offered = new Set();
  function eligible(){
    const result=[];
    for(const day of selectedShopDates()) for(const [meal] of MEALS){
      const slot=day.wk[slotKey(day.dn,meal)];
      if(!slot||!recipes[slot.id]||slot.mealState==="Courses faites"||slot.shopBought||slot.mealState==="Terminé")continue;
      const lines=typeof cmMealLines==="function"?cmMealLines(slot):[];
      const locked=!!(slot.lock||slot.mealState==="En courses");
      const complete=!lines.length||(typeof cmLineInCart==="function"&&lines.every(line=>cmLineInCart(line)));
      const id=ymd(mondayOf(day.d))+"|"+slotKey(day.dn,meal);
      result.push({id,week:ymd(mondayOf(day.d)),slot:slotKey(day.dn,meal),name:recipes[slot.id].name,
        complete:complete||locked});
    }
    return result;
  }
  // Called by finishTrip BEFORE checked items are cleared, then applied AFTER
  // the purchase is recorded. Shared by Carnet and Maisonnée's embedded iframe.
  window.maisonneeFinishEligibleMeals=()=>eligible().map(x=>x.id);
  window.maisonneeApplyFinishedMeals=function(ids){
    let changed=0;
    for(const id of ids){
      const split=id.indexOf("|");if(split<0)continue;
      const week=id.slice(0,split),key=id.slice(split+1);
      const slot=(menu.weeks||{})[week]?.[key];
      if(!slot||!recipes[slot.id]||slot.mealState==="Courses faites"||slot.shopBought||slot.mealState==="Terminé")continue;
      if(typeof cmMarkBought==="function")cmMarkBought(slot);
      else{slot.mealState="Courses faites";slot.keep=true;slot.lock=true;slot.shopBought=true;}
      changed++;
    }
    return changed;
  };
  function offer(completed){
    const ids=completed.map(x=>x.id);
    window.maisonneeConfirmShoppingMeals(ids);
    const msg=completed.length===1?completed[0].name+" : ingrédients achetés.":completed.map(x=>x.name).join(", ")+" : ingrédients achetés.";
    if(window.parent!==window){window.parent.postMessage({type:"maisonnee-meals-bought",msg},location.origin);return;}
    if(typeof toast==="function")toast(msg);
  }
  window.maisonneeConfirmShoppingMeals=function(ids){
    let changed=0;
    for(const x of eligible()){
      if(!ids.includes(x.id)||!x.complete)continue;
      const slot=(menu.weeks||{})[x.week]?.[x.slot];
      if(!slot||slot.mealState==="Courses faites"||slot.shopBought)continue;
      if(typeof cmMarkBought==="function")cmMarkBought(slot);
      else{slot.shopBought=true;slot.keep=true;slot.lock=true;if(slot.mealState!=="Terminé")slot.mealState="Courses faites";}
      changed++;
    }
    if(changed){render();saveMenu();}
    return changed;
  };
  // Observe only explicit check actions, never day navigation or meal display.
  document.addEventListener("click",function(e){
    const btn=e.target.closest('[data-act="storeTick"]');
    if(!btn||!String(btn.dataset.s||"").startsWith("k:"))return;
    const before=new Map(eligible().map(x=>[x.id,x.complete]));
    setTimeout(()=>{
      const done=eligible().filter(x=>x.complete&&!before.get(x.id)&&!offered.has(x.id));
      if(!done.length)return;
      done.forEach(x=>offered.add(x.id));offer(done);
    },0);
  },true);
  document.addEventListener("change",function(e){
    const t=e.target;
    if(t.dataset.act!=="check"||!t.checked)return;
    // The change event runs before the original handler; compare after it completes.
    const before=new Map(eligible().map(x=>[x.id,x.complete]));
    setTimeout(()=>{const done=eligible().filter(x=>x.complete&&!before.get(x.id)&&!offered.has(x.id));
      if(done.length){done.forEach(x=>offered.add(x.id));offer(done);}
    },0);
  },true);
})();
/* iPhone : le tiré pour actualiser n’existe pas en icône d’accueil — on le fait ici. */
(function cmPullRefresh(){
  const THRESH=72;
  let y0=0,dy=0,armed=false,pulling=false,busy=false;
  function bar(){
    let el=document.getElementById("cmPull");
    if(!el){el=document.createElement("div");el.id="cmPull";el.className="cm-pull";el.hidden=true;el.setAttribute("role","status");document.body.appendChild(el);}
    return el;
  }
  function atTop(){
    if([...document.querySelectorAll(".sheet")].some(s=>!s.hidden))return false;
    return (window.scrollY||document.documentElement.scrollTop||0)<=4;
  }
  async function run(){
    if(busy)return;busy=true;
    const el=bar();el.hidden=false;el.classList.add("is-busy");el.classList.remove("is-ready");
    el.style.setProperty("--mz-pull-y","28px");el.textContent="Actualisation…";
    try{
      if(typeof cloudSync==="function")await cloudSync();
      if(typeof pontSync==="function")await pontSync();
      if(typeof render==="function")render();
      el.textContent="C’est à jour";
      if(typeof toast==="function")toast("C’est à jour.");
    }catch(e){el.textContent="Actualisation impossible";}
    setTimeout(()=>{el.hidden=true;el.classList.remove("is-busy");busy=false;},800);
  }
  window.cmPullRefresh=run;
  document.addEventListener("touchstart",e=>{
    if(busy||e.touches.length!==1||!atTop()||(e.target.closest&&e.target.closest("input,textarea,select,.sheet,.tabs"))){armed=false;return;}
    y0=e.touches[0].clientY;dy=0;pulling=false;armed=true;
  },{passive:true});
  document.addEventListener("touchmove",e=>{
    if(!armed||busy)return;
    dy=e.touches[0].clientY-y0;
    if(dy<14||!atTop()){pulling=false;const el=bar();if(!el.classList.contains("is-busy"))el.hidden=true;return;}
    pulling=true;
    const el=bar();el.hidden=false;el.classList.toggle("is-ready",dy>=THRESH);
    el.textContent=dy>=THRESH?"Relâchez pour actualiser":"Tirer pour actualiser";
    el.style.setProperty("--mz-pull-y",Math.min(dy*0.42,92)+"px");
    if(e.cancelable)e.preventDefault();
  },{passive:false});
  document.addEventListener("touchend",()=>{
    if(!armed)return;armed=false;
    const el=bar();el.style.setProperty("--mz-pull-y","28px");
    if(pulling&&dy>=THRESH)run();else if(!busy)el.hidden=true;
    pulling=false;
  },{passive:true});
})();
