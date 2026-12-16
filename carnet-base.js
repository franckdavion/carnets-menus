const RAYONS=(typeof window!=="undefined"&&window.MAISON_SHOP_AISLES&&window.MAISON_SHOP_AISLES.length)
  ?[...window.MAISON_SHOP_AISLES]
  :["Fruits & légumes","Boulangerie","Boucherie & poisson","Crémerie","Épicerie","Surgelés","Boissons","Hygiène & maison","Divers"];
const UNITS=["g","kg","ml","cl","l","pièce","c. à s.","c. à c.","botte","tranche","boîte","sachet","pincée"];
const CATS=["Plat","Végé","Rapide","Soupe","Entrée","Dessert"];
const NOT_MAIN=["Dessert","Entrée"]; // never proposed automatically as a meal
const MAIN_CATS=["Plat","Végé","Rapide","Soupe"];
// a recipe can sit in several categories: the first one is its main category
function catsOf(r){return r?[...new Set([r.cat,...(r.cats||[]),...(r.alsoMain?["Plat"]:[]),...(r.alsoEntree?["Entrée"]:[])].filter(Boolean))]:[];}
// photos of the dish: an image search on its name, works for every recipe, even future ones
const photoUrl=r=>"https://www.google.com/search?tbm=isch&q="+encodeURIComponent(r.name+" recette");
const photoBtn=r=>`<a class="btn photo-btn" href="${esc(photoUrl(r))}" target="_blank" rel="noopener">📷 Voir à quoi ça ressemble</a>`;
const inCat=(r,c)=>catsOf(r).includes(c);
const inCats=(r,cs)=>catsOf(r).some(c=>cs.includes(c));
const canMain=r=>inCats(r,MAIN_CATS);
const DAYS=["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi","Dimanche"];
const MEALS=[["midi","Midi"],["soir","Soir"]];
// Quantités personnalisées : référence fixe au moment de la saisie.
// Ne jamais inférer la référence d'une ancienne recette depuis son nombre actuel.
const slotKey=(d,m)=>d+"|"+m;
function cmDemoRepas(){try{
  const p=new URLSearchParams(location.search);
  const q=p.get("demo")==="repas";
  const s=sessionStorage.getItem("cm_demo_repas")==="1";
  if(q||s){try{sessionStorage.setItem("cm_demo_repas","1");}catch(e){}}
  if((q||s)&&p.get("reset")==="1"){for(const k of Object.keys(localStorage))if(k.startsWith("demo_repas__"))localStorage.removeItem(k);}
  return q||s;
}catch(e){return false;}}
function cmLsKey(k){return cmDemoRepas()?"demo_repas__"+k:k;}
const LS={get(k,d){try{const v=localStorage.getItem(cmLsKey(k));return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(cmLsKey(k),JSON.stringify(v))}catch(e){}}};
function cmStoreMenuRaw(obj){try{localStorage.setItem(cmLsKey("cm_menu"),JSON.stringify(obj));}catch(e){}}
const SLOT_ORDER=DAYS.flatMap(d=>MEALS.map(([m])=>slotKey(d,m)));
const slotLabel=k=>k.replace("|"," ");
function slotDishName(sl){
  if(typeof slotDisplayName==="function")return slotDisplayName(sl,recipes);
  if(!sl||sl.__removed)return"";
  if(sl.id&&recipes[sl.id]&&recipes[sl.id].name)return recipes[sl.id].name;
  if(!sl.id&&sl.note)return String(sl.note);
  const lab=String(sl.label||"").trim();
  if(lab&&lab!==sl.id)return lab;
  if(sl.note)return String(sl.note);
  return"";
}
function mondayOf(d){const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x;}
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
function parseYmd(t){const[a,b,c]=String(t).split("-").map(Number);return new Date(a,b-1,c);}
function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x;}
let curWeek=(()=>{const now=ymd(mondayOf(new Date()));LS.set("cm_week",now);return now;})();
function W(){if(!menu.weeks)menu.weeks={};if(!menu.weeks[curWeek])menu.weeks[curWeek]={};return menu.weeks[curWeek];}
function weekIds(wk){const sl=(menu.weeks||{})[wk]||{};return Object.values(sl).map(x=>x&&x.id).filter(Boolean);}
function weekStartDate(){return parseYmd(curWeek);}
function todayInWeek(){const t=ymd(new Date()),w=weekStartDate();for(let i=0;i<7;i++)if(ymd(addDays(w,i))===t)return i;return -1;}
const shortDate=d=>d.toLocaleDateString("fr-FR",{day:"numeric",month:"short"});
function isPast(k){const i=DAYS.indexOf(k.split("|")[0]);return ymd(addDays(weekStartDate(),i))<ymd(new Date());}
function slotsOf(id){return SLOT_ORDER.filter(k=>W()[k]&&W()[k].id===id);}
function onMenu(id){return slotsOf(id).length>0;}
function filledSlots(){return SLOT_ORDER.filter(k=>W()[k]&&recipes[W()[k].id]);}
function nextEmptySlot(){
  const ti=todayInWeek(), start=ti<0?0:ti*2+(new Date().getHours()>=14?1:0);
  for(let i=0;i<14;i++){const k=SLOT_ORDER[(start+i)%14];if(!W()[k])return k;}
  return null;
}
function normMenu(m){
  m=Object.assign({people:4,weeks:{},checked:{},extras:[],shopExtra:{},extrasGone:{}},m||{});
  m.prefs=Object.assign({veg:3,fish:2,skip:[],avoid:"",lightEve:false,varyMeat:false},m.prefs||{});
  m.weeks=Object.assign({},m.weeks);
  if(m.slots){ // older versions kept a single week
    const wk=m.weekStart||ymd(mondayOf(new Date()));
    if(Object.keys(m.slots).length&&!m.weeks[wk])m.weeks[wk]=m.slots;
  }
  if(!m.slots)m.slots={};
  if(m.items&&Object.keys(m.items).length&&!Object.keys(m.slots).length&&!Object.keys(m.weeks).length){ // oldest: one list + optional day
    for(const[id,n]of Object.entries(m.items)){
      let k=m.days&&m.days[id]?slotKey(m.days[id],"soir"):null;
      if(!k||m.slots[k])k=SLOT_ORDER.find(x=>!m.slots[x]);
      if(k)m.slots[k]={id,n:Number(n)||m.people};
    }
  }
  if(m.items&&Object.keys(m.slots).length&&!Object.keys(m.weeks).length)m.weeks[ymd(mondayOf(new Date()))]=m.slots;
  delete m.items;delete m.days;delete m.slots;delete m.weekStart;delete m.history;
  const oldest=ymd(addDays(mondayOf(new Date()),-371)); // one year of history
  for(const k of Object.keys(m.weeks)){
    const w=m.weeks[k];
    if(k<oldest||!w){delete m.weeks[k];continue;}
    const keys=Object.keys(w).filter(sk=>String(sk).indexOf("__")!==0);
    if(!keys.length)delete m.weeks[k];
  }
  if(typeof cmArmWeeks==="function")try{cmArmWeeks(m);}catch(e){}
  return m;
}
const GUESS=[
 [/(?:^|[^a-zà-ÿœ])(?:pile|ampoule|lessive|adoucissant|liquide vaisselle|pastille|éponge|eponge|essuie|sopalin|papier toilette|pq|mouchoir|sac poubelle|javel|nettoyant|détergent|detergent|savon|gel douche|shampo|dentifrice|brosse à dents|rasoir|déodorant|deodorant|coton|couche|lingette|aluminium|film|allumette|bougie|croquette|litière)/i,"Hygiène & maison"],
 [/(?:^|[^a-zà-ÿœ])(?:eau|jus|soda|coca|limonade|sirop|bière|biere|vin|champagne|cidre|café|cafe|thé|the |tisane|infusion|lait d'avoine|lait de soja)/i,"Boissons"],
 [/(?:^|[^a-zà-ÿœ])(?:poulet|bœuf|boeuf|porc|veau|agneau|lardon|jambon|saumon|thon|cabillaud|poisson|crevette|saucisse|steak|dinde|canard)/i,"Boucherie & poisson"],
 [/(?:^|[^a-zà-ÿœ])(?:lait|crème|creme|beurre|fromage|gruyère|gruyere|emmental|parmesan|mozza|cheddar|yaourt|œuf|oeuf|pâte brisée|pâte feuilletée|feta|chèvre)/i,"Crémerie"],
 [/(?:^|[^a-zà-ÿœ])(?:pain|baguette|brioche|tortilla)/i,"Boulangerie"],[/(?:^|[^a-zà-ÿœ])(?:surgel|glace|petits pois surg)/i,"Surgelés"],
 [/(?:^|[^a-zà-ÿœ])(?:oignon|ail|tomate|carotte|courgette|poivron|pomme|salade|citron|champignon|épinard|epinard|brocoli|potiron|courge|avocat|poireau|herbe|persil|ciboulette|basilic|banane|fruit|légume|legume|aubergine|patate|navet|chou|potimarron|butternut|citrouille|endive|fenouil|radis|betterave|échalote|gingembre|haricots verts|petits pois frais|concombre|melon|fraise|framboise|orange|clémentine|mangue|kiwi|raisin|coriandre|menthe|thym|romarin|laurier|cébette|ciboule)/i,"Fruits & légumes"]];
function shopResolveAisle(name, fallback){
  const k=norm(name);
  const learn=(menu&&menu.rayonLearn)||{};
  const hit=learn[k];
  if(hit&&RAYONS.includes(hit)) return hit;
  const g=GUESS.find(([re])=>re.test(" "+k)||re.test(k));
  if(g&&RAYONS.includes(g[1])) return g[1];
  if(fallback&&RAYONS.includes(fallback)) return fallback;
  return "Divers";
}
function shopFromLabel(f){
  if(f==null) return "";
  if(typeof f==="string") return f;
  const day=[f.day, f.moment].filter(Boolean).join(" ");
  const q=f.qt||(f.q!=null&&typeof fmt==="function"?fmt(f.q,f.u):"");
  return [f.name, day, q].filter(Boolean).join(" — ");
}
function shopFromJoin(from, sep){
  return (from||[]).map(shopFromLabel).filter(Boolean).join(sep||" · ");
}
function shopTagList(list, meta){
  const out=Array.isArray(list)?list: [];
  out.calculated=!!(meta&&meta.calculated);
  out.complete=!!(meta&&meta.complete);
  out.blocked=!!(meta&&meta.blocked);
  out.blockReason=(meta&&meta.reason)||"";
  out.recipesPending=!!(meta&&meta.recipesPending);
  out.weeksState=(meta&&meta.weeksState)||"";
  out.daysState=(meta&&meta.daysState)||"";
  return out;
}
function shoppingCloudMenuHydrated(){
  try{
    if(typeof cloudOn==="function"&&cloudOn()){
      const at=(typeof LS!=="undefined"&&LS.get)?Number(LS.get("cm_cloud_at",0)||0):0;
      const pontOk=(typeof mzShopPont!=="undefined"&&mzShopPont&&mzShopPont.cloudOk)||(typeof P!=="undefined"&&!!P.cloudOk);
      if(!(at>0)&&!pontOk) return false;
    }
  }catch(e){ return false; }
  return true;
}
function shoppingWeeksState(){
  if(!shoppingCloudMenuHydrated()) return { ready:false, state:"unhydrated" };
  if(!menu||menu.weeks==null||typeof menu.weeks!=="object") return { ready:false, state:"unhydrated" };
  return { ready:true, state:Object.keys(menu.weeks).length?"loaded":"empty" };
}
function shoppingDaysState(){
  if(!shoppingCloudMenuHydrated()) return { ready:false, state:"unhydrated" };
  if(!menu) return { ready:false, state:"unhydrated" };
  if(!Object.prototype.hasOwnProperty.call(menu,"shopDays")) return { ready:true, state:"defaults" };
  if(!Array.isArray(menu.shopDays)) return { ready:false, state:"unhydrated" };
  return { ready:true, state:menu.shopDays.length?"selected":"empty" };
}
function shoppingHoldReason(){
  if(typeof cmDemoRepas==="function"&&cmDemoRepas()) return "";
  if(menu&&menu.shopHold) return "shopHold";
  /* shopHold cloud à false : le verrou local mz_shop_hold ne doit pas geler
     la projection des repas déjà « En courses ». */
  try{ if(menu&&menu.shopHold===false) return ""; }catch(e){}
  try{ if(typeof localStorage!=="undefined"&&localStorage.getItem("mz_shop_hold")==="1") return "mz_shop_hold"; }catch(e){}
  return "";
}
function cmSlotOnShopList(s){
  if(!s||s.__removed) return false;
  if(s.lock) return true;
  const st=s.mealState;
  return st==="En courses"||st==="Courses faites";
}
// Résultat mémorisé : cette fonction est appelée des centaines de milliers de fois à l'ouverture de Courses (Maisonnée lente).
const _cmSdkCache=new Map();
function cmSlotDayKey(k,week){
  const day=k&&String(k).split("|")[0], i=DAYS.indexOf(day);
  if(i<0) return "";
  const w=week||curWeek, ck=w+"|"+i;
  let v=_cmSdkCache.get(ck);
  if(v!==undefined) return v;
  try{ v=ymd(addDays(parseYmd(w),i)); }catch(e){ return ""; }
  if(_cmSdkCache.size>3000)_cmSdkCache.clear();
  _cmSdkCache.set(ck,v);
  return v;
}
// Clés de semaine pouvant contenir le jour « key » (semaine + n jours = key, n de 0 à 6) : évite de balayer toutes les semaines.
function cmWeekKeysFor(key){
  const out=new Set();
  try{const d=parseYmd(key);for(let i=0;i<7;i++)out.add(ymd(addDays(d,-i)));}catch(e){}
  return out;
}
function shopSlotRecipeIds(sl){
  const ids=[];
  if(!sl) return ids;
  if(sl.id) ids.push(sl.id);
  if(sl.recipe_id && sl.recipe_id!==sl.id) ids.push(sl.recipe_id);
  if(sl.entree) ids.push(sl.entree);
  if(sl.dessert) ids.push(sl.dessert);
  return ids;
}
function shopSlotPeople(sl){
  const n=Number(sl&&sl.n);
  if(Number.isFinite(n)&&n>0) return n;
  const p=Number(menu&&menu.people);
  return Number.isFinite(p)&&p>0?p:4;
}
function shoppingRecipeReady(id){
  if(!id) return true;
  const r=recipes[id];
  if(!r) return false;
  if(!Array.isArray(r.ing)) return false;
  if(typeof recipeHasContent==="function"&&recipeHasContent(r)) return true;
  return false;
}
function shoppingRecipesPending(){
  try{
    const days=shoppingDaysState();
    if(!days.ready) return true;
    if(days.state==="empty") return false;
    const t0=new Date();
    const start=new Date(t0.getFullYear(),t0.getMonth(),t0.getDate());
    const shopKeys=days.state==="selected"?new Set(menu.shopDays||[]):null;
    if(shopKeys) for(const k of cmSentMealDates()) shopKeys.add(k);
    const defaultEnd=ymd(addDays(mondayOf(new Date()),6));
    const tStart=mondayOf(start);
    for(let i=0;i<SHOP_SPAN+7;i++){
      const d=addDays(tStart,i), key=ymd(d);
      if(shopKeys&&!shopKeys.has(key)) continue;
      if(!shopKeys&&days.state==="defaults"&&key>defaultEnd) continue;
      const wk=(menu.weeks||{})[ymd(mondayOf(d))];
      if(!wk) continue;
      const dn=DAYS[(d.getDay()+6)%7];
      for(const[m] of MEALS){
        const sl=wk[slotKey(dn,m)];
        if(!sl||!(typeof cmSlotOnShopList==="function"?cmSlotOnShopList(sl):sl.lock)) continue;
        const custom=Array.isArray(sl.ingCustom);
        for(const id of shopSlotRecipeIds(sl)){
          if(custom&&id===sl.id) continue;
          if(!shoppingRecipeReady(id)) return true;
        }
        if(!custom&&sl.id&&!shoppingRecipeReady(sl.id)) return true;
      }
    }
    for(const rid of Object.keys(menu.shopExtra||{})){
      if(!shoppingRecipeReady(rid)) return true;
    }
  }catch(e){ return true; }
  return false;
}

const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=s=>String(s||"").trim().toLowerCase();

let recipes={};
/* Corrections du foyer : rx(id) = la recette à LIRE (fiche, cuisson, courses). recipes[id] reste l'original : c'est lui qu'on modifie et synchronise. */
const cmCorr=CarnetCorrections.createStore({get:k=>LS.get(k,null),set:(k,v)=>{if(v===null){try{localStorage.removeItem(cmLsKey(k));}catch(e){}}else LS.set(k,v);}});
const rx=id=>cmCorr.effective(recipes[id],id);
let menu={people:4,weeks:{},checked:{},extras:[]};
let mode="loading", db=null, menuRef=null;
// page shown when the app opens: chosen in Réglages, or the last one used
const START_VIEWS=[["last","Dernière utilisée"],["menu","Aujourd'hui"],["week","Semaine"],["rec","Recettes"],["shop","Courses"],["wine","Vins"]];
let view=(()=>{const s=LS.get("cm_start","last");return s!=="last"&&START_VIEWS.some(x=>x[0]===s)?s:LS.get("cm_view","menu");})();
function renderStart(){const el=$("#startChips");if(!el)return;const s=LS.get("cm_start","last");
  el.innerHTML=START_VIEWS.map(([v,l])=>`<button type="button" class="chip" data-act="startView" data-v="${v}" aria-pressed="${s===v}">${l}</button>`).join("");}
// the chosen filters stay until you change them (kept on the phone, even if the app reloads)
let filter=Object.assign({q:"",cat:"Toutes",kind:"",quick:false,light:false,fav:false,theme:"",cats:[],kinds:[]},LS.get("cm_filter",{}));
let openId=null, confirmDel=null, ideaId=null, ideaIds=[], ideaSeen=[];
const IDEAS_N=5;
let ideaMode="sugg", favShown=10;

/* ---------- quantities ---------- */
/* days covered by the shopping list: upcoming days that have meals, chosen by the user */
const SHOP_SPAN=21;
function shopSlotListed(s){
  if(!s) return false;
  if(typeof cmSlotOnShopList==="function"&&cmSlotOnShopList(s)) return true;
  if(s.id||s.recipe_id) return true;
  if(recipes[s.id]||recipes[s.recipe_id]) return true;
  if(s.entree&&recipes[s.entree]) return true;
  if(s.dessert&&recipes[s.dessert]) return true;
  return Array.isArray(s.ingCustom)&&s.ingCustom.length>0;
}
function shopDaySlotsOnDate(wk,dn){
  return MEALS.map(([m])=>wk[slotKey(dn,m)]).filter(shopSlotListed);
}
function shopDayEntryForKey(key){
  if(!key||!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return null;
  const d=parseYmd(key);
  let wk=null, n=0, locked=0, dn="";
  const cand=cmWeekKeysFor(key);
  for(const [weekKey,slots] of Object.entries((menu&&menu.weeks)||{})){
    if(!cand.has(weekKey)) continue;
    for(const [sk,sl] of Object.entries(slots||{})){
      if(String(sk).indexOf("__")===0||!sl) continue;
      if(cmSlotDayKey(sk,weekKey)!==key) continue;
      if(!shopSlotListed(sl)) continue;
      if(!wk) wk=slots;
      if(!dn) dn=String(sk).split("|")[0]||"";
      n++;
      if(typeof cmSlotOnShopList==="function"?cmSlotOnShopList(sl):!!sl.lock) locked++;
    }
  }
  if(!n||!wk) return null;
  return {d,key:ymd(d),dn:dn||DAYS[(d.getDay()+6)%7],wk,n,locked};
}
/* Jours dans la fenêtre glissante + jours référencés (shopDays, repas envoyés) même hors fenêtre. */
function shopDatesExtended(){
  const map=new Map();
  for(const x of shopDates()) map.set(x.key,x);
  const extra=new Set();
  if(Array.isArray(menu.shopDays)) menu.shopDays.forEach(k=>extra.add(k));
  if(Array.isArray(menu.shopViewDays)) menu.shopViewDays.forEach(k=>extra.add(k));
  cmSentMealDates().forEach(k=>extra.add(k));
  for(const k of extra){
    if(map.has(k)) continue;
    const e=shopDayEntryForKey(k);
    if(e) map.set(k,e);
  }
  return [...map.values()].sort((a,b)=>a.key.localeCompare(b.key));
}
/* Un repas passé ne s'achète plus : au-delà de deux jours en arrière, il ne revient jamais dans la liste,
   même si un ancien état « En courses » ou verrouillé est resté (ou revenu) dans le menu. Le menu n'est pas modifié. */
function cmShopOldestDay(){const t=new Date();return ymd(addDays(new Date(t.getFullYear(),t.getMonth(),t.getDate()),-2));}
function cmDayHasOpenShopping(key){
  if(!key||key<cmShopOldestDay()) return false;
  const cand=cmWeekKeysFor(key);
  for(const [weekKey,slots] of Object.entries((menu&&menu.weeks)||{})){
    if(!cand.has(weekKey)) continue;
    for(const [sk,sl] of Object.entries(slots||{})){
      if(String(sk).indexOf("__")===0||!sl||sl.__removed) continue;
      if(cmSlotDayKey(sk,weekKey)!==key) continue;
      if(sl.mealState==="En courses") return true;
      if(sl.lock&&sl.mealState!=="Courses faites"&&sl.mealState!=="Terminé") return true;
    }
  }
  return false;
}
/* Jour encore présent sur la liste : repas « En courses » ou tournée ouverte — pas l'historique « Courses faites » verrouillé. */
function cmDayHasListableShopping(key){
  if(!key||key<cmShopOldestDay()) return false;
  if(cmDayHasOpenShopping(key)) return true;
  const cand=cmWeekKeysFor(key);
  for(const [weekKey,slots] of Object.entries((menu&&menu.weeks)||{})){
    if(!cand.has(weekKey)) continue;
    for(const [sk,sl] of Object.entries(slots||{})){
      if(String(sk).indexOf("__")===0||!sl||sl.__removed) continue;
      if(cmSlotDayKey(sk,weekKey)!==key) continue;
      if(sl.mealState==="En courses") return true;
    }
  }
  return false;
}
function cmShoppingRecipesReady(){
  return !shoppingRecipesPending();
}
function cmClearShopIngFreeze(){
  try{if(menu){delete menu.shopIngFrozenAt;delete menu.shopIngSnapN;delete menu.shopIngSnapSig;}}catch(e){}
}
function cmClearShopIngFreezeRecipe(id){
  if(!menu||!id) return;
  try{
    if(menu.shopIngSnapN) delete menu.shopIngSnapN[id];
    if(menu.shopIngSnapSig) delete menu.shopIngSnapSig[id];
    if(menu.shopIngSnapN&&!Object.keys(menu.shopIngSnapN).length&&menu.shopIngSnapSig&&!Object.keys(menu.shopIngSnapSig).length){
      delete menu.shopIngFrozenAt;delete menu.shopIngSnapN;delete menu.shopIngSnapSig;
    }
  }catch(e){}
}
function shopRecipeIngSig(r){
  if(!r||!Array.isArray(r.ing)) return "";
  return r.ing.map(i=>norm(i.n)+"\t"+String(i.q)+"\t"+String(i.u||"")).join("\n");
}
function cmFreezeShopRecipeIng(){
  if(!menu) return;
  menu.shopIngSnapN=menu.shopIngSnapN||{};
  menu.shopIngSnapSig=menu.shopIngSnapSig||{};
  for(const id of Object.keys(recipes||{})){
    if(!shoppingRecipeReady(id)) continue;
    menu.shopIngSnapN[id]=(recipes[id].ing||[]).length;
    menu.shopIngSnapSig[id]=shopRecipeIngSig(recipes[id]);
  }
  menu.shopIngFrozenAt=Date.now();
}
function recipeIngForShop(id){
  const r=rx(id);
  if(!r) return [];
  const ing=r.ing||[];
  if(r.corr&&r.corr.ingredients) return ing; /* correction voulue par le foyer : le gel ne doit pas l'écarter */
  if(!menu||!menu.shopIngFrozenAt) return ing;
  const snapN=menu.shopIngSnapN&&menu.shopIngSnapN[id];
  const snapSig=menu.shopIngSnapSig&&menu.shopIngSnapSig[id];
  if(typeof snapN!=="number"||!snapSig) return ing;
  const sig=shopRecipeIngSig(r);
  if(sig===snapSig) return ing;
  if(ing.length>snapN&&sig.indexOf(snapSig)===0) return ing.slice(0,snapN);
  return ing;
}
/* Règle partagée : jours avec courses ouvertes ∪ défaut semaine courante ; pas de jour mort hors liste. */
function cmReconcileShoppingDays(opts){
  const dry=!!(opts&&opts.dry);
  const allowPush=!(opts&&opts.noPush);
  /* shopDays=null : menu cloud pas encore hydraté — ne pas fabriquer une liste vide. */
  if(menu&&Object.prototype.hasOwnProperty.call(menu,"shopDays")&&!Array.isArray(menu.shopDays)) return false;
  const open=new Set();
  for(const [wk,slots] of Object.entries((menu&&menu.weeks)||{})){
    for(const [sk,sl] of Object.entries(slots||{})){
      if(String(sk).indexOf("__")===0||!sl) continue;
      const key=cmSlotDayKey(sk,wk);
      if(key&&cmDayHasOpenShopping(key)) open.add(key);
    }
  }
  for(const k of (Array.isArray(menu.shopDays)?menu.shopDays:[])) if(cmDayHasListableShopping(k)) open.add(k);
  for(const k of cmSentMealDates()) if(cmDayHasListableShopping(k)) open.add(k);
  let next;
  if(open.size) next=[...open].sort();
  else {
    next=defaultShopKeys(shopDates()).slice();
    if(!next.length) next=defaultShopKeys(shopDatesExtended()).slice();
    const allKeys=new Set(shopDatesExtended().map(x=>x.key));
    next=next.filter(k=>allKeys.has(k));
  }
  const ser=a=>JSON.stringify(a||[]);
  const prevD=ser(menu.shopDays), prevV=ser(menu.shopViewDays);
  menu.shopDays=next.slice();
  const allKeys=new Set(shopDatesExtended().map(x=>x.key));
  let view=(Array.isArray(menu.shopViewDays)?menu.shopViewDays:[]).filter(k=>next.includes(k)&&(allKeys.has(k)||shopDayEntryForKey(k)));
  if(!view.length) view=next.slice();
  menu.shopViewDays=view.slice();
  const changed=prevD!==ser(menu.shopDays)||prevV!==ser(menu.shopViewDays);
  if(changed) cmClearShopIngFreeze();
  if(changed&&!dry&&allowPush){
    try{cmStoreMenuRaw(menu);}catch(e){}
    if(typeof scheduleSync==="function") scheduleSync();
    if(typeof cloudSoon==="function") cloudSoon();
  }
  return changed;
}
function shopDates(){
  const t=new Date(),today0=new Date(t.getFullYear(),t.getMonth(),t.getDate());
  const t0=mondayOf(today0);
  const span=SHOP_SPAN+Math.max(0,Math.round((today0-t0)/86400000));
  const out=[];
  for(let i=0;i<span;i++){const d=addDays(t0,i),wk=(menu.weeks||{})[ymd(mondayOf(d))];if(!wk)continue;
    const dn=DAYS[(d.getDay()+6)%7],sl=shopDaySlotsOnDate(wk,dn);
    if(sl.length)out.push({d,key:ymd(d),dn,wk,n:sl.length,locked:sl.filter(s=>typeof cmSlotOnShopList==="function"?cmSlotOnShopList(s):!!s.lock).length});}
  return out;
}
function defaultShopKeys(all){const end=ymd(addDays(mondayOf(new Date()),6));return all.filter(x=>x.key<=end).map(x=>x.key);}
// V9: an explicitly sent meal must be included in the calculation window.
// The visual day filter (shopViewDays) remains independent.
function cmEnsureShoppingDay(k){
  const key=typeof cmSlotDayKey==="function"?cmSlotDayKey(k):"";
  if(!key)return;
  const keys=Array.isArray(menu.shopDays)?menu.shopDays.slice():defaultShopKeys(shopDates());
  if(!keys.includes(key))menu.shopDays=[...keys,key].sort();
}
function cmSentMealDates(){
  const out=[];
  for(const [wk,slots] of Object.entries((menu&&menu.weeks)||{})){
    for(const k of Object.keys(slots||{})){
      if(String(k).indexOf("__")===0) continue;
      if(!cmSlotOnShopList(slots[k])) continue;
      const key=cmSlotDayKey(k,wk);
      if(key) out.push(key);
    }
  }
  return [...new Set(out)];
}
function cmShopIncludeWeek(week){
  const w=week||curWeek;
  const wk=(menu.weeks||{})[w]||{};
  const add=cmSentMealDates();
  const order=typeof SLOT_ORDER!=="undefined"?SLOT_ORDER:DAYS.flatMap(d=>MEALS.map(([m])=>d+"|"+m));
  for(const k of order){
    if(!cmSlotOnShopList(wk[k])) continue;
    const key=cmSlotDayKey(k,w);
    if(key && !add.includes(key)) add.push(key);
  }
  const drop=new Set();
  for(let i=0;i<7;i++){
    const key=ymd(addDays(parseYmd(w),i));
    if(!add.includes(key)) drop.add(key);
  }
  const cur=Array.isArray(menu.shopDays)?menu.shopDays.slice():[];
  menu.shopDays=[...new Set([...cur.filter(k=>!drop.has(k)),...add])].sort();
  return menu.shopDays.slice();
}
function selectedShopDates(){
  const all=shopDatesExtended();
  const keys=new Set(Array.isArray(menu.shopDays)?menu.shopDays:defaultShopKeys(shopDates()));
  for(const k of cmSentMealDates()) if(typeof cmDayHasListableShopping==="function"?cmDayHasListableShopping(k):true) keys.add(k);
  const oldest=cmShopOldestDay();
  return all.filter(x=>keys.has(x.key)&&x.key>=oldest);
}
// V9.1 : les jours affichés sont indépendants des jours servant au calcul des courses.
function visibleShopDates(){
  const all=shopDatesExtended();
  const keys=Array.isArray(menu.shopViewDays)?menu.shopViewDays:defaultShopKeys(shopDates());
  return all.filter(x=>keys.includes(x.key));
}
function setVisibleShopDays(keys){
  menu.shopViewDays=[...new Set(keys)];
  render();saveMenu();
}

const dayShort=x=>x.dn.slice(0,3)+". "+x.d.getDate();
/* "j'en ai déjà": hidden from the list until the last chosen shopping day has passed */
function isHave(i){
  if(!i||!i.key)return false;
  /* shopping_items.have_until (parent) prime ; menu.have = fallback anciens clients / miroir. */
  try{
    if(window.parent&&window.parent!==window&&typeof window.parent.mzShopHaveForCarnetKey==="function"){
      const cloud=window.parent.mzShopHaveForCarnetKey(i.key);
      if(cloud===true)return true;
      if(cloud===false)return false;
    }
  }catch(e){}
  const v=(menu.have||{})[i.key];
  return !!v&&v>=ymd(new Date());
}
function haveUntil(){const s=selectedShopDates();return s.length?s[s.length-1].key:ymd(new Date());}
// Portion choisie pour un repas : aucune multiplication automatique liée à la catégorie.
function platsLine(r,p,id){const d=dishOf(r);if(!d)return"";const k=platsFor(r,p);
  return`<span class="plats"><span>— ${k} ${k>1?d.many:d.one}</span><span class="ctl"><button class="step sm" data-act="vplat" data-id="${esc(id)}" data-d="-1" ${k<=1?"disabled":""} aria-label="Un plat de moins">−</button><button class="step sm" data-act="vplat" data-id="${esc(id)}" data-d="1" aria-label="Un plat de plus">+</button></span></span>`;}
/* ---------- a meal changed after its shopping was done: postpone it, keep its ingredients to use first, or cook something with them ---------- */
let bumpCtx=null;
function mealBought(w,k){const s=((menu.weeks||{})[w]||{})[k];return !!(s&&recipes[s.id]&&typeof cmShopBought==="function"&&cmShopBought(s));}
function bumpDo(c,v){const s=menu.weeks[c.w][c.k],r=rx(s.id);
  if(v==="later"){const nw=ymd(addDays(parseYmd(c.w),7));menu.weeks[nw]=menu.weeks[nw]||{};const wk=menu.weeks[nw];
    const order=[c.k,...SLOT_ORDER.filter(x=>x!==c.k)],dest=order.find(x=>!wk[x]||!recipes[wk[x].id]);
    if(dest){wk[dest]={id:s.id,n:s.n};toast(`« ${r.name} » reporté à ${slotLabel(dest)} (semaine prochaine)`);}else toast("La semaine prochaine est complète : plat non reporté");}
  if(v==="first"){menu.useFirst=[...(menu.useFirst||[]),{id:"u"+Date.now().toString(36),name:r.name,ing:(r.ing||[]).filter(i=>!/sel|poivre|huile|eau\b/i.test(i.n)).map(i=>i.n).slice(0,12),at:ymd(new Date())}];toast("Ingrédients notés sur Aujourd'hui : à consommer vite ou à congeler");}
  if(v==="fridge"){$("#frIn").value=(r.ing||[]).filter(i=>!PANTRY.test(i.n)).map(i=>i.n).slice(0,6).join(", ");view="rec";render();$("#frRecBox").open=true;runFridge();setTimeout(()=>$("#frRecBox").scrollIntoView({behavior:"smooth",block:"start"}),100);saveMenu();return;}
  saveMenu();const btn=document.createElement("button");btn.dataset.act="shopSwap";btn.dataset.w=c.w;btn.dataset.k=c.k;btn.dataset.go="1";btn.hidden=true;document.body.appendChild(btn);btn.click();btn.remove();}
function useFirstHtml(){const l=menu.useFirst||[];if(!l.length)return"";
  return`<div class="use-first"><span class="label">🧊 À consommer en priorité (ou à congeler)</span>${l.map(x=>`<div class="row" style="justify-content:space-between;flex-wrap:nowrap;gap:8px"><span style="font-size:14px"><b>${esc(x.ing.join(", "))}</b><br><small class="muted">achetés pour ${esc(x.name)}</small></span><button type="button" class="btn ghost" data-act="useFirstDone" data-id="${x.id}">✓ Fait</button></div>`).join("")}</div>`;}
function shopping(all,opts){
  try{
    if(!(opts&&opts.skipReconcile)&&typeof cmReconcileShoppingDays==="function"){
      cmReconcileShoppingDays({ dry: !(opts&&opts.persistDays) });
    }
  }catch(e){}
  const weeks=shoppingWeeksState();
  const days=shoppingDaysState();
  const tag=(list,meta)=>shopTagList(list,Object.assign({ weeksState:weeks.state, daysState:days.state },meta));
  if(!shoppingCloudMenuHydrated()) return tag([], { calculated:false, complete:false, blocked:true, reason:"cloud" });
  if(!weeks.ready) return tag([], { calculated:false, complete:false, blocked:true, reason:"weeks" });
  if(!days.ready) return tag([], { calculated:false, complete:false, blocked:true, reason:"shopDays" });
  const hold=shoppingHoldReason();
  if(hold) return tag([], { calculated:false, complete:false, blocked:true, reason:hold });
  const recipesPending=shoppingRecipesPending();
  if(recipesPending) return tag([], { calculated:false, complete:false, blocked:true, reason:"recipes", recipesPending:true });
  const settleOn=!(opts&&opts.settle===false);
  const acc={};
  const doneQty={};
  const pushFrom=(row,contrib)=>{
    row.from=row.from||[];
    const id=String(contrib.week||"")+"|"+String(contrib.slot||"")+"|"+String(contrib.recipeId||contrib.name||"");
    if(row.from.some(f=>f&&(f._id===id||(typeof f==="string"&&f===contrib.name)))) return;
    contrib._id=id;
    row.from.push(contrib);
  };
  const add=(rid,n,when,role,skip,freshKey,done,slot,ctx)=>{
    const r=rx(rid); if(!r)return;
    for(const i of recipeIngForShop(rid)){
      if(!i.n)continue;
      // Same scale as the meal sheet: people × portionMultiplier (Normales / Généreuses).
      let[q,u]=mealIngredientBase(r,i,n,slot);
      if((u==="pièce"||u==="")&&q>=1)q=Math.round(q+0.25); // une pièce s'achète entière, repas par repas : le total égale la somme des pastilles
      const baseKey=norm(i.n)+"|"+u;
      const key=freshKey?baseKey+"|nouvelle-preparation:"+freshKey:baseKey;
      if(skip&&(skip.includes(baseKey)||i.from&&skip.includes(i.from)))continue; // left out of this meal's shopping (chosen in Maisonnée › Repas)
      if(!acc[key])acc[key]={key,n:i.n.trim(),u,q:0,r:shopResolveAisle(i.n,i.r||"Divers"),from:[]};
      acc[key].q+=q;
      if(done)doneQty[key]=(doneQty[key]||0)+q;
      else pushFrom(acc[key],{
        week:ctx&&ctx.week||"", slot:ctx&&ctx.slot||"", recipeId:rid, name:r.name,
        day:ctx&&ctx.day||"", date:ctx&&ctx.date||"", moment:ctx&&ctx.moment||"",
        when:when||"", q, u, qt:typeof fmt==="function"?fmt(q,u):""
      });
    }
  };
  // Only locked meals go to the shopping list: unlocking a meal takes its ingredients off.
  // A bought meal stays in the sum, then its own quantity is removed, so a shared ingredient keeps the other meal's share.
  // Cooking the meal (Terminé) does not remove anything unless it was already bought.
  // Only the days chosen at the top of the shopping list count.
  for(const x of selectedShopDates())for(const[m]of MEALS){
    const sl=x.wk[slotKey(x.dn,m)]; if(!sl||!(typeof cmSlotOnShopList==="function"?cmSlotOnShopList(sl):sl.lock))continue;
    const rid=sl.id||sl.recipe_id;
    const hasRecipe=!!(rid&&recipes[rid]), hasSide=!!(sl.entree||sl.dessert), hasCustom=Array.isArray(sl.ingCustom)&&sl.ingCustom.length>0;
    if(!hasRecipe&&!hasSide&&!hasCustom)continue;
    const people=shopSlotPeople(sl);
    const done=sl.mealState==="Courses faites"||!!sl.shopBought;
    const when=x.dn+" "+x.d.getDate()+" "+m;
    const sk=Array.isArray(sl.noIng)?sl.noIng:null;
    const ctx={ week:ymd(mondayOf(x.d)), slot:slotKey(x.dn,m), day:x.dn, date:x.key, moment:m };
    if(hasCustom){
      for(const i of sl.ingCustom){if(!i.n||sk&&sk.includes(i.key))continue;
        const match=String(mealCustomQuantity(i.qt,sl)).trim().match(/^([\d.,\/ ]+)\s*(.*)$/);
        const raw=match?match[1].trim():"",unit=(match?match[2].trim():"").replace(/^pi[eè]ces?$/i,"")||"pièce"; // « 4 » = 4 pièces, comme dans la recette
        const [q,u]=toBase(raw,unit),key=norm(i.n)+"|"+u+(sl.freshShopKey?"|nouvelle-preparation:"+sl.freshShopKey:"");
        if(!acc[key])acc[key]={key,n:i.n.trim(),u,q:0,r:shopResolveAisle(i.n,"Divers"),from:[]};
        acc[key].q+=q;
        if(done)doneQty[key]=(doneQty[key]||0)+q;
        else if(hasRecipe) pushFrom(acc[key],{
          week:ctx.week, slot:ctx.slot, recipeId:rid, name:recipes[rid].name,
          day:ctx.day, date:ctx.date, moment:ctx.moment, when, q, u, qt:typeof fmt==="function"?fmt(q,u):""
        });
      }
    }else{
      if(hasRecipe)add(rid,people,when,"main",sk,sl.freshShopKey,done,sl,ctx);
      if(sl.entree)add(sl.entree,people,when,"entree",sk,sl.freshShopKey,done,sl,ctx);
      if(sl.dessert)add(sl.dessert,people,when,"dessert",sk,sl.freshShopKey,done,sl,ctx);
    }
  }
  for(const[rid,n]of Object.entries(menu.shopExtra||{}))if(!validatedUses(rid).length)add(rid,n,"hors menu","main",null,null,false,null,{});
  for(const i of Object.values(acc)) if(doneQty[i.key]) i.q=Math.max(0,i.q-doneQty[i.key]);
  // V4 : une coche correspond à une quantité achetée, jamais à une quantité future.
  // Le recalcul est centralisé : il fonctionne également après une synchronisation
  // depuis un autre appareil ou une modification de recette.
  const nowDay=ymd(new Date());
  const live=Object.values(acc).filter(i=>i.q>0.0001);
  let changed=false;
  if(settleOn){
    const settled=settleCheckedGrowth(menu,live,nowDay,haveUntil());
    menu.checked=settled.checked;menu.checkedQty=settled.checkedQty;menu.bought=settled.bought;
    changed=settled.changed;
    if(changed){
      // Ne pas réentrer dans render() depuis shopping().
      try{cmStoreMenuRaw(menu);}catch(e){}
      if(typeof scheduleSync==="function")scheduleSync();
      if(typeof cloudSoon==="function")cloudSoon();
    }
  }
  const today=ymd(new Date()), bt=menu.bought||{};
  const list=Object.values(acc).map(i=>{const b=bt[i.key];if(b&&b.until>=today)i.q=Math.max(0,i.q-b.q);return i;})
    .filter(i=>i.q>0.0001);
  const visible=all?list:list.filter(i=>!isHave(i));
  if(!menu.shopIngFrozenAt) cmFreezeShopRecipeIng();
  return tag(visible, { calculated:true, complete:true, blocked:false, reason:"", recipesPending:false });
}
function shopCaptureProjection(){
  const empty={ ok:false, items:[], calculated:false, complete:false, blocked:true, recipesPending:false, hold:"", cloudOk:null, reason:"not_ready" };
  if(typeof shopping!=="function") return empty;
  let list;
  try{ list=shopping(true,{settle:false}); }
  catch(e){ return Object.assign({},empty,{reason:"error"}); }
  const hold=typeof shoppingHoldReason==="function"?shoppingHoldReason():"";
  let demo=false;
  try{ demo=typeof cmDemoRepas==="function"&&cmDemoRepas(); }catch(e){}
  let cloudOk=null, requireCloud=false;
  try{
    if(!demo&&typeof cloudOn==="function"&&cloudOn()){
      requireCloud=true;
      if(typeof mzShopPont!=="undefined"&&mzShopPont) cloudOk=!!mzShopPont.cloudOk;
      else if(typeof P!=="undefined"&&P) cloudOk=!!P.cloudOk;
    }
  }catch(e){}
  const blocked=!!(list&&list.blocked);
  const complete=!!(list&&list.complete);
  const calculated=!(list&&list.calculated===false);
  const recipesPending=!!(list&&list.recipesPending);
  const ok=complete&&calculated&&!blocked&&!recipesPending&&!hold;
  const items=ok&&Array.isArray(list)?list.map(i=>({key:i.key,n:i.n,q:i.q,u:i.u,qt:typeof fmt==="function"?fmt(i.q,i.u):""})): [];
  return { ok, items, calculated, complete, blocked, recipesPending, hold, cloudOk, requireCloud, reason:(list&&list.blockReason)||hold||"" };
}
function shopAnnounceLockedDiff(before){
  const after=shopCaptureProjection();
  if(typeof shopUxSentState==="function"){
    const phase=shopUxSentState({locked:true,complete:after.complete,calculated:after.calculated,blocked:after.blocked,recipesPending:after.recipesPending,hold:after.hold,cloudOk:after.cloudOk,requireCloud:after.requireCloud});
    if(phase==="pending") return "Repas enregistré, mais les Courses n'ont pas pu être actualisées pour le moment.";
  }
  if(!before||!before.ok||!after.ok) return "L'actualisation des Courses n'a pas pu être confirmée pour le moment.";
  if(typeof shopDiffFromLists!=="function"||typeof shopDiffMessage!=="function") return "Courses actualisées.";
  return shopDiffMessage(shopDiffFromLists(before.items, after.items));
}

/* V9.5 — diagnostic non destructif des doublons possibles.
   Ne fusionne jamais des articles, ne modifie ni quantités ni achats. */
function shoppingDuplicateWarnings(){
  const items=shopping(true), groups=new Map();
  const similar=n=>norm(n).normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[’']/g,"'").replace(/\s+/g," ").replace(/s\b/g,"").trim();
  for(const i of items){
    const key=similar(i.n)+"|"+i.u;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
  }
  return [...groups.values()].filter(g=>g.length>1)
    .map(g=>g.map(i=>i.n+(i.u?" ("+i.u+")":"")));
}
/* ---------- storage (on this phone) ---------- */
function cmMenuIdbPut(m){
  try{
    const req=indexedDB.open("cm-menu-idb-v1",1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("kv"))req.result.createObjectStore("kv");};
    req.onsuccess=()=>{try{const tx=req.result.transaction("kv","readwrite");tx.objectStore("kv").put({at:Date.now(),menu:m},"menu");}catch(e){}};
  }catch(e){}
}
function cmMenuIdbHydrate(){
  return new Promise(ok=>{
    try{
      const req=indexedDB.open("cm-menu-idb-v1",1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("kv"))req.result.createObjectStore("kv");};
      req.onerror=()=>ok();
      req.onsuccess=()=>{
        try{
          const tx=req.result.transaction("kv","readonly");
          const g=tx.objectStore("kv").get("menu");
          g.onerror=()=>ok();
          g.onsuccess=()=>{
            const row=g.result;
            if(typeof cmAllowLocalWeekHydrate==="function"&&!cmAllowLocalWeekHydrate()){ok();return;}
            if(row&&row.menu&&row.menu.weeks&&typeof mergeWeeksPreferFuller==="function"){
              const localW=(menu&&menu.weeks)||{};
              const merged=mergeWeeksPreferFuller(localW,row.menu.weeks);
              if(J(merged)!==J(localW)){
                menu=normMenu(Object.assign({},menu,{weeks:merged}));
                try{cmStoreMenuRaw(menu);}catch(e){}
              }
            }
            ok();
          };
        }catch(e){ok();}
      };
    }catch(e){ok();}
  });
}
function markShopEdit(){LS.set("cm_shop_edit",Date.now()+90e3);}
const CM_MENU_MAP_TOUCH_KEY="cm_menu_map_touch";
const CM_MENU_MAP_TOUCH_MS=9e4;
function touchMenuMapKey(field,key,active){if(!field||!key)return;const m=LS.get(CM_MENU_MAP_TOUCH_KEY,{});m[String(field)+":"+String(key)]={at:Date.now(),active:!!active};LS.set(CM_MENU_MAP_TOUCH_KEY,m);markShopEdit();}
function menuMapTouchSnap(){return LS.get(CM_MENU_MAP_TOUCH_KEY,{})||{};}
function saveMenu(){
  if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier()){
    mzCloudFirst.refuse();
    return {ok:false,reason:"cloud_first"};
  }
  try{cmStoreMenuRaw(menu);}
  catch(e){
    try{["cm_base","cm_rph_orig"].forEach(k=>localStorage.removeItem(cmLsKey(k)));cmStoreMenuRaw(menu);}
    catch(x){toast("Mémoire du téléphone pleine : la semaine n'est pas enregistrée sur ce téléphone");return {ok:false,reason:"storage"};}}
  try{cmMenuIdbPut(menu);}catch(e){}
  LS.set("cm_menu_at",Date.now());
  LS.set("cm_local_edit",Date.now()+90e3);
  LS.set("cm_cloud_dirty",true);
  if(typeof cmCloudTellParent==="function")cmCloudTellParent();
  scheduleSync();
  const cloudQ=(typeof cloudOn==="function"&&cloudOn())?"queued":"offline";
  if(typeof cloudSoon==="function")cloudSoon();
  if(typeof scheduleGoogleMeals==="function")scheduleGoogleMeals();
  return {ok:true,local:true,cloud:cloudQ};
}

function ensureDemoRepasData(){
  if(!cmDemoRepas()||LS.get("cm_demo_seeded_v4",false))return;
  const w=ymd(mondayOf(new Date())),w2=ymd(addDays(mondayOf(new Date()),7)),until=ymd(addDays(new Date(),90));
  const demoRecipes={
    "demo-carbonara":{name:"[Démo] Carbonara",cat:"Plat",serves:4,ing:[{n:"Spaghetti",q:400,u:"g",r:"Épicerie"},{n:"Lardons",q:150,u:"g",r:"Boucherie & poisson"},{n:"Œufs",q:4,u:"pièce",r:"Crémerie"},{n:"Parmesan",q:80,u:"g",r:"Crémerie"}],steps:"Mélanger pâtes et sauce."},
    "demo-bolognaise":{name:"[Démo] Bolognaise",cat:"Plat",serves:4,ing:[{n:"Spaghetti",q:400,u:"g",r:"Épicerie"},{n:"Bœuf haché",q:400,u:"g",r:"Boucherie & poisson"},{n:"Tomates",q:400,u:"g",r:"Fruits & légumes"},{n:"Oignons",q:1,u:"pièce",r:"Fruits & légumes"}],steps:"Mijoter la sauce."},
    "demo-salade":{name:"[Démo] Salade",cat:"Entrée",serves:4,ing:[{n:"Oignons",q:1,u:"pièce",r:"Fruits & légumes"},{n:"Laitue",q:1,u:"pièce",r:"Fruits & légumes"}],steps:"Assaisonner."},
    "demo-lasagnes":{name:"[Démo] Lasagnes",cat:"Plat",serves:4,ing:[{n:"pâtes",q:500,u:"g",r:"Épicerie"},{n:"bœuf",q:400,u:"g",r:"Boucherie & poisson"}],steps:"Étaler, cuire 35 min au four."},
    "demo-poulet":{name:"[Démo] Poulet rôti",cat:"Plat",serves:4,ing:[{n:"poulet",q:1,u:"pièce",r:"Boucherie & poisson"},{n:"pommes de terre",q:800,u:"g",r:"Fruits & légumes"}],steps:"Enfourner 1 h."},
    "demo-riz":{name:"[Démo] Riz sauté",cat:"Végé",serves:4,ing:[{n:"riz",q:300,u:"g",r:"Épicerie"},{n:"oignon",q:1,u:"pièce",r:"Fruits & légumes"}],steps:"Sauter au wok."}
  };
  LS.set("cm_recipes",demoRecipes);
  LS.set("cm_menu",normMenu({people:4,
    weeks:{[w]:{
      "Mardi|midi":{id:"demo-carbonara",n:2,lock:false,label:"[Démo] Carbonara"},
      "Jeudi|midi":{id:"demo-salade",n:4,lock:true,keep:true,mealState:"En courses",label:"[Démo] Salade"},
      "Vendredi|soir":{id:"demo-poulet",n:4,label:"[Démo] Poulet rôti"},
      "Samedi|midi":{id:"demo-riz",n:4,lock:true,shopBought:true,mealState:"Courses faites",label:"[Démo] Riz sauté"}
    }, [w2]:{"Mardi|soir":{id:"demo-poulet",n:4,lock:true,label:"[Démo] Poulet rôti"}}},
    extras:[{t:"Citron",q:"",u:""}],
    bought:{"pâtes|g":{q:500,until},"laitue|pièce":{q:1,until}}}));
  LS.set("cm_week",w);
  LS.set("cm_demo_seeded_v4",true);
}
function recipeNameKey(n){
  return String(n||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}
function rempointMenuSlots(fromId,toId,label,fromWeek){
  if(!fromId||!toId||fromId===toId||!menu||!menu.weeks)return 0;
  const floor=fromWeek||(typeof mondayOf==="function"?ymd(mondayOf(new Date())):"");
  let n=0;
  for(const [wk,w] of Object.entries(menu.weeks)){
    if(floor&&wk<floor)continue;
    for(const s of Object.values(w||{})){
      if(!s||s.__removed||s.id!==fromId)continue;
      s.id=toId;
      if(label)s.label=label;
      s.edAt=Date.now();
      n++;
    }
  }
  if(n)saveMenu();
  return n;
}
function collapseDuplicateRecipes(){
  if(typeof cmDemoRepas==="function"&&cmDemoRepas())return false;
  const groups=new Map();
  for(const [id,r] of Object.entries(recipes||{})){
    if(!r||!r.name)continue;
    const k=recipeNameKey(r.name);
    if(!k)continue;
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(id);
  }
  let changed=false;
  const floor=typeof mondayOf==="function"?ymd(mondayOf(new Date())):"";
  for(const ids of groups.values()){
    if(ids.length<2)continue;
    const published=ids.filter(id=>recipes[id]&&recipes[id].cloudAuthor);
    if(published.length>=2)continue;
    ids.sort((a,b)=>{
      const A=recipes[a],B=recipes[b];
      const cA=(typeof recipeHasContent==="function"&&recipeHasContent(A))?1:0;
      const cB=(typeof recipeHasContent==="function"&&recipeHasContent(B))?1:0;
      if(cB!==cA)return cB-cA;
      const tA=Date.parse(A.updatedAt||A.createdAt||0)||0,tB=Date.parse(B.updatedAt||B.createdAt||0)||0;
      return tB-tA;
    });
    const keep=ids[0];
    for(const drop of ids.slice(1)){
      if(recipes[drop]&&recipes[drop].cloudAuthor&&keep!==drop)continue;
      rempointMenuSlots(drop,keep,recipes[keep].name,floor);
      const src=recipes[drop]&&recipes[drop].variantOf;
      if(src&&src!==keep)rempointMenuSlots(src,keep,recipes[keep].name,floor);
      delete recipes[drop];
      try{const H=LS.get("cm_cloudhash",{});if(H){delete H[drop];LS.set("cm_cloudhash",H);}}catch(e){}
      changed=true;
    }
  }
  if(changed){
    LS.set("cm_recipes",recipes);
    if(typeof cloudNow==="function")cloudNow();
  }
  return changed;
}
function saveRecipe(id,data){recipes[id]=data;if(typeof cmClearShopIngFreezeRecipe==="function")cmClearShopIngFreezeRecipe(id);LS.set("cm_recipes",recipes);render();scheduleSync();if(typeof cloudNow==="function")cloudNow();else if(typeof cloudSoon==="function")cloudSoon();}
async function saveRecipeAndPush(id,data){
  saveRecipe(id,data);
  if(typeof cloudPush==="function")try{await cloudPush();}catch(e){}
}
function removeRecipe(id){cloudDeleted(id);for(const wk of Object.values(menu.weeks||{}))for(const[k,sl]of Object.entries(wk||{})){if(!sl)continue;if(sl.id===id)delete wk[k];else{if(sl.entree===id)delete sl.entree;if(sl.dessert===id)delete sl.dessert;}}saveMenu();delete recipes[id];LS.set("cm_recipes",recipes);render();scheduleSync();}

