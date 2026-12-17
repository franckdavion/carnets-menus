/* clearing the list, all at once or line by line: what is erased counts as already bought until the last shopping day (the menus stay as they are) */
let shopClearAsk=false;
function shopSnap(){return{type:"shop",before:JSON.parse(J({bought:menu.bought||{},extras:menu.extras||[],shopExtra:menu.shopExtra||{},checked:menu.checked||{},weeks:menu.weeks||{}}))};}
function eraseItem(i){const until=haveUntil(),today=ymd(new Date());menu.bought=Object.assign({},menu.bought);const b=menu.bought[i.key];
  menu.bought[i.key]={q:(b&&b.until>=today?b.q:0)+i.q,until:b&&b.until>until?b.until:until};if(menu.checked)delete menu.checked[i.key];}
function renderShop(items,extras,ids){
  const all=shopDates(), sel=visibleShopDates(), selK=sel.map(x=>x.key);
  const meals=sel.reduce((a,x)=>a+x.locked,0), unlocked=sel.reduce((a,x)=>a+x.n-x.locked,0);
  /* sélection périmée : seuls des jours déjà passés sont cochés alors que des jours à venir sont prévus → on remet les jours à venir (cas vu le 12/12 : « Jeu. 10 » seul, liste vide) */
  {const t0=ymd(new Date());
   if(sel.length&&sel.every(x=>x.key<t0)&&!window.__shopHealing){
     const fut=(Array.isArray(menu.shopDays)?menu.shopDays:[]).filter(k=>k>=t0&&all.some(x=>x.key===k));
     if(fut.length){window.__shopHealing=1;setTimeout(()=>{try{setVisibleShopDays(fut);}finally{window.__shopHealing=0;}},0);}
   }}
  $("#shopDays").innerHTML=all.length?`<span class="label">Courses pour</span><div class="dchips">${all.map(x=>{const on=selK.includes(x.key);return`<span class="dchip${on?" on":""}"><button type="button" data-act="shopDay" data-d="${x.key}" aria-pressed="${on}">${on?"✓ "+esc(dayShort(x)):esc(dayShort(x))+` · ${x.n} repas`}</button></span>`;}).join("")}</div>
    <div class="row" style="gap:14px"><button type="button" class="link" data-act="shopDaysAll">Tous les jours</button><button type="button" class="link" data-act="shopDaysNone">Aucun</button></div><details class="shop-plan"><summary>Repas pris en compte <small>· ${meals} repas</small></summary>${shopPlanHtml(sel)}</details>`
    :`<span class="muted" style="font-size:13px">Aucun repas prévu dans les 3 prochaines semaines.</span>`;
  const range=sel.length?(sel.length===1?dayShort(sel[0]):`Du ${dayShort(sel[0])} au ${dayShort(sel[sel.length-1])}`):"Aucun jour choisi";
  const todoN=items.filter(i=>!menu.checked[i.key]).length+extras.filter(x=>!(x&&x.done)).length, cartN=items.length+extras.length-todoN;
  $("#shopSum").innerHTML=`<b>${todoN} à prendre</b><span>${cartN} au panier${meals?` · ${meals} repas`:""} · ${esc(range)}</span>`;
  const el=$("#shopList");
  const xr=Object.entries(menu.shopExtra||{}).filter(([id])=>recipes[id]);
  const xrHtml=xr.length?`<div class="rayon"><h4>Recettes ajoutées hors menu</h4>${xr.map(([id,n])=>`<div class="xr-item"><button type="button" class="nm" data-act="viewRec" data-id="${esc(id)}">${esc(recipes[id].name)}${validatedUses(id).length?`<small class="muted" style="display:block;font-size:12px">déjà au menu validé : pas compté deux fois</small>`:""}</button><span class="q">${n} p. <button type="button" class="x" data-act="shopRm" data-id="${esc(id)}" aria-label="Retirer ${esc(recipes[id].name)}">✕</button></span></div>`).join("")}</div>`:"";
  const hint=false&&unlocked?`<div class="note" style="margin-top:12px">${unlocked} repas du menu ${unlocked>1?"ne sont pas verrouillés":"n'est pas verrouillé"} : verrouillez-${unlocked>1?"les":"le"} pour ajouter ${unlocked>1?"leurs":"ses"} ingrédients.</div>`:"";
  const hv=shopping(true).filter(isHave).sort((a,b)=>a.n.localeCompare(b.n,"fr"));
  const hvHtml=hv.length?`<details class="rayon"><summary class="muted" style="font-size:13px;cursor:pointer">Déjà à la maison (${hv.length}) · ingrédients masqués de la liste</summary>${hv.map(i=>`<div class="item" style="cursor:default"><span class="ing-slot">${IngredientEmoji.html(i.n)}</span><span class="nm muted">${esc(i.n)}</span><span class="q muted">${esc(fmt(i.q,i.u))}</span><button type="button" class="have" data-act="haveUndo" data-k="${esc(i.key)}">Remettre</button></div>`).join("")}<button type="button" class="link" data-act="haveReset" style="margin-top:6px">Tout remettre dans la liste</button></details>`:"";
  if(!items.length&&!extras.length){el.innerHTML=hint+hvHtml+`<div class="muted" style="padding:16px 0">${(()=>{const t0=ymd(new Date()),other=all.filter(x=>x.key>=t0&&x.locked>0&&!selK.includes(x.key));
      if(other.length)return `<b>Rien à prendre pour les jours cochés.</b> Des repas sont prévus ${other.map(x=>esc(dayShort(x))).join(", ")} : touchez « Tous les jours » pour les voir.`;
      return sel.length?"Touchez un jour ci-dessus : ses repas et leurs ingrédients arrivent dans la liste.":"Choisissez ci-dessus les jours pour lesquels vous faites les courses.";})()}</div>`;$("#shopCart").innerHTML="";const fb0=$("#shopFinishBtn");if(fb0){fb0.disabled=true;fb0.textContent="Courses terminées";}
    $("#shopClearBox").innerHTML=shopClearAsk?`<span>Vider toute la liste ?</span><button type="button" class="btn danger" data-act="shopClearYes">Oui, vider</button><button type="button" class="btn ghost" data-act="shopClearNo">Non</button>`:`<button type="button" class="s2-row danger" data-act="shopClear">Vider la liste <span>›</span></button>`;return;}
  const aisleOf=i=>typeof shopResolveAisle==="function"?shopResolveAisle(i.n,i.r):(RAYONS.includes(i.r)?i.r:"Divers");
  const extraAisle=x=>typeof shopResolveAisle==="function"?shopResolveAisle(x.t,"Divers"):"Divers";
  const drive=(n,ref)=>!curDrive()?"":`<a class="drive" href="${driveUrl(n)}" target="_blank" rel="noopener" data-act="driveGo" data-ref="${esc(ref)}" aria-label="Chercher ${esc(n)} sur ${esc((curDrive()||{n:""}).n)}">Drive ↗</a>`;
  const fold=t=>String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/\s+/g," ").trim();
  const fromOf=l=>{const f=[];l.forEach(i=>i.from.forEach(x=>{if(f.indexOf(x)<0)f.push(x);}));return f.length?esc(typeof shopFromJoin==="function"?shopFromJoin(f):f.join(" · ")):"";};
  /* une ligne par produit et par rayon : les quantités s'additionnent, le détail reste accessible */
  const groupRows=its=>{const m=new Map();its.forEach(i=>{const k=aisleOf(i)+"|"+fold(i.n);if(!m.has(k))m.set(k,[]);m.get(k).push(i);});return [...m.values()].sort((a,b)=>a[0].n.localeCompare(b[0].n,"fr"));};
  const tickAttrs=(keys,on)=>keys.length===1?`data-act="storeTick" data-s="k:${esc(keys[0])}"`:`data-act="shopTickMany" data-ks="${esc(keys.map(encodeURIComponent).join(","))}"`;
  const lineRow=(i,inCart)=>`<div class="s2-line"><span>${esc(fmt(i.q,i.u))}${i.from.length?` · ${esc(typeof shopFromJoin==="function"?shopFromJoin(i.from):i.from.join(" · "))}`:""}</span>${inCart?"":`${drive(i.n,"k:"+i.key)}<button type="button" class="link" data-act="haveIt" data-k="${esc(i.key)}">J'ai déjà</button>`}<button type="button" class="link s2-del" data-act="shopDel" data-k="${esc(i.key)}" aria-label="Effacer ${esc(i.n)} de la liste">Retirer</button></div>`;
  const groupHtml=(l,inCart)=>{
    const keys=l.map(i=>i.key),q=l.map(i=>fmt(i.q,i.u)).filter(Boolean).join(" + "),from=fromOf(l),n=l[0].n;
    const detail=l.length>1?`<details class="s2-det"><summary>${l.length} lignes · détail</summary>${l.map(i=>lineRow(i,inCart)).join("")}</details>`
      :`<div class="s2-acts">${inCart?"":drive(n,"k:"+keys[0])}${inCart?"":`<button type="button" class="link" data-act="haveIt" data-k="${esc(keys[0])}">J'ai déjà</button>`}<button type="button" class="link s2-del" data-act="shopDel" data-k="${esc(keys[0])}" aria-label="Effacer ${esc(n)} de la liste">Retirer</button></div>`;
    return `<div class="s2-it${inCart?" done":""}"><button type="button" class="s2-tick" ${tickAttrs(keys,inCart)} aria-pressed="${inCart}" aria-label="${inCart?"Remettre dans ce qu'il reste à prendre":"Mettre au panier"} : ${esc(n)}">${inCart?"✓":""}</button><span class="ing-slot">${IngredientEmoji.html(n)}</span><div class="s2-nm"><b>${esc(n)}</b>${from?`<small>Pour : ${from}</small>`:""}${detail}</div><span class="s2-q">${esc(q)}</span></div>`;
  };
  const extraHtml=({x,ix},inCart)=>`<div class="s2-it${inCart?" done":""}"><button type="button" class="s2-tick" data-act="storeTick" data-s="x:${ix}" aria-pressed="${inCart}" aria-label="${inCart?"Remettre à prendre":"Mettre au panier"} : ${esc(x.t)}">${inCart?"✓":""}</button><span class="ing-slot">${IngredientEmoji.html(x.t)}</span><div class="s2-nm"><b>${esc(x.t)}</b><small>Ajout manuel</small>${inCart?"":`<div class="s2-acts"><button type="button" class="link s2-del" data-act="rmX" data-i="${ix}" aria-label="Retirer ${esc(x.t)}">Retirer</button></div>`}</div><span class="s2-q"></span></div>`;
  const todoItems=items.filter(i=>!menu.checked[i.key]),cartItems=items.filter(i=>menu.checked[i.key]);
  const exAll=extras.map((x,ix)=>({x,ix})),todoEx=exAll.filter(p=>!p.x.done),cartEx=exAll.filter(p=>p.x.done);
  const section=(its,exs,inCart)=>RAYONS.map(ry=>{
    const g=groupRows(its.filter(i=>aisleOf(i)===ry)),e=exs.filter(p=>extraAisle(p.x)===ry);
    if(!g.length&&!e.length)return"";
    return`<div class="rayon"><div class="rayon-h"><h4>${esc(ry)}</h4>${inCart||!g.length?"":`<button type="button" class="link" data-act="haveRayon" data-r="${esc(ry)}">J'ai tout ce rayon</button>`}</div>${g.map(l=>groupHtml(l,inCart)).join("")}${e.map(p=>extraHtml(p,inCart)).join("")}</div>`;}).join("");
  const todoHtml=section(todoItems,todoEx,false);
  el.innerHTML=hint+xrHtml+(todoHtml||`<div class="s2-empty">${items.length+extras.length?"Tout est au panier. Il reste à toucher « Courses terminées » en bas.":""}</div>`)+hvHtml;
  const cartTotal=cartItems.length+cartEx.length;
  $("#shopCart").innerHTML=cartTotal?`<details class="s2-cart"><summary>Au panier <small>· ${cartTotal} article${cartTotal>1?"s":""}</small></summary>${section(cartItems,cartEx,true)}<p class="s2-hint">Touchez le rond pour remettre un article à prendre.</p></details>`:"";
  const fb=$("#shopFinishBtn");if(fb){fb.disabled=!cartTotal;fb.textContent=cartTotal?`Courses terminées (${cartTotal} au panier)`:"Courses terminées";}
  $("#shopClearBox").innerHTML=shopClearAsk?`<span>Vider toute la liste ? Les repas restent au menu, à rajouter aux courses.</span><button type="button" class="btn danger" data-act="shopClearYes">Oui, vider</button><button type="button" class="btn ghost" data-act="shopClearNo">Non</button>`:`<button type="button" class="s2-row danger" data-act="shopClear">Vider la liste <span>›</span></button>`;
  const pd=$("#shopPlus");if(pd&&shopClearAsk)pd.open=true;
}

/* Diagnostic : ce que contient ce téléphone (à copier et envoyer quand la liste ne colle pas avec Maisonnée) */
function shopDiag(){
  const t0=ymd(new Date());let info={};
  try{
    const its=shopping();
    info={version:(document.querySelector('script[src*="carnet-courses.js"]')||{}).src||"",aujourdhui:t0,
      joursCoches:visibleShopDates().map(x=>x.key),shopDays:menu.shopDays||null,shopViewDays:menu.shopViewDays||null,
      articles:its.map(i=>i.n+(menu.checked&&menu.checked[i.key]?" [panier]":"")),
      ajouts:(menu.extras||[]).map(x=>x.t+(x.done?" [panier]":"")),
      cloud:{actif:typeof cloudOn==="function"&&cloudOn(),erreurSync:(typeof cloud!=="undefined"&&cloud.syncErr)||"",erreurInit:(typeof cloud!=="undefined"&&cloud.initErr)||"",
        sale:!!LS.get("cm_cloud_dirty",false),derniereSynchroIlYaS:Math.round((Date.now()-Number(LS.get("cm_cloud_at",0)))/1000)},
      embarque:typeof cmMaisonneeEmbedCourses==="function"&&cmMaisonneeEmbedCourses()};
  }catch(e){info={erreur:String(e&&e.message||e)};}
  const txt=JSON.stringify(info,null,2);
  const old=document.getElementById("shopDiagBox");if(old)old.remove();
  const d=document.createElement("div");d.id="shopDiagBox";d.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:14px";
  d.innerHTML='<div style="background:#fff;color:#111;border-radius:14px;padding:14px;width:100%;max-width:520px;max-height:85vh;display:flex;flex-direction:column;gap:10px"><b>Diagnostic des courses</b><textarea readonly style="flex:1;min-height:240px;font:12px/1.35 ui-monospace,monospace"></textarea><div style="display:flex;gap:8px"><button type="button" class="btn primary" id="sdCopy">Copier</button><button type="button" class="btn" id="sdClose">Fermer</button></div></div>';
  document.body.appendChild(d);d.querySelector("textarea").value=txt;
  d.querySelector("#sdClose").onclick=()=>d.remove();
  d.querySelector("#sdCopy").onclick=async()=>{try{await navigator.clipboard.writeText(txt);toast&&toast("Copié.");}catch(_){d.querySelector("textarea").select();}};
}

/* coche d'un coup toutes les lignes d'un même produit (carottes 800 g + carottes 10) */
function shopTickMany(keys){
  if(typeof markShopEdit==="function")markShopEdit();
  const allOn=keys.every(k=>menu.checked[k]);
  keys.forEach(k=>{
    if(allOn){delete menu.checked[k];if(menu.checkedQty)delete menu.checkedQty[k];}
    else if(!menu.checked[k]){menu.checked[k]=true;(menu.checkedQty||(menu.checkedQty={}))[k]=(shopping(true).find(i=>i.key===k)||{}).q||0;}
    if(typeof touchMenuMapKey==="function")touchMenuMapKey("checked",k,!allOn);
  });
  render();renderStore();saveMenu(300);
}

/* ---------- store mode: big checkboxes, ticked items drop into the cart ---------- */
function storeRows(){
  const rows=shopping().map(i=>({id:"k:"+i.key,n:i.n,q:fmt(i.q,i.u),from:i.from,r:typeof shopResolveAisle==="function"?shopResolveAisle(i.n,i.r):(RAYONS.includes(i.r)?i.r:"Divers"),on:!!menu.checked[i.key]}));
  (menu.extras||[]).forEach((x,ix)=>rows.push({id:"x:"+ix,n:x.t,q:"",from:[],r:typeof shopResolveAisle==="function"?shopResolveAisle(x.t,"Divers"):"Divers",on:!!x.done}));
  return rows;
}
function renderStore(){
  const rows=storeRows(),done=rows.filter(r=>r.on),todo=rows.filter(r=>!r.on);
  $("#storeFill").style.width=(rows.length?done.length/rows.length*100:0)+"%";
  $("#storeCount").textContent=`${done.length} / ${rows.length} dans le caddie`;
  const row=r=>`<button type="button" class="srow${r.on?" on":""}${!r.on&&typeof cm96IsFresh==="function"&&cm96IsFresh(r.n)?" srow-new":""}" data-act="storeTick" data-s="${esc(r.id)}" aria-pressed="${r.on}"><span class="box">${r.on?"✓":""}</span><span class="nm">${IngredientEmoji.html(r.n)}<span class="ing-txt">${esc(r.n)}${r.from.length?`<span class="from">${esc(typeof shopFromJoin==="function"?shopFromJoin(r.from):r.from.join(" · "))}</span>`:""}</span></span><span class="q">${esc(r.q)}</span></button>`;
  const order=RAYONS.slice();
  let h=order.map(g=>{const its=todo.filter(r=>r.r===g).sort((a,b)=>a.n.localeCompare(b.n,"fr"));return its.length?`<h4 class="store-h">${esc(g)}</h4>${its.map(row).join("")}`:"";}).join("");
  if(!rows.length)h='<p class="muted">La liste est vide : ajoutez des repas aux courses ou des produits.</p>';
  else if(!todo.length)h='<p class="note" style="margin-top:12px">Tout est dans le caddie !</p>';
  if(done.length)h+=`<h4 class="store-h" style="color:var(--muted)">Dans le caddie (${done.length})</h4>${done.sort((a,b)=>a.n.localeCompare(b.n,"fr")).map(row).join("")}`;
  $("#storeList").innerHTML=h;
  if(typeof cm96PaintAlert==="function") cm96PaintAlert();
  $("#storeEnd").innerHTML=!rows.length?"":finishAsk
    ?`<p style="margin:0"><strong>${done.length} article${done.length>1?"s":""} acheté${done.length>1?"s":""}</strong>${todo.length?`, ${todo.length} non coché${todo.length>1?"s":""} (${todo.length>1?"ils restent":"il reste"} dans la liste)`:""}. Terminer les courses ?</p>
       <div class="row"><button type="button" class="btn primary" data-act="finishYes">Oui, terminer</button><button type="button" class="btn ghost" data-act="finishNo">Pas encore</button></div>`
    :`<button type="button" class="btn primary" data-act="finishAsk" ${done.length?"":"disabled"}>Courses terminées</button><span class="muted" style="font-size:12px">${done.length?"Ce qui est coché sort de la liste et va dans l'historique. Le reste est gardé pour la prochaine fois.":"Cochez ce que vous mettez dans le caddie."}</span>`;
}

/* ---------- Intermarché drive: open the site's search for an item ---------- */
function driveTerm(n){return String(n).replace(/\([^)]*\)/g," ").replace(/^\s*(bou\.|botte de|boîtes? de|sachets? de|pots? de|tranches? de)\s*/i,"").replace(/\s*:.*$/,"").replace(/\s+/g," ").trim();}
const DRIVES0=[{n:"Intermarché",u:"https://www.intermarche.com/recherche/{q}"},{n:"Leclerc",u:"https://fd16-courses.leclercdrive.fr/magasin-088001-088001-Doullens/recherche.aspx?TexteRecherche={q}"},{n:"Match",u:"https://www.supermarchesmatch.fr/fr/recherche?recherche={q}"}];
function drives(){return Array.isArray(menu.drives)?menu.drives:DRIVES0;}
function curDrive(){const ds=drives();return ds.find(d=>d.n===menu.driveSel)||ds[0]||null;}
function driveUrl(n){const d=curDrive();return d?d.u.split("{q}").join(encodeURIComponent(driveTerm(n))):"#";}
function renderDrives(){
  const ds=drives(),cur=curDrive();
  $("#driveBar").innerHTML=`<span class="label">Mon drive</span><div class="row" style="gap:6px;align-items:center">${ds.map(d=>`<span class="dchip${cur&&cur.n===d.n?" on":""}"><button type="button" data-act="driveSel" data-n="${esc(d.n)}">${cur&&cur.n===d.n?"✓ ":""}${esc(d.n)}</button></span>`).join("")}<button type="button" class="link" data-act="openDrives">Gérer</button></div>`;
  if($("#drivesSheet").hidden)return;
  $("#drivesList").innerHTML=ds.length?ds.map((d,i)=>`<div class="drive-row"><strong>${esc(d.n)}</strong><button type="button" class="x" data-act="driveDel" data-i="${i}" aria-label="Supprimer ${esc(d.n)}">✕</button><span class="muted">${esc(d.u.replace("{q}","…"))}</span></div>`).join(""):'<p class="muted" style="margin:0">Aucun drive enregistré.</p>';
}

$("#driveForm").addEventListener("submit",e=>{e.preventDefault();
  const n=$("#driveName").value.trim(),raw=$("#driveAddr").value.trim(),err=$("#driveErr");err.textContent="";
  if(!n){err.textContent="Donnez un nom au drive.";return;}
  if(!/^https?:\/\//i.test(raw)){err.textContent="Collez l'adresse complète de la page (elle commence par https://).";return;}
  const m=raw.match(/lait/i);if(!m){err.textContent="L'adresse doit contenir le mot « lait » : faites la recherche « lait » sur le site puis copiez l'adresse.";return;}
  const u=raw.slice(0,m.index)+"{q}"+raw.slice(m.index+4);
  const ds=drives().filter(d=>norm(d.n)!==norm(n));menu.drives=[...ds,{n,u}];menu.driveSel=n;
  $("#driveName").value="";$("#driveAddr").value="";render();renderDrives();saveMenu();toast(n+" enregistré");});

/* ---------- finishing a trip: bought items leave the list, missed ones stay, the trip goes to history ---------- */
let finishAsk=false, lastFinish=null;
/* Maisonnée : aligner menu.checked / extras sur le caddie cloud (S.shop) avant finishTrip. */
window.maisonneePrepareFinishFromParent=function(cart){
  if(!Array.isArray(cart))return;
  menu.checked=menu.checked||{};
  const norm=s=>String(s||"").trim().toLowerCase();
  const extras=(menu.extras||[]).slice();
  for(const c of cart){
    if(!c)continue;
    if(c.kind==="carnet"&&c.key){
      if(c.done)menu.checked[c.key]=true;
      else{delete menu.checked[c.key];if(menu.checkedQty)delete menu.checkedQty[c.key];}
    }
    if(c.kind==="manual"&&c.name){
      const k=norm(c.name);
      let ix=extras.findIndex(x=>x&&norm(x.t)===k);
      if(ix<0&&c.done)extras.push({t:c.name,done:true});
      else if(ix>=0)extras[ix]=Object.assign({},extras[ix],{done:!!c.done});
    }
  }
  menu.extras=extras;
  if(typeof markShopEdit==="function")markShopEdit();
};
function shopFinishCommitConfirmed(res){
  const deny=(code,message)=>({ok:false,code,message});
  if(res==null)return deny("no_res","Réponse serveur absente.");
  if(res.skipped)return deny("offline","Connexion au serveur indisponible. Les articles cochés restent dans la liste.");
  if(res.ok===false)return deny(res.code||"shop_commit",res.message||"Enregistrement des courses refusé.");
  if(res.stale)return deny("stale","Le serveur n'a pas confirmé la suppression des articles. Réessayez.");
  if(res.empty)return deny("empty","Aucune modification serveur enregistrée pour cette finalisation.");
  if(Array.isArray(res.conflicts)&&res.conflicts.length)return deny("conflict","Conflit sur la liste de courses. Résolvez-le puis terminez à nouveau.");
  /* cmCommitShop succès : applied:true (nouvelle écriture) ou idempotent:true (déjà enregistré). */
  if(res.applied===true&&res.idempotent!==true)return{ok:true};
  if(res.idempotent===true&&res.applied!==true)return{ok:true};
  if(res.applied===false&&res.idempotent===false)return deny("not_applied","Le serveur n'a pas appliqué les suppressions.");
  return deny("unconfirmed","Le serveur n'a pas confirmé l'enregistrement des articles terminés.");
}
function shopFinishAbort(msg,code){
  finishAsk=false;
  return { ok:false, message:msg, code:code||"shop_commit" };
}
/* « J'ai déjà » vit sur la ligne partagée (have_until), pas seulement dans menu.have. */
function shopFinishHaveKeys(items){
  const keys=new Set();
  let rows=[],active=null;
  try{
    const p=window.parent&&window.parent!==window?window.parent:null;
    if(p&&p.S&&Array.isArray(p.S.shop)){rows=p.S.shop;active=p.mzShopHaveActive;}
  }catch(e){}
  for(const i of items||[]){
    if(!i||!i.key)continue;
    if(typeof isHave==="function"&&isHave(i)){keys.add(i.key);continue;}
    const row=rows.find(r=>r&&String(r.source||"")==="carnet:"+i.key);
    if(row&&row.have_until&&(typeof active==="function"?active(row):true))keys.add(i.key);
  }
  return keys;
}
/* Les repas encore « En courses » sur les jours calculés (même marqués achetés par une ancienne incohérence). */
function shopFinishOpenMeals(){
  const ids=[];
  for(const x of selectedShopDates())for(const[m]of MEALS){
    const s=x.wk[slotKey(x.dn,m)];
    if(!s||!recipes[s.id]||s.mealState==="Courses faites"||s.mealState==="Terminé")continue;
    if(s.mealState==="En courses"||(s.lock&&!s.shopBought))ids.push(ymd(mondayOf(x.d))+"|"+slotKey(x.dn,m));
  }
  return ids;
}
/* Un repas n'est « acheté » que si aucun de ses ingrédients ne reste à prendre. */
function shopFinishCompleteMeals(ids,remaining){
  const base=k=>String(k).split("#")[0].split("|nouvelle-preparation:")[0];
  const left=new Set((remaining||[]).map(i=>base(i.key)));
  return (ids||[]).filter(id=>{
    const cut=id.indexOf("|"),slot=cut<0?null:((menu.weeks||{})[id.slice(0,cut)]||{})[id.slice(cut+1)];
    if(!slot||typeof cmMealLines!=="function")return false;
    return !cmMealLines(slot).some(line=>line.keys.some(k=>left.has(base(k))));
  });
}
/* menu.bought : réduire au besoin des repas encore ouverts, mais ne plus effacer
   le crédit d'un article couvert — sinon un sync « En courses » périmé régénère la liste. */
function shopFinishTrimBought(keys){
  const saved=menu.bought||{};
  menu.bought={};
  let need=null;
  try{need=shopping(true,{settle:false});}catch(e){}
  menu.bought=saved;
  if(!need||need.blocked||need.complete===false)return;
  const open=new Map(need.map(i=>[i.key,i.q]));
  const bought=Object.assign({},saved);
  for(const k of keys){
    if(!bought[k])continue;
    const needQ=open.get(k)||0;
    if(needQ>0.0001)bought[k]=Object.assign({},bought[k],{q:Math.min(bought[k].q,needQ)});
    /* needQ≈0 : on conserve bought[k] tel quel (filet anti-réapparition). */
  }
  menu.bought=bought;
}
async function finishTrip(){
  const eligibleMealIds=shopFinishOpenMeals();
  const today=ymd(new Date()), until=haveUntil()>today?haveUntil():today;
  const items=shopping();
  const every=shopping(true,{settle:false}); /* « J'ai déjà » est absent de shopping() */
  const haveKeys=shopFinishHaveKeys(every);
  const toBuy=items.filter(i=>!haveKeys.has(i.key)||menu.checked[i.key]);
  const remaining=toBuy.filter(i=>!menu.checked[i.key]);
  const completedMealIds=shopFinishCompleteMeals(eligibleMealIds,remaining);
  const finishRemovedKeys=typeof shopNoteFinishRemoved==="function"?shopNoteFinishRemoved(items):[];
  const snap=JSON.stringify({
    checked:menu.checked,bought:menu.bought,missed:menu.missed,extras:menu.extras,trips:menu.trips,weeks:menu.weeks,
    shopBoughtUntil:menu.shopBoughtUntil,shopDays:menu.shopDays,
    extrasGone:Object.assign({},menu.extrasGone||{}),finishRemovedKeys:finishRemovedKeys||[]
  });
  const doneExtras=(menu.extras||[]).filter(x=>x&&x.t&&x.done);
  const demoLocal=typeof cmDemoRepas==="function"&&cmDemoRepas();
  const needShopAck=!demoLocal&&typeof cmHasShopPending==="function"&&cmHasShopPending();
  if(needShopAck){
    if(typeof cmFlushShopIfPending!=="function"){
      return shopFinishAbort("Enregistrement serveur indisponible : la synchronisation des courses n'est pas chargée. Les articles cochés restent dans la liste.","no_flush");
    }
    const shopRes=await cmFlushShopIfPending();
    const ack=shopFinishCommitConfirmed(shopRes);
    if(!ack.ok&&ack.code!=="empty")return shopFinishAbort(ack.message||"Enregistrement des courses indisponible pour le moment.",ack.code||"shop_commit");
  }
  const next=applyFinishTrip(menu,toBuy,today,until,RAYONS);
  /* Ce qu'on a déjà à la maison compte comme couvert (sans entrer dans l'historique des achats). */
  for(const i of every){
    if(!haveKeys.has(i.key)||menu.checked[i.key])continue;
    const b=next.bought[i.key];
    next.bought[i.key]={q:(b&&b.until>=today?b.q:0)+i.q,until:b&&b.until>until?b.until:until};
    delete next.missed[i.key];
  }
  menu.bought=next.bought;menu.missed=next.missed;menu.extras=next.extras;menu.checked=next.checked;menu.trips=next.trips;menu.buyLog=next.buyLog;
  if(typeof extraForget==="function")doneExtras.forEach(x=>extraForget(x.t));
  const previewShopOnly=typeof cmPreviewAbShopOnly==="function"&&cmPreviewAbShopOnly();
  if(!previewShopOnly){
    try {
      const sel=typeof selectedShopDates==="function"?selectedShopDates():[];
      if(sel.length&&!remaining.length) menu.shopBoughtUntil=sel[sel.length-1].key+"|soir";
    } catch(e) {}
    // A confirmed shopping trip completes only the planned meals whose ingredients
    // were all checked (or already available). Unrelated extras never block them.
    for(const id of completedMealIds){
      const cut=id.indexOf("|"),slot=((menu.weeks||{})[id.slice(0,cut)]||{})[id.slice(cut+1)];
      if(slot&&typeof cmMarkBought==="function")cmMarkBought(slot);
    }
    try {
      if (typeof healMealsBoughtFromTrips === "function") healMealsBoughtFromTrips(menu, recipes, today);
    } catch (e) {}
  }
  const settled=new Set(every.filter(i=>haveKeys.has(i.key)||next.bought[i.key]).map(i=>i.key));
  for(const id of completedMealIds){
    const cut=id.indexOf("|"),slot=((menu.weeks||{})[id.slice(0,cut)]||{})[id.slice(cut+1)];
    if(slot&&typeof cmMealLines==="function")cmMealLines(slot).forEach(line=>line.keys.forEach(k=>settled.add(String(k).split("#")[0])));
  }
  shopFinishTrimBought(settled);
  /* Un article non coché qui n'est plus dans la liste après « Courses terminées » (repas marqués « Courses faites »)
     reste visible : il revient comme article ajouté « non pris », sans doublon. */
  try{
    const after=new Set(shopping().map(i=>i.key));
    const names=new Set((menu.extras||[]).map(x=>String(x&&x.t||"").split(" : ")[0].trim().toLowerCase()));
    const back=[];
    for(const i of remaining){
      if(after.has(i.key))continue;
      const nm=String(i.n||"").trim().toLowerCase();
      if(!nm||names.has(nm))continue;
      names.add(nm);
      const q=typeof fmt==="function"?fmt(i.q,i.u):"";
      back.push({t:i.n+(q?" : "+q:""),missed:today});
    }
    if(back.length)menu.extras=[...(menu.extras||[]),...back];
  }catch(e){}
  lastFinish=snap; finishAsk=false;
  if (typeof markShopEdit === "function") markShopEdit();
  $("#storeSheet").hidden=true; render(); saveMenu();
  if (!demoLocal && typeof householdFinishShop === "function") {
    const postRes = await householdFinishShop();
    if (postRes && postRes.ok === false && !postRes.skipped) {
      const ack = shopFinishCommitConfirmed(postRes);
      if (!ack.ok && ack.code !== "empty") return shopFinishAbort(ack.message || "Le serveur n'a pas confirmé la fin des courses.", ack.code || "shop_commit");
    }
    if (typeof cmHasShopPending === "function" && cmHasShopPending()) {
      if (typeof cmFlushShopIfPending !== "function") {
        return shopFinishAbort("Modifications courses encore en attente sur le serveur.", "shop_pending");
      }
      const lateRes = await cmFlushShopIfPending();
      const lateAck = shopFinishCommitConfirmed(lateRes);
      if (!lateAck.ok && lateAck.code !== "empty") return shopFinishAbort(lateAck.message || "Synchronisation finale des courses refusée.", lateAck.code || "shop_commit");
    }
  } else if (typeof householdFinishShop === "function") {
    await householdFinishShop();
  }
  if (typeof cloudNow === "function") cloudNow(); else if (typeof cloudPush === "function") cloudPush();
  const doneMsg=`Courses terminées : ${next.got.length} article${next.got.length>1?"s":""} acheté${next.got.length>1?"s":""}`;
  return { ok:true, got:next.got, meals:completedMealIds.slice(), message:doneMsg };
}
function undoFinish(){
  if(!lastFinish)return;
  const o=JSON.parse(lastFinish);
  const finishKeys=Array.isArray(o.finishRemovedKeys)?o.finishRemovedKeys:[];
  ["checked","bought","missed","extras","trips","weeks","shopBoughtUntil","shopDays"].forEach(k=>{
    if(k in o)menu[k]=o[k]; else if(k in menu)delete menu[k];
  });
  menu.extrasGone=Object.assign({},o.extrasGone||{});
  if(finishKeys.length&&typeof cmRevokeShopFinishRemovals==="function")cmRevokeShopFinishRemovals(finishKeys);
  lastFinish=null;render();saveMenu();
  if(typeof toast==="function")toast("Menu local restauré. La liste partagée sur le serveur n’est pas modifiée ici — utilisez « Annuler » dans Courses (Maisonnée) pour restaurer le cloud.");
}
/* Restauration du menu Carnet depuis un snapshot serveur (autre appareil). */
window.maisonneeRestoreFinishMenu=function(snap){
  if(!snap||typeof snap!=="object")return false;
  ["checked","bought","missed","extras","trips","weeks","shopBoughtUntil","shopDays"].forEach(function(k){
    if(Object.prototype.hasOwnProperty.call(snap,k))menu[k]=snap[k];
    else if(Object.prototype.hasOwnProperty.call(menu,k))delete menu[k];
  });
  try{
    lastFinish=JSON.stringify({
      checked:menu.checked,bought:menu.bought,missed:menu.missed,extras:menu.extras,trips:menu.trips,
      weeks:menu.weeks,shopBoughtUntil:menu.shopBoughtUntil,shopDays:menu.shopDays
    });
  }catch(e){lastFinish=null;}
  finishAsk=false;
  render();saveMenu();
  if(typeof markShopEdit==="function")markShopEdit();
  return true;
};
function renderTrips(){
  $("#finishNote").innerHTML=lastFinish?`<div class="note row" style="justify-content:space-between">Courses terminées.<button type="button" class="btn" data-act="finishUndo">Annuler</button></div>`:"";
  const tr=menu.trips||[];
  $("#tripList").innerHTML=tr.length?`<details class="field" style="margin-top:8px"><summary class="label" style="cursor:pointer">Courses précédentes (${tr.length})</summary>${tr.map((t,ti)=>({t,ti})).sort((x,y)=>String(y.t.d).localeCompare(String(x.t.d))).map(({t,ti})=>`<details class="trip"><summary>${esc(parseYmd(t.d).toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"short"}))} · ${t.got.length} article${t.got.length>1?"s":""}</summary>
      ${RAYONS.map(ry=>{const its=t.got.filter(x=>x.r===ry);return its.length?`<div class="rayon"><h4>${esc(ry)}</h4>${its.map(x=>`<div class="item" style="cursor:default"><span class="dot"></span><span class="nm">${esc(x.n)}</span><span class="q">${esc(x.q)}</span><span></span></div>`).join("")}</div>`:"";}).join("")}
      ${t.miss.length?`<p class="muted" style="font-size:13px;margin:8px 0 0">Non coché : ${esc(t.miss.join(", "))}</p>`:""}
      <button type="button" class="link" data-act="tripReuse" data-i="${ti}" style="margin-top:8px">Remettre dans la liste</button></details>`).join("")}</details>`:"";
}

