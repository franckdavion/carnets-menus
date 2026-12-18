"use strict";
/* Maisonnée › Repas : proposer, voir et modifier la semaine de repas avec le moteur du Carnet de menus.
   Le Carnet (page ../) est chargé en arrière-plan dans un cadre invisible : ses règles, ses recettes,
   ses réglages et le carnet commun du foyer sont utilisés tels quels. Toute modification passe par lui,
   il l'enregistre dans le carnet commun et le pont (pont.js) la reporte dans Maisonnée (repas et courses). */

const CK = { frame: null, ready: false, shopLive: false, shopSynced: false, shopSyncErr: "", shopSyncT0: 0, shopCloudSettled: "", shopCloudPhase: "", shopCloudBusy: false, shopCloudBusyGen: 0, shopCloudOp: 0, shopGen: 0, err: "", busy: false, waiters: [], startedAt: 0 };
const MZ_SHOP_CLOUD_READY_MS = 15000;
const MZ_SHOP_CLOUD_SYNC_RACE_MS = 30000;
const MZ_SHOP_AUTH_POLL_MS = 100;
const MZ_SHOP_CLOUD_POLL_MS = 60;
const MZ_CARNET_READY_TICK_MS = 100;
const MZ_CARNET_READY_FIRST_TICK_MS = 80;
const MZ_CARNET_AUTH_CACHE_MS = 8000;
window.CK = CK;
function repasDemoMode() { try { return sessionStorage.getItem("cm_demo_repas") === "1" || new URLSearchParams(location.search).get("demo") === "repas"; } catch (_) { return false; } }
function mzIsCloud() { return typeof mzMode === "function" && mzMode() === "cloud"; }
/** Carnet embarqué : démo repas ou foyer cloud avec session prête. */
function mzCarnetEmbedAllowed() {
  if (repasDemoMode()) return true;
  return typeof mzCloudActive === "function" && mzCloudActive()
    && typeof screen !== "undefined" && screen === "app";
}
window.mzCarnetEmbedAllowed = mzCarnetEmbedAllowed;
window.mzCarnetSeedOwner = mzCarnetSeedOwner;
const cev = code => CK.frame.contentWindow.eval(code);          // lire / appeler dans le Carnet
const cj = code => JSON.parse(cev(`JSON.stringify(${code})`));  // copie simple de ses données
let rWeek = mondayOf(today()), rPick = null;                     // semaine affichée, recherche de recette
// Lu par le Carnet caché (pont.js, carnet-cloud.js) : sync active sur accueil + repas + courses
Object.defineProperty(window, "mzRepasActive", { get: () => screen === "app" });
function mzCarnetShopTodo() {
  if (!CK.ready || !CK.shopLive) return null;
  try {
    return cj(`(()=>{let n=0;try{for(const i of shopping())if(i&&i.n&&!menu.checked[i.key])n++;}catch(e){}for(const x of menu.extras||[])if(x&&x.t&&!x.done)n++;return n;})()`);
  } catch (_) { return null; }
}
function mzShopTodoCount() {
  if (typeof cxTodoCount === "function") {
    const n = cxTodoCount();
    if (n != null) return n;
  }
  if (typeof isLinked === "function" && isLinked()) {
    /* S.shop seul ignore la projection affichée sur Courses : ne pas l’utiliser ici. */
    return null;
  }
  if (mzIsCloud() && typeof mzShopHydrated !== "undefined" && !mzShopHydrated) return null;
  return Array.isArray(S.shop) ? S.shop.filter(x => x && !x.done).length : 0;
}
window.mzCarnetShopTodo = mzCarnetShopTodo;
window.mzShopTodoCount = mzShopTodoCount;

function mzCarnetSeedOwner() {
  if (!CK.frame || !CK.ready) return;
  try {
    const owner = typeof S !== "undefined" && S.hh && S.hh.carnet_user;
    if (owner) cev("cloud.owner=" + JSON.stringify(owner));
  } catch (_) {}
}
function mzReadCarnetCloudAt() {
  if (!CK.frame || !CK.ready) return 0;
  try {
    return Number(cj(`Number((typeof LS!=="undefined"&&LS.get)?LS.get("cm_cloud_at",0):0)`)) || 0;
  } catch (_) { return 0; }
}
function mzShopMarkBoot(key) {
  if (!CK.startedAt) return;
  if (!CK.bootMs) CK.bootMs = { t0: CK.startedAt };
  CK.bootMs[key] = Date.now() - CK.bootMs.t0;
}
/** Initialisation cloud iframe (cloudInit + attente cloudOn). */
function mzShopCloudInitPending() {
  if (typeof repasDemoMode === "function" && repasDemoMode()) return false;
  if (typeof mzCloudActive !== "function" || !mzCloudActive()) return false;
  return CK.ready && CK.shopCloudPhase === "init" && !CK.shopSyncErr;
}
window.mzShopCloudInitPending = mzShopCloudInitPending;
/** Cloud foyer : init ou sync en cours (pas d’échec, pas encore réconcilié). */
function mzShopCloudPending() {
  if (typeof repasDemoMode === "function" && repasDemoMode()) return false;
  if (typeof mzCloudActive !== "function" || !mzCloudActive()) return false;
  if (!CK.ready || CK.shopSynced || CK.shopSyncErr) return false;
  return CK.shopCloudBusy || CK.shopCloudPhase === "init" || CK.shopCloudPhase === "sync";
}
window.mzShopCloudPending = mzShopCloudPending;
function mzShopSyncErrKind(err) {
  const msg = (err && err.message) ? String(err.message) : (err ? String(err) : "");
  const name = err && err.name ? String(err.name) : "";
  if (msg.startsWith("cloud_sync:")) return "cloud_sync";
  if (msg === "no_session" || msg.startsWith("profile_")) return "auth";
  if (msg === "net_offline" || msg === "offline" || msg === "cloud_timeout" || msg === "cloud") return "cloud_sync";
  if (/not valid JSON|<!DOCTYPE|Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) return "cloud_sync";
  if (name === "SyntaxError" && /JSON|Unexpected token.*<|DOCTYPE/i.test(msg)) return "cloud_sync";
  if (name === "SyntaxError" || name === "EvalError" || /^SyntaxError:|^EvalError:/.test(msg)) return "js_runtime";
  return "other";
}
window.mzShopSyncErrKind = mzShopSyncErrKind;
function mzShopSyncErrMessage(err) {
  const msg = (err && err.message) ? String(err.message) : (err ? String(err) : "");
  if (mzShopSyncErrKind(err) === "js_runtime") {
    return "Chargement technique incomplet (script). Fermez complètement l’application depuis le sélecteur d’apps, rouvrez-la, ou tirez vers le bas pour actualiser.";
  }
  if (msg === "net_offline") return "Pas de connexion réseau : vérifiez le Wi‑Fi ou les données mobiles, puis réessayez.";
  if (msg === "no_session") return "Session du carnet absente sur cet appareil. Ouvrez Maisonnée et reconnectez-vous si besoin.";
  if (msg === "profile_pending") return "Votre compte Carnet est en attente de validation : la synchronisation du foyer n'est pas encore possible.";
  if (msg === "profile_blocked") return "Votre compte Carnet est bloqué : contactez l'administrateur du foyer.";
  if (msg.startsWith("profile_")) return "Profil Carnet indisponible : la synchronisation du foyer n'est pas possible pour l'instant.";
  if (msg === "cloud_timeout") return "Le carnet met trop de temps à se préparer. Réessayez dans quelques secondes.";
  if (msg === "cloud") return "La synchronisation du carnet n'a pas abouti. Réessayez.";
  if (msg.startsWith("cloud_sync:")) return msg.slice(11) || "La synchronisation du carnet n'a pas abouti.";
  if (msg === "offline") return "Le carnet n'est pas encore prêt. Réessayez.";
  if (msg) return msg;
  return "Synchronisation impossible pour l'instant.";
}
window.mzShopSyncErrMessage = mzShopSyncErrMessage;
/** Échec probablement dû au pont parent→iframe (session pas encore copiée). */
function mzShopSyncBootRetriableMsg(msg) {
  const m = String(msg || "");
  return /Session du carnet absente|pas encore prêt|met trop de temps|n'a pas abouti|Pas de connexion réseau/i.test(m);
}
let mzShopAuthBridgeRetryBusy = false;
async function mzCarnetRetryShopAfterAuthBridge() {
  if (mzShopAuthBridgeRetryBusy || !CK.ready || !CK.frame || CK.shopSynced || !CK.shopSyncErr) return;
  if (!mzShopSyncBootRetriableMsg(CK.shopSyncErr)) return;
  mzShopAuthBridgeRetryBusy = true;
  try { await mzCarnetRetryShopSync(); } catch (_) {}
  finally { mzShopAuthBridgeRetryBusy = false; }
}
window.mzCarnetRetryShopAfterAuthBridge = mzCarnetRetryShopAfterAuthBridge;
const MZ_CARNET_CLOUD_WAIT_EVAL = `(async()=>{
  const deadline=Date.now()+${MZ_SHOP_CLOUD_READY_MS};
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const hasAuth=()=>!!(((typeof LS!=='undefined'&&LS.get)?LS.get('cm_sb_auth',null):null)||localStorage.getItem('cm_sb_auth'));
  let initDone=false;
  if(typeof navigator!=='undefined'&&navigator.onLine===false) throw new Error('net_offline');
  while(Date.now()<deadline){
    if(typeof navigator!=='undefined'&&navigator.onLine===false) throw new Error('net_offline');
    if(!hasAuth()){await sleep(${MZ_SHOP_AUTH_POLL_MS});continue;}
    if(typeof cloud!=='undefined'&&cloud.user&&cloud.profile&&cloud.profile.status!=='active')
      throw new Error('profile_'+cloud.profile.status);
    if(typeof cloudOn==='function'&&cloudOn()) return true;
    if(!initDone&&typeof cloudInit==='function'){
      initDone=true;
      try{await cloudInit();}catch(e){if(typeof cloud!=='undefined'&&cloud.initErr) throw new Error(cloud.initErr);}
      if(typeof cloud!=='undefined'&&cloud.user&&cloud.profile&&cloud.profile.status!=='active')
        throw new Error('profile_'+cloud.profile.status);
      if(typeof cloudOn==='function'&&cloudOn()) return true;
    }
    await sleep(${MZ_SHOP_CLOUD_POLL_MS});
  }
  if(typeof cloud!=='undefined'&&cloud.user&&cloud.profile&&cloud.profile.status!=='active')
    throw new Error('profile_'+cloud.profile.status);
  if(typeof navigator!=='undefined'&&navigator.onLine===false) throw new Error('net_offline');
  if(!hasAuth()) throw new Error('no_session');
  if(typeof cloudOn==='function'&&cloudOn()) return true;
  throw new Error('cloud_timeout');
})()`;
function mzCarnetEvalWaitCloudReady() {
  return CK.frame.contentWindow.eval(MZ_CARNET_CLOUD_WAIT_EVAL);
}
function mzCarnetEvalCloudSync(syncT0) {
  return CK.frame.contentWindow.eval(`(async()=>{
    const t0=${syncT0};
    const readAt=()=>Number((typeof LS!=='undefined'&&LS.get)?LS.get('cm_cloud_at',0):0);
    if(typeof cloudOn!=='function'||!cloudOn()) throw new Error('cloud_timeout');
    let at=readAt();
    if(at>=t0) return true;
    if(typeof cloudSync==='function'){
      let essai=0;
      try{
        for(;;){
          try{await cloudSync();break;}catch(e2){
            const msg=String((e2&&e2.message)||'')+' '+String((typeof cloud!=='undefined'&&cloud.syncErr)||'');
            if(/push_pending/.test(msg)&&++essai<4&&!(readAt()>=t0)){await new Promise(r=>setTimeout(r,2000));continue;}
            throw e2;
          }
        }
      }catch(e){
        at=readAt();
        if(at>=t0) return true;
        const d=(typeof cloud!=='undefined'&&cloud.syncErr)||(e&&e.message)||'cloud';
        throw new Error(d&&String(d).length<120?'cloud_sync:'+d:'cloud');
      }
    }
    at=readAt();
    if(!(at>=t0)){
      const d=(typeof cloud!=='undefined'&&cloud.syncErr)||'';
      throw new Error(d&&String(d).length<120?'cloud_sync:'+d:'cloud');
    }
    return true;
  })()`);
}
function mzShopCloudOpDone(shopGen, op) {
  return shopGen === CK.shopGen && op === CK.shopCloudOp;
}
function mzShopCloudRelease(shopGen, op) {
  if (!mzShopCloudOpDone(shopGen, op)) return;
  CK.shopCloudBusy = false;
  CK.shopCloudPhase = "";
}
/** Succès uniquement si cm_cloud_at a été mis à jour pendant cette tentative (pas un simple timeout). */
function mzApplyShopSyncOutcome(shopGen, syncT0, err) {
  if (shopGen !== CK.shopGen || !CK.ready) return false;
  if (err) {
    CK.shopSynced = false;
    CK.shopLive = false;
    CK.shopSyncErr = mzShopSyncErrMessage(err);
    return false;
  }
  const at = mzReadCarnetCloudAt();
  if (!(at >= syncT0)) {
    CK.shopSynced = false;
    CK.shopLive = false;
    CK.shopSyncErr = mzShopSyncErrMessage({ message: "cloud" });
    return false;
  }
  CK.shopSyncErr = "";
  CK.shopSynced = true;
  return true;
}
function mzPostShopCloudReconcile(until) {
  if (!CK.frame || !CK.ready) return;
  try {
    cev(`(()=>{
      const until=${JSON.stringify(until || "")};
      if(until) menu.shopBoughtUntil=until;
      if(typeof cmClearShopIngFreeze==="function") cmClearShopIngFreeze();
      if(typeof healMealsBoughtFromTrips==="function") healMealsBoughtFromTrips(menu,recipes,ymd(new Date()));
      if(typeof cmReconcileShoppingDays==="function") cmReconcileShoppingDays({dry:false,noPush:false});
    })()`);
  } catch (_) {}
}
async function mzFinishShopCloudPipeline(shopGen, until, demoRepas) {
  if (shopGen !== CK.shopGen || !CK.ready) return;
  if (!demoRepas && !CK.shopSynced) return;
  try {
    cev(`(()=>{
      if(typeof healMealsBoughtFromTrips==="function") healMealsBoughtFromTrips(menu,recipes,ymd(new Date()));
    })()`);
  } catch (_) {}
  try {
    if (typeof mzResumeShopGeneration === "function" && cj("!!(menu&&menu.shopHold)") === false) mzResumeShopGeneration();
  } catch (_) {}
  try { await mzPersistShopProjection(); } catch (_) {}
  if (view === "repas" || view === "courses" || view === "home") softRender();
  rScheduleGoogleMeals();
}
async function mzAfterShopCloudSettled(shopGen, until, demoRepas, err, op) {
  if (!CK.ready || !mzShopCloudOpDone(shopGen, op)) return;
  const settleKey = shopGen + ":" + CK.shopSyncT0 + ":" + op + (demoRepas ? ":demo" : "");
  if (CK.shopCloudSettled === settleKey) return;
  CK.shopCloudSettled = settleKey;
  mzShopCloudRelease(shopGen, op);
  const ok = demoRepas ? (CK.shopSynced = true, CK.shopSyncErr = "", true) : mzApplyShopSyncOutcome(shopGen, CK.shopSyncT0, err);
  if (ok) mzShopMarkBoot("shopSynced");
  mzHydrateRecipesFromBook();
  if (ok) {
    mzPostShopCloudReconcile(until);
    try { if (typeof refreshCarnetPlan === "function") await refreshCarnetPlan(); } catch (_) {}
    mzCarnetSeedOwner();
    mzPushPlanIntoCarnet({ afterCloud: true });
    mzTryShopLive(shopGen);
    await mzFinishShopCloudPipeline(shopGen, until, demoRepas);
    return;
  }
  if (CK.shopSyncErr && (view === "repas" || view === "courses" || view === "home")) softRender();
  if (CK.shopSyncErr && mzShopSyncBootRetriableMsg(CK.shopSyncErr)) mzCarnetRetryShopAfterAuthBridge();
}
/**
 * Attend cloudInit + cloudOn (15 s max), puis cloudSync. Reprise sur fin réelle de `done`.
 * @returns {"synced"|"failed"|"pending"}
 */
async function mzAwaitCarnetShopCloud(shopGen, until, demoRepas) {
  if (demoRepas) {
    CK.shopCloudOp = (CK.shopCloudOp || 0) + 1;
    const op = CK.shopCloudOp;
    CK.shopSynced = true;
    CK.shopSyncErr = "";
    await mzAfterShopCloudSettled(shopGen, until, true, null, op);
    return "synced";
  }
  if (!CK.frame || !CK.ready) return "failed";
  CK.shopCloudOp = (CK.shopCloudOp || 0) + 1;
  const op = CK.shopCloudOp;
  CK.shopCloudBusy = true;
  CK.shopCloudBusyGen = shopGen;
  CK.shopSyncErr = "";
  CK.shopSynced = false;
  CK.shopLive = false;
  CK.shopCloudPhase = "init";
  if (view === "courses" || view === "home") softRender();
  let done;
  try {
    await carnetPushAuthToFrame();
    mzShopMarkBoot("authPush0");
    const waitP = mzCarnetEvalWaitCloudReady();
    const waited = (waitP && typeof waitP.then === "function") ? waitP : Promise.reject(new Error("cloud_timeout"));
    await waited;
    mzShopMarkBoot("cloudReady");
    if (!mzShopCloudOpDone(shopGen, op)) return "pending";
    await carnetPushAuthToFrame();
    mzShopMarkBoot("authPush1");
    CK.shopCloudPhase = "sync";
    /* Repère cm_cloud_at après attente : si cloudSession a déjà sync, le marqueur suit ce pull (évite faux échec iPhone). */
    const atAfterWait = mzReadCarnetCloudAt();
    CK.shopSyncT0 = atAfterWait > 0 ? atAfterWait : Date.now();
    const syncT0 = CK.shopSyncT0;
    if (view === "courses" || view === "home") softRender();
    const syncP = mzCarnetEvalCloudSync(syncT0);
    done = (syncP && typeof syncP.then === "function") ? syncP : Promise.reject(new Error("cloud"));
  } catch (e) {
    await mzAfterShopCloudSettled(shopGen, until, false, e, op);
    return "failed";
  }
  done.then(() => mzAfterShopCloudSettled(shopGen, until, false, null, op))
    .catch(e => mzAfterShopCloudSettled(shopGen, until, false, e, op));
  await Promise.race([done.catch(() => {}), new Promise(r => setTimeout(r, MZ_SHOP_CLOUD_SYNC_RACE_MS))]);
  if (!mzShopCloudOpDone(shopGen, op)) return "pending";
  if (CK.shopSynced) return "synced";
  if (CK.shopSyncErr) return "failed";
  if (view === "courses" || view === "home") softRender();
  return "pending";
}
async function mzCarnetRetryShopSync() {
  if (!mzCarnetEmbedAllowed()) return;
  if (!CK.ready || !CK.frame) {
    carnetBoot(true);
    return;
  }
  CK.shopCloudOp = (CK.shopCloudOp || 0) + 1;
  CK.shopSyncErr = "";
  CK.shopSynced = false;
  CK.shopLive = false;
  CK.shopCloudSettled = "";
  CK.shopCloudBusy = false;
  CK.shopCloudPhase = "";
  const shopGen = CK.shopGen;
  const until = S.carnetPlan && S.carnetPlan.shopBoughtUntil || "";
  await mzAwaitCarnetShopCloud(shopGen, until, false);
}
window.mzCarnetRetryShopSync = mzCarnetRetryShopSync;
function mzTryShopLive(shopGen) {
  if (shopGen !== CK.shopGen) return false;
  if (typeof mzCloudActive === "function" && mzCloudActive() && !CK.shopSynced) return false;
  try {
    const ok = cj(`(()=>{
      if(typeof shoppingRecipesPending==="function"&&shoppingRecipesPending()) return false;
      if(typeof cmShoppingRecipesReady==="function"&&!cmShoppingRecipesReady()) return false;
      return true;
    })()`);
    if (ok === true) { CK.shopLive = true; mzShopMarkBoot("shopLive"); return true; }
  } catch (_) {}
  return false;
}
function carnetAuthPayload(session) {
  if (!session?.access_token || !session?.refresh_token) return null;
  return { access_token: session.access_token, refresh_token: session.refresh_token };
}
let mzCarnetAuthCache = null, mzCarnetAuthCacheAt = 0;
async function carnetSeedAuth(force) {
  const now = Date.now();
  if (!force && mzCarnetAuthCache && now - mzCarnetAuthCacheAt < MZ_CARNET_AUTH_CACHE_MS) return mzCarnetAuthCache;
  try {
    if (typeof loadSb === "function") await loadSb();
    if (!sb) return null;
    const { data } = await sb.auth.getSession();
    const ses = data?.session;
    if (!ses?.access_token) return null;
    try { localStorage.setItem("cm_sb_auth", JSON.stringify(ses)); } catch (_) {}
    const payload = carnetAuthPayload(ses);
    if (payload) { mzCarnetAuthCache = payload; mzCarnetAuthCacheAt = now; }
    return payload;
  } catch (_) { return null; }
}
async function carnetPushAuthToFrame() {
  if (!CK.frame?.contentWindow) return;
  const payload = await carnetSeedAuth();
  if (!payload) return;
  try { CK.frame.contentWindow.postMessage({ type: "cm-seed-auth", session: payload }, location.origin); } catch (_) {}
}
function carnetBoot(force) {
  carnetLive();
  if (!mzCarnetEmbedAllowed()) return;
  if (CK.frame && !force && (CK.ready || !CK.err)) return;
  if (CK.frame && (force || CK.err)) {
    carnetDropFrame();
  }
  if (CK.frame) return;
  CK.startedAt = Date.now();
  CK.err = "";
  CK.ready = false;
  const startFrame = () => {
    if (CK.frame || !mzCarnetEmbedAllowed()) return;
    CK.shopGen += 1;
    CK.shopLive = false;
    CK.shopSynced = false;
    CK.shopSyncErr = "";
    CK.shopSyncT0 = 0;
    CK.shopCloudSettled = "";
    CK.shopCloudPhase = "";
    CK.shopCloudBusy = false;
    CK.shopCloudBusyGen = 0;
    CK.shopCloudOp = (CK.shopCloudOp || 0) + 1;
    mzShopAuthBridgeRetryBusy = false;
    const shopGen = CK.shopGen;
    const f = document.createElement("iframe");
    const demoRepas = (() => { try { return sessionStorage.getItem("cm_demo_repas") === "1" || new URLSearchParams(location.search).get("demo") === "repas"; } catch (_) { return false; } })();
    /* Fast boot : bust par build (cacheable) plutôt que Date.now() à chaque ouverture. Retour : mz_fast_boot=0. */
    const bust = (typeof mzFastBootOn === "function" && mzFastBootOn() && window.MZ_BUILD)
      ? ("cmBuild=" + encodeURIComponent(String(window.MZ_BUILD)))
      : ("t=" + Date.now());
    f.src = CARNET_URL + "?arriere-plan=maisonnee&cm=250" + (demoRepas ? "&demo=repas" : "") + "&" + bust;
    f.title = "Carnet de menus (arrière-plan)";
    f.setAttribute("aria-hidden", "true");
    f.loading = "eager";
    f.tabIndex = -1;
    f.style.cssText = "position:absolute;left:-9999px;top:0;width:390px;height:700px;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(f); CK.frame = f;
    const t0 = Date.now();
    let ticking = false;
    const tick = async () => {
      if (ticking || CK.ready) return;
      ticking = true;
      let ok = false;
      try { ok = cev("typeof planWeek==='function' && !!recipes && Object.keys(recipes).length>0"); } catch (_) {}
      if (ok) {
        CK.ready = true; CK.err = ""; CK.waiters.splice(0).forEach(w => w());
        mzShopMarkBoot("iframeReady");
        mzCarnetSeedOwner();
        /* mz_shop_hold reste local : il suspend le calcul d'ingrédients, il ne
           doit plus réécrire shopHold/extras/trips dans le carnet partagé. */
        ticking = false;
        (async () => {
          await carnetPushAuthToFrame();
          mzCarnetSeedOwner();
          const until = S.carnetPlan && S.carnetPlan.shopBoughtUntil || "";
          await mzAwaitCarnetShopCloud(shopGen, until, demoRepas);
        })();
          if (view === "repas" || view === "courses" || view === "home") softRender();
        return;
      }
      if (Date.now() - t0 > 20000) {
        let why = "";
        try { why = cev("cloud.user ? (cloud.profile && cloud.profile.status !== 'active' ? 'pending' : 'empty') : 'nouser'"); } catch (_) { why = "load"; }
        CK.err = why === "pending" ? "Votre compte n'est pas encore validé dans le Carnet de menus."
          : why === "nouser" ? "Session Carnet absente sur cet iPhone. Réessayez : Maisonnée recopie la connexion."
          : why === "empty" ? "Le livre de recettes du Carnet est vide."
          : "Le Carnet de menus ne répond pas. Réessayez, le réseau iPhone peut bloquer le cadre caché.";
        if (view === "repas" || view === "courses" || view === "home") softRender();
        ticking = false;
        return;
      }
      ticking = false;
      setTimeout(tick, MZ_CARNET_READY_TICK_MS);
    };
    f.addEventListener("load", () => {
      carnetPushAuthToFrame().catch(() => {});
      if (!CK.ready) setTimeout(tick, 40);
    });
    setTimeout(tick, MZ_CARNET_READY_FIRST_TICK_MS);
  };
  /* Auth d’abord : cloudInit dans l’iframe trouve cm_sb_auth tout de suite
     (sinon jusqu’à plusieurs secondes de boucle « Initialisation du carnet… »). */
  const seedP = carnetSeedAuth();
  const kick = () => { try { startFrame(); } catch (_) {} };
  let hasLsAuth = false;
  try { hasLsAuth = !!localStorage.getItem("cm_sb_auth"); } catch (_) {}
  if (hasLsAuth || mzCarnetAuthCache) {
    kick();
    seedP.catch(() => {});
  } else {
    Promise.race([
      seedP.then(() => true).catch(() => false),
      new Promise(r => setTimeout(() => r(false), 900))
    ]).then(kick, kick);
  }
}
window.addEventListener("message", e => {
  if (e.origin !== location.origin || !CK.frame || e.source !== CK.frame.contentWindow) return;
  if (e.data?.type !== "cm-request-auth") return;
  carnetSeedAuth().then(async payload => {
    if (payload && e.source) e.source.postMessage({ type: "cm-seed-auth", session: payload }, location.origin);
    if (CK.shopSyncErr && !CK.shopSynced) await mzCarnetRetryShopAfterAuthBridge();
  });
});
function carnetDropFrame() {
  if (!CK.frame) return;
  try { CK.frame.contentWindow.eval("typeof cmCopyBye==='function'&&cmCopyBye()"); } catch (_) {}
  try { CK.frame.remove(); } catch (_) {}
  CK.frame = null; CK.ready = false; CK.shopLive = false; CK.shopSynced = false; CK.shopSyncErr = ""; CK.shopSyncT0 = 0; CK.shopCloudSettled = ""; CK.shopCloudPhase = ""; CK.shopCloudBusy = false; CK.shopCloudBusyGen = 0; CK.shopCloudOp = (CK.shopCloudOp || 0) + 1; CK.err = "";
}
window.carnetDropFrame = carnetDropFrame;
window.carnetBoot = carnetBoot;
if (typeof cmStartCopyWatch === "function") try { cmStartCopyWatch(window); } catch (_) {}
window.addEventListener("online", () => {
  if (screen !== "app" || !CK.shopSyncErr || !CK.ready) return;
  if (typeof mzCarnetRetryShopSync === "function") mzCarnetRetryShopSync();
});
function rNeedCarnet(then, opts) {
  carnetBoot();
  if (CK.ready) { then(); return; }
  if (CK.err) { toast(CK.err); return; }
  if (!opts || opts.toast !== false) toast("Le Carnet charge encore… une seconde.");
  CK.waiters.push(() => { if (CK.ready) then(); });
  setTimeout(() => {
    if (CK.ready) return;
    if (opts && opts.toast === false) return;
    toast(CK.err || "Le Carnet n’est pas prêt. Réessayez.");
  }, 12000);
}
// the others' changes arrive in the hidden Carnet (checked every 15 s): Repas and Courses are redrawn when its data changed
let ckSig = "";
setInterval(() => {
  if (!CK.ready || screen !== "app" || document.visibilityState !== "visible") return;
  if (view !== "repas" && view !== "courses" && view !== "home") return; // les autres écrans n'affichent pas le menu
  let sg = ""; try { sg = cev("hashOf([menu.weeks,menu.checked,menu.checkedQty,menu.extras,menu.shopDays,menu.have,menu.shopExtra,menu.bought])"); } catch (_) { return; }
  if (ckSig && sg !== ckSig) {
    if (typeof refreshCarnetPlan === "function") refreshCarnetPlan();
    if (view === "repas" || view === "courses" || view === "home") softRender();
  }
  ckSig = sg;
}, 3000);
setInterval(() => {
  if (screen !== "app" || document.visibilityState !== "visible" || !mzIsCloud()) return;
  const remoteBusy = typeof window.mzCarnetRemoteSyncBusy === "function" && window.mzCarnetRemoteSyncBusy();
  const recentRemote = typeof window.mzLastCarnetRemoteAt === "number" && Date.now() - window.mzLastCarnetRemoteAt < 6000;
  if (remoteBusy || recentRemote) return;
  if (typeof refreshCarnetPlan === "function") refreshCarnetPlan();
  if (CK.ready) {
    try {
      /* Peek d'abord (cloudPollTick) : évite recipes_with_author toutes les 5 s quand rien n'a changé.
         cloudSync immédiat conservé pour visibility / edits (carnetRefresh, cloudSoon). */
      if (typeof cmDiagOutboundSuspended === "function" && cmDiagOutboundSuspended()) cev("(async()=>{if(typeof cloudPull==='function')await cloudPull();})()");
      else cev("typeof cloudPollTick==='function'?cloudPollTick(true):(typeof cloudSync==='function'&&cloudSync())");
    } catch (_) {}
  }
}, 5000);
// the others' changes: refresh from the shared carnet when the page comes back
async function carnetRefresh() {
  if (!CK.ready) return;
  try {
    if (typeof cmDiagOutboundSuspended === "function" && cmDiagOutboundSuspended()) {
      await cev("(async()=>{if(typeof cloudPull==='function')await cloudPull();})()");
      if (typeof refreshCarnetPlan === "function") refreshCarnetPlan();
    } else {
      await cev("(async()=>{if(typeof cloudSync==='function')await cloudSync();if(typeof pontSync==='function')await pontSync();})()");
    }
  } catch (_) {}
}
// Realtime user_state : un seul abonnement (app.js → mzScheduleCarnetRemoteSync).
let ckLive = null;
function carnetLive() {
  if (typeof cmDiagRealtimeOff === "function" && cmDiagRealtimeOff()) return;
  const owner = S.hh && S.hh.carnet_user;
  if (!mzIsCloud() || !sb || !owner) return;
  if (ckLive && ckLive.owner === owner) return;
  if (ckLive && ckLive.ch) { try { sb.removeChannel(ckLive.ch); } catch (_) {} }
  ckLive = { owner, ch: null };
}
function rForgetLocalSlot(k) {
  try {
    const [dn, m] = String(k || "").split("|");
    const day = addDays(rWeek, RDAYS.indexOf(dn));
    if (S.carnetPlan) {
      S.carnetPlan.weeks = S.carnetPlan.weeks || {};
      S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
      S.carnetPlan.weeks[rWeek][k] = { __removed: true, rmAt: Date.now() };
    }
    if (Array.isArray(S.meals)) S.meals = S.meals.filter(x => !(x && x.day === day && x.slot === m));
    if (typeof saveLocal === "function") saveLocal();
  } catch (_) {}
}
function mzSlotYmd(week, k) {
  const [dn, meal] = String(k || "").split("|");
  const i = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"].indexOf(dn);
  if (i < 0 || (meal !== "midi" && meal !== "soir")) return null;
  const base = typeof parseYmd === "function" ? parseYmd(week) : new Date(String(week) + "T12:00:00");
  const d = typeof addDays === "function" ? addDays(base, i) : new Date(+base + i * 864e5);
  const day = typeof ymd === "function" ? ymd(d) : String(d.getFullYear()) + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return { day, slot: meal };
}
async function mzWriteHandMeal(k, body) {
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return;
    if (typeof loadSb === "function") await loadSb();
    if (!sb) return;
    const week = rWeek;
    const loc = mzSlotYmd(week, k);
    const hid = S.hh && S.hh.id;
    const lab = (body && (body.note || (body.left ? "Restes · " + body.left : "") || body.label)) || "";
    if (hid && loc && lab) {
      await sb.from("meals").upsert({
        household_id: hid, day: loc.day, slot: loc.slot, recipe_id: null,
        label: String(lab).slice(0, 80), updated_at: new Date().toISOString()
      }, { onConflict: "household_id,day,slot" });
      if (Array.isArray(S.meals)) {
        const i = S.meals.findIndex(x => x && x.day === loc.day && x.slot === loc.slot);
        const row = { household_id: hid, day: loc.day, slot: loc.slot, recipe_id: null, label: String(lab).slice(0, 80) };
        if (i >= 0) S.meals[i] = Object.assign({}, S.meals[i], row);
        else S.meals.push(row);
      }
    }
    const slot = Object.assign({}, body || {});
    ["id", "lock", "noIng", "__removed", "rmAt"].forEach(f => delete slot[f]);
    if (slot.note) delete slot.left;
    const { error } = await sb.rpc("patch_menu_slot", { p_week: week, p_key: k, p_body: slot });
    if (error) throw error;
    await mzFlushSharedMenu();
  } catch (e) { console.warn("mzWriteHandMeal", e); }
}
/* Une recette choisie pour un repas : met à jour AUSSI la copie du plan que Maisonnée affiche et la ligne du repas (sinon l'ancienne note reste visible). */
async function mzApplyPickedRecipe(k, id) {
  const name = (cj(`(()=>{const r=recipes[${JSON.stringify(id)}];return r?r.name:""})()`) || "").slice(0, 80);
  if (S.carnetPlan) {
    S.carnetPlan.weeks = S.carnetPlan.weeks || {};
    S.carnetPlan.names = S.carnetPlan.names || {};
    S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
    const s = Object.assign({}, S.carnetPlan.weeks[rWeek][k] || {}, { id, edAt: Date.now() });
    ["note", "left", "keep", "label", "__removed", "rmAt"].forEach(f => delete s[f]);
    if (!s.n) s.n = 4;
    S.carnetPlan.weeks[rWeek][k] = s;
    if (name) S.carnetPlan.names[id] = name;
  }
  const loc = mzSlotYmd(rWeek, k);
  if (Array.isArray(S.meals) && loc) {
    const i = S.meals.findIndex(x => x && x.day === loc.day && x.slot === loc.slot);
    if (i >= 0) S.meals[i] = Object.assign({}, S.meals[i], { recipe_id: null, label: name });
  }
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return;
    if (typeof loadSb === "function") await loadSb();
    const hid = S.hh && S.hh.id;
    if (!sb || !hid || !loc) return;
    let uuid = null;
    const { data } = await sb.from("recipes").select("id").eq("legacy_id", id).limit(1);
    if (data && data[0]) uuid = data[0].id; else if (String(id).startsWith("c-")) uuid = String(id).slice(2);
    await sb.from("meals").upsert({ household_id: hid, day: loc.day, slot: loc.slot, recipe_id: uuid, label: uuid ? "" : name, updated_at: new Date().toISOString() }, { onConflict: "household_id,day,slot" });
    if (Array.isArray(S.meals)) { const i = S.meals.findIndex(x => x && x.day === loc.day && x.slot === loc.slot); if (i >= 0) S.meals[i] = Object.assign({}, S.meals[i], { recipe_id: uuid, label: uuid ? "" : name }); }
  } catch (e) { console.warn("mzApplyPickedRecipe", e); }
}

function carnetSave(msg, kind) {
  if (CK.ready) {
    try { cev("saveMenu()"); } catch (_) {}
    try { cev("typeof cloudNow==='function'&&cloudNow()"); } catch (_) {}
    try { cev("typeof mealsPushFromCarnet==='function'&&mealsPushFromCarnet()"); } catch (_) {}
  }
  if (typeof saveLocal === "function") try { saveLocal(); } catch (_) {}
  softRender();
  if (msg) toast(msg, null, null, null, kind);
  rScheduleGoogleMeals();
}
function rSyncPlanFromCarnet() {
  if (!CK.ready) return;
  try {
    const weeks = cev("(()=>{try{return menu&&menu.weeks?JSON.parse(JSON.stringify(menu.weeks)):null;}catch(e){return null;}})()");
    if (weeks && typeof weeks === "object") {
      S.carnetPlan = S.carnetPlan || { weeks: {}, names: {} };
      S.carnetPlan.weeks = weeks;
    }
  } catch (_) {}
}
function mzFlushErrorToast(err) {
  const code = err && err.code;
  const raw = String((err && err.message) || "");
  const human = typeof mzHumanError === "function" ? mzHumanError(raw, "carnet") : raw;
  if (err && err.offline || code === "offline") return (typeof mzCloudFirst !== "undefined" && mzCloudFirst && mzCloudFirst.MSG) || "Sans connexion, les modifications ne sont pas enregistrées.";
  if (code === "rev_mismatch") return "Enregistrement refusé : le planning a changé sur l'autre téléphone. Réessayez.";
  if (code === "empty") return "Le déplacement n'a pas été enregistré (aucune confirmation du serveur).";
  if (code === "PGRST202") return "Enregistrement indisponible pour le moment.";
  if (code === "42501" || /direct_write_refused/i.test(raw)) return human || "L’enregistrement du Carnet a été refusé par le serveur. Réessayez.";
  if (human && human !== raw) return human;
  if (raw && !/réseau|network|fetch|failed to fetch|forbidden|42501|jwt/i.test(raw)) return raw.length > 180 ? "Enregistrement refusé par le serveur." : raw;
  return "Le repas n'a pas été enregistré. Vérifiez le réseau et réessayez.";
}
async function carnetPersistSlot(msg, kind, opts) {
  opts = opts || {};
  rSyncPlanFromCarnet();
  if (CK.ready) {
    try { cev("typeof cloudT!=='undefined'&&clearTimeout(cloudT)"); } catch (_) {}
    try { cev("(()=>{try{if(typeof cmStoreMenuRaw==='function')cmStoreMenuRaw(menu);}catch(e){}if(typeof LS!=='undefined'&&LS.set){LS.set('cm_menu_at',Date.now());LS.set('cm_local_edit',Date.now()+90e3);}})()"); } catch (_) {}
  }
  let ok = true;
  try {
    if (typeof mzFlushSharedMenu === "function") ok = await mzFlushSharedMenu();
  } catch (e) {
    ok = false;
    if (!window.mzFlushLastErr) window.mzFlushLastErr = { code: "error", message: e && e.message };
  }
  window.mzProjectionWarn = false;
  if (!ok) {
    if (!opts.quiet) toast(mzFlushErrorToast(window.mzFlushLastErr));
    return false;
  }
  if (CK.ready) {
    try { cev("typeof cloudNow==='function'&&cloudNow()"); } catch (_) {}
    try {
      const proj = cev("typeof mealsPushFromCarnet==='function'?mealsPushFromCarnet():null");
      const done = proj && typeof proj.then === "function" ? await proj : proj;
      if (done && done.ok === false) {
        window.mzProjectionWarn = true;
        console.warn("projection repas", done.message || done);
      }
    } catch (e) {
      window.mzProjectionWarn = true;
      console.warn("projection repas", e);
    }
  }
  if (typeof saveLocal === "function") try { saveLocal(); } catch (_) {}
  softRender();
  if (msg && !opts.quiet) toast(msg, null, null, null, kind);
  rScheduleGoogleMeals();
  return true;
}
function rSpeakPersistOk(msg, kind) {
  if (window.mzProjectionWarn) {
    toast("Le Carnet est enregistré. L'accueil n'a pas pu être aligné. Réessayez.", null, null, null, kind);
    return;
  }
  if (msg) toast(msg, null, null, null, kind);
}
/* Feuille refermée dès que le changement est posé sur l'appareil (hors ligne : elle reste ouverte et l'explique). */
async function rPersistAndClose(msg, kind) {
  const online = !(typeof mzCloudFirst !== "undefined" && mzCloudFirst && mzCloudFirst.canWriteMetier && !mzCloudFirst.canWriteMetier());
  if (online) {
    rClearSheetStack();
    closeSheet();
    softRender();
  }
  const ok = await carnetPersistSlot(msg, kind, { quiet: true });
  if (ok) {
    if (!online) { rClearSheetStack(); closeSheet(); }
    rSpeakPersistOk(msg, kind);
    return;
  }
  const expl = mzFlushErrorToast(window.mzFlushLastErr);
  if (!online && typeof mzSheetAlert === "function") mzSheetAlert(expl);
  toast(expl);
}
let rGMealT = null, rGMealBusy = false, rGMealEmptyN = 0, rGMealStatus = null;
function rScheduleGoogleMeals() {
  if (typeof mzGMealCoolActive === "function" ? mzGMealCoolActive() : (typeof mzPushGoogleMeals === "function" && mzPushGoogleMeals.coolUntil && Date.now() < mzPushGoogleMeals.coolUntil)) return;
  clearTimeout(rGMealT);
  rGMealT = setTimeout(() => { rPushGoogleMeals(false).catch(() => {}); }, 250);
}
function rRepasGoogleCal() {
  const n = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr").trim();
  const hits = (G.list || []).filter(c => n(c.name) === "repas" || n(c.name).startsWith("repas ") || n(c.name).includes("repas"));
  return hits.find(c => c.accessRole === "owner" || c.accessRole === "writer") || hits[0] || null;
}
function rGoogleMealMap() {
  const plan = (S.carnetPlan && S.carnetPlan.weeks) || {};
  const names = (S.carnetPlan && S.carnetPlan.names) || {};
  const out = {};
  for (const [wk, slots] of Object.entries(plan)) {
    for (const [k, sl] of Object.entries(slots || {})) {
      const loc = typeof mzSlotYmd === "function" ? mzSlotYmd(wk, k) : null;
      if (!loc) continue;
      const title = typeof mzDishName === "function" ? mzDishName(sl, names, loc.day, loc.slot) : (sl && (sl.note || sl.label || (sl.left ? "Restes : " + sl.left : "") || ""));
      if (!title) continue;
      const extra = sl && Array.isArray(sl.extra) && sl.extra.length ? "En plus : " + sl.extra.join(", ") : "";
      out[loc.day + "|" + loc.slot] = extra ? { t: title, d: extra } : title;
    }
  }
  return out;
}
function rGoogleMealDesired() {
  const calMap = rGoogleMealMap();
  const times = { midi: ["12:00", "13:30"], soir: ["19:30", "21:00"] };
  const desired = {};
  for (const [k, item] of Object.entries(calMap || {})) {
    const name = typeof item === "string" ? item : item && item.t; if (!name) continue;
    const extra = typeof item === "object" && item && item.d ? String(item.d) : "";
    const [date, meal] = k.split("|"), t = times[meal] || times.soir;
    if (meal !== "midi" && meal !== "soir") continue;
    if (date < addDays(today(), -1) || date > addDays(today(), 26)) continue; // fenêtre relue par le serveur
    desired["carnet" + date.replace(/-/g, "") + meal] = {
      summary: (meal === "midi" ? "Midi : " : "Soir : ") + name,
      start: { dateTime: date + "T" + t[0] + ":00", timeZone: "Europe/Paris" },
      end: { dateTime: date + "T" + t[1] + ":00", timeZone: "Europe/Paris" },
      transparency: "transparent",
      description: "Ajouté par le Carnet de menus" + (extra ? "\n" + extra : ""),
      status: "confirmed"
    };
  }
  return desired;
}
// L'état de l'agenda Google n'est montré que s'il y a quelque chose à savoir (envoi en cours, retard, erreur).
function rGMealNeedsAttention() {
  const s = rGMealStatus;
  return !!(rGMealBusy || (s && (s.skipped === "busy" || s.skipped === "cooldown" || s.partial || s.error)));
}
function rGoogleMealsHint() {
  const s = rGMealStatus;
  if (rGMealBusy) return "Envoi vers l’agenda Google Repas…";
  if (s && s.skipped === "busy") return "Une mise à jour de l’agenda Google est déjà en cours. Réessayez dans un instant.";
  if (s && (s.skipped === "cooldown" || s.partial)) return "Agenda Google « " + (s.cal || "Repas") + " » : synchronisation partielle. Certains repas restent à envoyer. Réessayez plus tard.";
  if (s && s.error) {
    const human = typeof mzHumanError === "function" ? mzHumanError(s.error, "google") : s.error;
    return human || "L’agenda Google « Repas » n’a pas pu être mis à jour. Le Carnet est enregistré.";
  }
  if (s && s.ok && !s.skipped) return "Agenda Google « " + (s.cal || "Repas") + " » à jour" + (s.n ? " (" + s.n + " changement" + (s.n > 1 ? "s" : "") + ")" : "") + ".";
  return "Les repas partent dans l’agenda Google nommé Repas (midi 12h, soir 19h30).";
}
async function rPushGoogleMeals(verbose) {
  if (typeof mzPushGoogleMeals === "function") {
    await mzPushGoogleMeals(verbose);
    return;
  }
  if (rGMealBusy) { if (verbose) rScheduleGoogleMeals(); return; }
  if (typeof gServer !== "function") {
    if (verbose) toast("Ouvrez Maisonnée en ligne pour envoyer les repas à Google.");
    return;
  }
  const desired = rGoogleMealDesired();
  if (!Object.keys(desired).length) {
    rGMealEmptyN++;
    if (S.carnetPlan && S.carnetPlan.weeks && rGMealEmptyN > 2) {
      rGMealStatus = { ok: false, error: "Aucun repas nommé à envoyer pour les semaines chargées.", at: Date.now() };
      if (verbose) toast(rGMealStatus.error);
      if (view === "repas") try { softRender(); } catch (_) {}
      return;
    }
    if (rGMealEmptyN < 40) { rGMealT = setTimeout(() => { rPushGoogleMeals(verbose).catch(() => {}); }, 700); return; }
    rGMealStatus = { ok: false, error: "Les repas chargent encore, ou la semaine est vide.", at: Date.now() };
    if (verbose) toast(rGMealStatus.error);
    if (view === "repas") try { softRender(); } catch (_) {}
    return;
  }
  rGMealEmptyN = 0;
  rGMealBusy = true;
  try {
    const weeks = Object.keys((S.carnetPlan && S.carnetPlan.weeks) || {});
    const body = await gServer("meals-sync", "POST", { events: desired, weeks });
    rGMealStatus = { ok: true, cal: body.calendar || "Repas", n: Number(body.changed) || 0, at: Date.now() };
    if (verbose) {
      toast(rGMealStatus.n
        ? "Agenda Google « " + rGMealStatus.cal + " » mis à jour (" + rGMealStatus.n + " changement" + (rGMealStatus.n > 1 ? "s" : "") + ")."
        : "Agenda Google « " + rGMealStatus.cal + " » déjà à jour.", null, null, null, "agenda");
    }
  } catch (e) {
    rGMealStatus = { ok: false, error: (e && e.message) || "mise à jour impossible", at: Date.now() };
    console.warn("rPushGoogleMeals", e);
    if (verbose) toast("Agenda Repas Google : " + (typeof mzHumanError === "function" ? mzHumanError(rGMealStatus.error) : rGMealStatus.error), null, null, null, "agenda");
  } finally {
    rGMealBusy = false;
    if (view === "repas") try { softRender(); } catch (_) {}
  }
}
// validated meals go to the shopping list: their days are added to the Carnet's « courses pour » days
function mzSyncSentMealsIntoCarnet() {
  if (!CK.ready || !Array.isArray(S.meals) || !S.meals.length) return;
  const key = String(rWeek || "").slice(0, 10);
  for (let i = 0; i < 7; i++) {
    const day = addDays(key, i), dn = RDAYS[i];
    for (const m of ["midi", "soir"]) {
      const row = S.meals.find(x => x && x.day === day && x.slot === m);
      const st = row && row.meal_state;
      if (st !== "En courses" && st !== "Courses faites") continue;
      const k = dn + "|" + m;
      rEnsureCarnetSlot(k);
      rPatchCarnetStatus(k, st);
    }
  }
}
function mzSentMealDayKeys() {
  const out = [];
  try {
    for (const row of S.meals || []) {
      const st = row && row.meal_state;
      if (st !== "En courses" && st !== "Courses faites") continue;
      const d = String(row.day || "").slice(0, 10);
      if (d) out.push(d);
    }
  } catch (_) {}
  return [...new Set(out)];
}
function shopIncludeWeek() {
  try { mzHydrateRecipesFromBook(); } catch (_) {}
  try { mzSyncSentMealsIntoCarnet(); } catch (_) {}
  const extra = mzSentMealDayKeys();
  cev(`(()=>{
    curWeek=${JSON.stringify(rWeek)};
    if(typeof cmShopIncludeWeek==="function") cmShopIncludeWeek(curWeek);
    else {
      const all=shopDates(),cur=Array.isArray(menu.shopDays)?menu.shopDays:defaultShopKeys(all);
      const from=curWeek,to=ymd(addDays(parseYmd(curWeek),6));
      const week=all.filter(x=>x.key>=from&&x.key<=to);
      const drop=new Set(week.filter(x=>!(x.locked>0)).map(x=>x.key));
      const add=week.filter(x=>x.locked>0).map(x=>x.key);
      menu.shopDays=[...new Set([...cur.filter(k=>!drop.has(k)),...add])].sort();
    }
    const extra=${JSON.stringify(extra)};
    const cur=Array.isArray(menu.shopDays)?menu.shopDays.slice():[];
    if(extra.length) menu.shopDays=[...new Set(cur.concat(extra))].sort();
  })()`);
}
async function mzPersistShopProjection() {
  shopIncludeWeek();
  try {
    cev(`(()=>{
      if(typeof cmReconcileShoppingDays==="function") cmReconcileShoppingDays({});
      if(typeof saveMenu==="function") saveMenu();
      if(typeof cloudSoon==="function") cloudSoon();
    })()`);
  } catch (_) {}
  try {
    const p = CK.frame.contentWindow.eval("(async()=>{if(typeof pontSync==='function')await pontSync();})()");
    if (p && typeof p.then === "function") await Promise.race([p, new Promise(ok => setTimeout(ok, 8000))]);
  } catch (_) {}
}
const MEAL_LOCK_STATES = ["En courses", "Courses faites", "Terminé"];
const MEAL_HINT = {
  "Proposé": "La proposition de semaine peut remplacer ce repas.",
  "Gardé": "Ce repas reste au menu. Rien n'est à acheter.",
  "En courses": "Les ingrédients cochés sont dans la liste. Le repas passe à Acheté quand chacun est coché ou marqué « J'ai déjà ».",
  "Courses faites": "Acheté : ces ingrédients sont comptés comme achetés. Un ingrédient partagé avec un autre repas reste à acheter pour celui-là.",
  "Terminé": "Le repas est cuisiné. La liste de courses ne change pas toute seule."
};
const MEAL_CHOICES = ["Proposé", "Gardé", "En courses", "Courses faites", "Terminé"];
const MEAL_SECONDARY = ["Proposé", "Gardé", "Courses faites", "Terminé"];
function mealChoiceLabel(st) { return st === "Courses faites" ? "Acheté" : st; }
function mzRefreshCoursesPaint() {
  try { cev("saveMenu()"); } catch (_) {}
  try { if (typeof render === "function") render(); } catch (_) {}
}
function mzShopCapture() {
  try {
    return cj(`typeof shopCaptureProjection==="function"?shopCaptureProjection():null`) || { ok: false, items: [], reason: "not_ready" };
  } catch (e) { return { ok: false, items: [], reason: "error" }; }
}
function mzShopUxPhase(stNow, k) {
  if (stNow !== "En courses") return "idle";
  return mzShopSendStatus(k).phase;
}
function mzNormShopName(n) {
  return String(n || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function mzMealExpectedNames(k) {
  try {
    const names = cj(`(()=>{
      const s=${slotJs(k)};
      if(!s) return [];
      const out=[];
      const add=rid=>{const r=(typeof rx==="function"?rx(rid):recipes[rid]); if(!r) return; for(const i of r.ing||[]) if(i&&i.n) out.push(i.n);};
      if(Array.isArray(s.ingCustom)&&s.ingCustom.length){
        for(const i of s.ingCustom) if(i&&i.n) out.push(i.n);
        return out;
      }
      add(s.id); add(s.entree); add(s.dessert);
      return out;
    })()`);
    return Array.isArray(names) ? names : [];
  } catch (e) { return []; }
}
function mzPaintedShopNames() {
  const out = [];
  try {
    document.querySelectorAll("[data-mz-shop-name]").forEach(el => {
      const n = el.getAttribute("data-mz-shop-name");
      if (n) out.push(n);
    });
  } catch (e) {}
  return out;
}
function mzShopSendStatus(k) {
  const cap = mzShopCapture() || { ok: false };
  if (cap.hold) {
    return { phase: "pending", reason: "hold", message: "Les Courses sont en pause : les ingrédients n'ont pas été ajoutés à la liste." };
  }
  if (cap.recipesPending) {
    return { phase: "pending", reason: "recipes", message: "Les recettes ne sont pas encore chargées. Les ingrédients n'ont pas été ajoutés à la liste." };
  }
  let phase = cap.ok ? "sent" : "pending";
  try {
    const p = cj(`shopUxSentState(${JSON.stringify({
      locked: true, complete: cap.complete, calculated: cap.calculated, blocked: cap.blocked,
      recipesPending: cap.recipesPending, hold: cap.hold, cloudOk: cap.cloudOk, requireCloud: cap.requireCloud
    })})`);
    if (p) phase = p;
  } catch (_) {}
  if (phase !== "sent") {
    const why = cap.reason || "blocked";
    const msg = why === "shopHold" || why === "mz_shop_hold" || why === "hold"
      ? "Les Courses sont en pause : les ingrédients n'ont pas été ajoutés à la liste."
      : why === "recipes"
        ? "Les recettes ne sont pas encore chargées. Les ingrédients n'ont pas été ajoutés à la liste."
        : "Repas enregistré, mais les Courses n'ont pas pu être actualisées pour le moment.";
    return { phase: "pending", reason: why, message: msg };
  }
  const expected = mzMealExpectedNames(k).map(mzNormShopName).filter(Boolean);
  if (!expected.length) return { phase: "sent", reason: "", message: "Envoyé aux Courses." };
  let items = [], have = [];
  try {
    const D = typeof cxData === "function" ? cxData() : null;
    items = (D && Array.isArray(D.items)) ? D.items : [];
    have = (D && Array.isArray(D.have)) ? D.have : [];
  } catch (e) {}
  const dataNames = new Set(items.map(i => mzNormShopName(i.n)));
  const haveNames = new Set(have.map(i => mzNormShopName(i.n)));
  const missing = expected.filter(n => !dataNames.has(n) && !haveNames.has(n));
  if (missing.length) {
    return { phase: "pending", reason: "list_stale", message: "La liste de Courses n'affiche pas encore tous les ingrédients de ce repas." };
  }
  return { phase: "sent", reason: "", message: "Envoyé aux Courses." };
}
function mzShopDiffToast(before, after) {
  try {
    return cj(`(()=>{
      const before=${JSON.stringify(before || null)};
      const after=${JSON.stringify(after || null)};
      if(!before||!after||!before.ok||!after.ok) return ${JSON.stringify("L'actualisation des Courses n'a pas pu être confirmée pour le moment.")};
      return shopDiffMessage(shopDiffFromLists(before.items||[], after.items||[]));
    })()`);
  } catch (_) {
    return "L'actualisation des Courses n'a pas pu être confirmée pour le moment.";
  }
}
function mzAnnounceLockedShop(k, run) {
  let locked = false;
  try { locked = !!cj(`!!(${slotJs(k)}&&${slotJs(k)}.lock)`); } catch (_) {}
  const before = locked ? mzShopCapture() : null;
  const out = typeof run === "function" ? run() : undefined;
  if (!locked) return out;
  const after = mzShopCapture();
  return { out, msg: mzShopDiffToast(before, after) };
}
function mealShopSendHtml(k, stNow) {
  const status = stNow === "En courses" ? mzShopSendStatus(k) : { phase: "idle", message: "" };
  const phase = status.phase;
  if (stNow === "Courses faites" || stNow === "Terminé") return "";
  if (stNow !== "En courses") {
    return `<div class="meal-shop-send-block"><button type="button" class="btn primary block meal-send-shop" data-act="rSendShop" data-v="${esc(k)}">Envoyer les ingrédients aux Courses</button>
      <p class="muted small">Ajoute les ingrédients de ce repas à la liste de Courses partagée avec le foyer.</p></div>`;
  }
  if (phase === "sent") {
    return `<div class="meal-shop-send-block"><p class="meal-shop-sent" role="status"><strong>Envoyé aux Courses</strong></p>
      <button type="button" class="btn meal-see-shop" data-act="rGoCourses">Voir les Courses</button>
      <p class="muted small">Les changements de recette, de nombre de personnes et de portions actualisent automatiquement les quantités.</p>
      <button type="button" class="btn meal-bought-btn" data-act="rBought" data-v="${esc(k)}">Déjà acheté pour ce repas</button></div>`;
  }
  return `<div class="meal-shop-send-block"><p class="meal-shop-pending" role="status">${esc(status.message || "Repas enregistré, mais les Courses n'ont pas pu être actualisées pour le moment.")}</p>
      <button type="button" class="btn meal-see-shop" data-act="rGoCourses">Voir les Courses</button></div>`;
}
function mealShopStatesHtml(k, stNow) {
  return `<details class="meal-status-more"><summary>Autres états du repas</summary>
      <div class="meal-status" role="group" aria-label="État du repas">${MEAL_SECONDARY.map(st => `<button type="button" class="meal-status-btn${stNow===st ? " is-on" : ""}" data-act="rState" data-v="${esc(k)}" data-state="${esc(st)}" aria-pressed="${stNow===st}">${esc(mealChoiceLabel(st))}</button>`).join("")}</div>
    </details>`;
}
function mealHadPurchases(k) {
  return !!cev(`(()=>{
    const s=${slotJs(k)};if(!s)return false;
    const ids=[s.id,s.entree,s.dessert].filter(Boolean);
    return ids.some(id=>{const r=(typeof rx==="function"?rx(id):recipes[id]);return (r&&r.ing||[]).some(i=>{
      if(!i.n)return false;
      const base=recipeIngredientBase(r,i,s.n||4,"main");
      const key=norm(i.n)+"|"+base[1];
      const b=menu.bought&&menu.bought[key];
      return !!(menu.checked&&menu.checked[key])||!!(b&&b.until>=ymd(new Date())&&Number(b.q)>0);
    });});
  })()`);
}
function holdCartLines(k, items) {
  const payload = (items || []).filter(i => i.on).map(i => ({ key: i.key, n: i.n, qt: i.qt || "" }));
  return cev(`(()=>{
    const slot=${JSON.stringify(k)};
    const items=${JSON.stringify(payload)};
    const present=new Set((shopping(true)||[]).map(i=>i.key));
    if(!Array.isArray(menu.extras))menu.extras=[];
    let left=0,kept=0;
    for(const i of items){
      const base=String(i.key).split("#")[0];
      const stays=[...present].some(p=>p===i.key||p===base||String(p).startsWith(base+"|nouvelle-preparation:"));
      const checked=!!(menu.checked&&(menu.checked[i.key]||menu.checked[base]));
      if(stays){kept++;continue;}
      if(checked){
        if(!menu.extras.some(x=>x.heldSlot===slot&&x.heldKey===i.key))
          menu.extras.push({t:i.qt?i.n+" · "+i.qt:i.n,done:true,heldSlot:slot,heldKey:i.key});
        kept++;
      }else left++;
    }
    return {left,kept};
  })()`) || { left: 0, kept: 0 };
}
function releaseHeldLines(k) {
  cev(`menu.extras=(menu.extras||[]).filter(x=>x.heldSlot!==${JSON.stringify(k)})`);
}
function rApplyStatusLocal(k, state) {
  if (!S.carnetPlan) S.carnetPlan = { weeks: {}, names: {} };
  if (S.hh && S.hh.carnet_user) S.carnetPlan.owner = S.carnetPlan.owner || S.hh.carnet_user;
  S.carnetPlan.weeks = S.carnetPlan.weeks || {};
  S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
  const s = Object.assign({}, S.carnetPlan.weeks[rWeek][k] || {});
  s.mealState = state;
  s.keep = state !== "Proposé";
  s.lock = state === "En courses" || state === "Courses faites";
  s.stAt = Date.now();
  s.edAt = Date.now();
  if (state === "Courses faites") s.shopBought = true;
  else if (state !== "Terminé") delete s.shopBought;
  S.carnetPlan.weeks[rWeek][k] = s;
  if (typeof saveLocal === "function") saveLocal();
  window.mzStatusHoldUntil = Date.now() + 86400000;
  window.mzStatusHold = window.mzStatusHold || {};
  window.mzStatusHold[rWeek + "|" + k] = { state: state, at: Date.now() };
  try {
    const bag = (typeof LS !== "undefined" && LS.get(mzStatusHoldLsKey(), {})) || {};
    bag[rWeek + "|" + k] = { state: state, at: Date.now() };
    if (typeof LS !== "undefined") LS.set(mzStatusHoldLsKey(), bag);
  } catch (_) {}
  mzPaintSlotBadge(k, state);
}
function mzPaintSlotBadge(k, state) {
  if (!k || !state) return;
  document.querySelectorAll(`[data-act="rSlot"][data-v="${k}"]`).forEach(slot => {
    let el = slot.querySelector(".r-meal-badge");
    if (!el) {
      el = document.createElement("span");
      el.className = "keep r-meal-badge";
      slot.appendChild(el);
    }
    el.className = "keep r-meal-badge " + mealBadgeClass(state);
    el.setAttribute("aria-label", "État : " + state);
    el.textContent = mealBadgeLabel(state);
  });
}
window.mzFlushLastErr = null;
function mzFlushFail(code, message, extra) {
  window.mzFlushLastErr = Object.assign({ code: code || "error", message: message || "Menu non enregistré" }, extra || {});
  return false;
}
/* Les enregistrements du menu partent un par un : envoyés ensemble, le serveur refuse ceux qui partent d'une ancienne révision. */
let mzMenuQueue = Promise.resolve();
function mzFlushSharedMenu() {
  const before = mzMenuQueue, run = before.then(mzFlushSharedMenuNow);
  /* Un envoi resté sans réponse ne bloque pas les suivants plus de 20 s. */
  mzMenuQueue = before.then(() => new Promise(next => {
    const timer = setTimeout(next, 20000);
    run.catch(() => {}).then(() => { clearTimeout(timer); next(); });
  }));
  return run;
}
async function mzFlushSharedMenuNow() {
  window.mzFlushLastErr = null;
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return mzFlushFail("demo", "Mode démonstration : rien n'est enregistré.");
    if (!mzIsCloud()) return mzFlushFail("mode", "Enregistrement impossible hors foyer.");
    if (typeof loadSb === "function") await loadSb();
    const owner = S.hh && S.hh.carnet_user;
    const weeks = S.carnetPlan && S.carnetPlan.weeks;
    if (!sb || !owner || !weeks) return mzFlushFail("ready", "Carnet du foyer indisponible pour l'enregistrement.");
    const { data, error } = await sb.from("user_state").select("menu").eq("user_id", owner).maybeSingle();
    if (error) return mzFlushFail(error.code || "rpc", error.message || "Lecture du planning refusée.");
    const payload = data && data.menu ? JSON.parse(JSON.stringify(data.menu)) : { menu: { weeks: {} } };
    payload.menu = payload.menu || {};
    payload.menu.weeks = payload.menu.weeks || {};
    if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
      return mzFlushFail("offline", mzCloudFirst.MSG, { offline: true });
    }
    let noted = 0;
    const pendingCount = () => (typeof cmPendingIntents === "function" ? cmPendingIntents().filter(i => i.kind === "slot").length : 0);
    const beforePend = pendingCount();
    for (const [wk, slots] of Object.entries(weeks)) {
      payload.menu.weeks[wk] = payload.menu.weeks[wk] || {};
      for (const [key, s] of Object.entries(slots || {})) {
        if (!s) continue;
        const remote = payload.menu.weeks[wk][key];
        const next = (typeof MzMeals !== "undefined" && MzMeals.mergeSlot) ? MzMeals.mergeSlot(s, remote) : Object.assign({}, remote || {}, s);
        if (JSON.stringify(next || null) === JSON.stringify(remote || null)) continue;
        payload.menu.weeks[wk][key] = next;
        if (typeof cmNoteSlot === "function") cmNoteSlot(wk, key, remote, next);
      }
    }
    noted = pendingCount() - beforePend;
    if (typeof cmCommitMenu !== "function") return mzFlushFail("rpc", "Enregistrement du menu indisponible");
    const committed = await cmCommitMenu(sb);
    if (committed && committed.offline) return mzFlushFail("offline", committed.message, { offline: true });
    if (!committed || committed.ok === false) {
      return mzFlushFail((committed && committed.code) || "rpc", (committed && committed.message) || "Menu non enregistré");
    }
    if (noted > 0 && committed.empty) return mzFlushFail("empty", "Le planning a été modifié mais le serveur n'a pas confirmé l'enregistrement.");
    const at = new Date().toISOString();
    window.mzPlanSeen = at;
    return true;
  } catch (e) {
    console.warn("mzFlushSharedMenu", e);
    return mzFlushFail((e && e.code) || "error", (e && e.message) || "Menu non enregistré");
  }
}
async function mzWriteMealRowStatus(k, state, week) {
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return { ok: true, skipped: "demo" };
    if (!mzIsCloud()) return { ok: true, skipped: "local" };
    if (typeof loadSb === "function") await loadSb();
    const hid = S.hh && S.hh.id;
    const [dn, m] = String(k || "").split("|");
    const di = RDAYS.indexOf(dn);
    const day = di < 0 ? null : addDays(week || rWeek, di);
    if (!sb || !hid || !day || (m !== "midi" && m !== "soir")) {
      console.warn("mzWriteMealRowStatus skip", { k, state, week, day, m, di });
      return { ok: false, reason: "bad_key", k, week };
    }
    const nowIso = new Date().toISOString();
    const { data, error } = await sb.from("meals").update({
      meal_state: state,
      state_at: nowIso,
      updated_at: nowIso
    }).eq("household_id", hid).eq("day", day).eq("slot", m).select("day,slot,meal_state");
    if (error) throw error;
    if (!data || !data.length) {
      console.warn("mzWriteMealRowStatus: 0 rows", { day, slot: m, state, hid });
      return { ok: false, reason: "zero_rows", day, slot: m, state };
    }
    if (Array.isArray(S.meals)) {
      const row = S.meals.find(x => x && String(x.day).slice(0, 10) === String(day).slice(0, 10) && x.slot === m);
      if (row) { row.meal_state = state; row.state_at = nowIso; }
    }
    return { ok: true, day, slot: m, state };
  } catch (e) {
    console.warn("mzWriteMealRowStatus", e);
    return { ok: false, reason: "error", message: String(e && e.message || e), k, week };
  }
}
/* Fin des courses : la table des repas doit suivre, sinon l'ancien « En courses »
   revient au démarrage et toute la liste est recalculée. ids = "semaine|Jour|moment". */
async function mzFinishMealRows(ids, state) {
  const failed = [];
  const now = Date.now();
  for (const id of ids || []) {
    const cut = String(id).indexOf("|");
    if (cut < 0) continue;
    const week = String(id).slice(0, cut), k = String(id).slice(cut + 1);
    const write = await mzWriteMealRowStatus(k, state, week);
    if (write && write.ok === false) failed.push({ id, write });
    const s = S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[week] && S.carnetPlan.weeks[week][k];
    if (s) {
      s.mealState = state; s.lock = true; s.keep = true; s.stAt = s.edAt = now;
      if (state === "Courses faites") s.shopBought = true; else delete s.shopBought;
    }
    if (window.mzStatusHold) {
      window.mzStatusHold[id] = { state, at: now };
    }
    try {
      const bag = Object.assign({}, (typeof LS !== "undefined" && LS.get(mzStatusHoldLsKey(), {})) || {});
      bag[id] = { state, at: now };
      if (typeof LS !== "undefined") LS.set(mzStatusHoldLsKey(), bag);
    } catch (_) {}
  }
  if (typeof saveLocal === "function") saveLocal();
  return { ok: !failed.length, failed: failed.length ? failed : null, count: (ids || []).length };
}
window.mzFinishMealRows = mzFinishMealRows;
async function rPushStatusCloud(k, state) {
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return;
    if (typeof loadSb === "function") await loadSb();
    if (!sb) return;
    const s = Object.assign({}, ((S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[rWeek]) || {})[k] || {});
    s.mealState = state;
    s.keep = state !== "Proposé";
    s.lock = state === "En courses" || state === "Courses faites";
    s.stAt = Date.now();
    s.edAt = Date.now();
    if (state === "Courses faites") s.shopBought = true;
    const { error } = await sb.rpc("patch_menu_slot", { p_week: rWeek, p_key: k, p_body: s });
    if (error) throw error;
    window.mzPlanSeen = null;
  } catch (e) {
    console.warn("rPushStatusCloud", e);
    await mzFlushSharedMenu();
  }
}
function rEnsureCarnetSlot(k) {
  if (!CK.ready) return false;
  const view = typeof mzViewSlot === "function" ? mzViewSlot(k) : null;
  const plan = ((S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[rWeek]) || {})[k] || {};
  const seed = slotHasDish(view) ? view : plan;
  if (slotHasDish(seed) && typeof mzSeedPlanSlot === "function") mzSeedPlanSlot(k, seed);
  try {
    cev(`curWeek=${JSON.stringify(rWeek)}`);
    return !!cev(`(()=>{
      const k=${JSON.stringify(k)};
      const seed=${JSON.stringify(seed || {})};
      const cur=W()[k];
      const dish=x=>x&&(x.id||x.recipe_id||x.note||x.left||x.label);
      if(!cur||(!dish(cur)&&dish(seed)))
        W()[k]=Object.assign({},seed||{},cur||{});
      else if(cur&&seed){
        if(seed.id&&!cur.id) cur.id=seed.id;
        if(seed.recipe_id&&!cur.recipe_id) cur.recipe_id=seed.recipe_id;
        if(seed.note&&!cur.note) cur.note=seed.note;
        if(seed.left&&!cur.left) cur.left=seed.left;
        if(seed.label&&!cur.label) cur.label=seed.label;
        if(seed.entree&&!cur.entree) cur.entree=seed.entree;
        if(seed.dessert&&!cur.dessert) cur.dessert=seed.dessert;
        if(!(Number(cur.n)>0)&&Number(seed.n)>0) cur.n=seed.n;
        if(seed.mealState&&!cur.mealState) cur.mealState=seed.mealState;
        if(seed.lock&&!cur.lock) cur.lock=true;
      }
      if(W()[k]&&!(Number(W()[k].n)>0)) W()[k].n=menu.people||4;
      return !!W()[k];
    })()`);
  } catch (_) { return false; }
}
function rPatchCarnetStatus(k, state) {
  if (!CK.ready) return;
  rEnsureCarnetSlot(k);
  if (state === "Courses faites") {
    cev(`(()=>{const s=${slotJs(k)};if(!s)return;if(typeof cmMarkBought==="function")cmMarkBought(s);else{s.shopBought=true;s.keep=true;s.lock=true;if(s.mealState!=="Terminé")s.mealState="Courses faites";s.stAt=Date.now();s.edAt=Date.now();}})()`);
    return;
  }
  if (state === "Terminé") {
    cev(`(()=>{const s=${slotJs(k)};if(!s)return;if(typeof cmFinishMeal==="function")cmFinishMeal(s,"keep");else{s.mealState="Terminé";s.keep=true;s.stAt=Date.now();s.edAt=Date.now();}s.stAt=Date.now();s.edAt=Date.now();})()`);
    return;
  }
  const locking = state === "En courses";
  cev(`(()=>{const s=${slotJs(k)};if(!s)return;
    if(typeof cmSetMealStatus==="function")cmSetMealStatus(s,${JSON.stringify(state)});
    else{s.mealState=${JSON.stringify(state)};s.keep=${state !== "Proposé"};s.lock=${locking};s.stAt=Date.now();s.edAt=Date.now();delete s.shopBought;}
  })()`);
}
async function writeMealStatus(k, state) {
  if (!MEAL_STATES.includes(state)) return null;
  const viewS = typeof mzViewSlot === "function" ? mzViewSlot(k) : null;
  if (slotHasDish(viewS)) {
    mzSeedPlanSlot(k, viewS);
    if (CK.ready) rEnsureCarnetSlot(k);
    try { mzHydrateRecipesFromBook(); } catch (_) {}
  }
  const planS = ((S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[rWeek]) || {})[k];
  let liveS = null;
  try { liveS = CK.ready ? cj(`W()[${JSON.stringify(k)}]`) : planS; } catch (_) { liveS = planS; }
  const base = mzPickStateSlot(liveS, planS) || liveS || planS || viewS;
  const cur = mealState(base);
  if (!cur && !slotHasDish(base) && !slotHasDish(planS) && !slotHasDish(liveS) && !slotHasDish(viewS)) return null;
  if (cur === state && mealState(planS) === state && mealState(liveS) === state && (!viewS || mealState(viewS) === state)) {
    if (state === "En courses") {
      if (CK.ready) rEnsureCarnetSlot(k);
      try { mzHydrateRecipesFromBook(); } catch (_) {}
      shopIncludeWeek();
      mzRefreshCoursesPaint();
      const st = mzShopSendStatus(k);
      if (st.phase === "sent") return st.message || "Envoyé aux Courses.";
      return st.message;
    }
    return null;
  }
  rApplyStatusLocal(k, state);
  if (CK.ready) rPatchCarnetStatus(k, state);
  await rPushStatusCloud(k, state);
  await mzWriteMealRowStatus(k, state);
  await mzFlushSharedMenu();
  if (!CK.ready) {
    rNeedCarnet(() => { writeMealStatus(k, state).then(msg => { if (msg) carnetSave(); }); }, { toast: false });
    return state === "Proposé" ? "Ce repas pourra de nouveau changer."
      : state === "Gardé" ? "Gardé : la proposition de semaine ne le changera plus."
      : state === "Courses faites" ? "Marqué acheté. Les courses hors appli sont prises en compte."
      : state === "Terminé" ? "Repas terminé."
      : "État : " + state;
  }
  if (state === "Courses faites") {
    rPatchCarnetStatus(k, state);
    shopIncludeWeek();
    rApplyStatusLocal(k, state);
    return "Marqué acheté. Les courses hors appli sont prises en compte.";
  }
  if (state === "Terminé") {
    rPatchCarnetStatus(k, state);
    shopIncludeWeek();
    rApplyStatusLocal(k, state);
    return "Repas terminé. La liste de courses n'est pas vidée.";
  }
  const locking = state === "En courses";
  const wasLock = !!cj(`!!(${slotJs(k)}&&${slotJs(k)}.lock)`);
  const snapBefore = locking && !wasLock ? mzShopCapture() : null;
  let restart = false;
  if (locking && !wasLock) {
    if (mealHadPurchases(k)) {
      const choice = await mzV9ChoiceCourses();
      if (choice === null) {
        if (cur) rApplyStatusLocal(k, cur);
        return null;
      }
      restart = choice === true || choice === "restart";
    }
    releaseHeldLines(k);
  }
  const leaving = !locking && wasLock ? slotIngredients(k) : null;
  rEnsureCarnetSlot(k);
  cev(`(()=>{const s=${slotJs(k)};if(!s)return;
    if(typeof cmSetMealStatus==="function")cmSetMealStatus(s,${JSON.stringify(state)});
    else{s.mealState=${JSON.stringify(state)};s.keep=${state !== "Proposé"};s.lock=${locking};s.stAt=Date.now();s.edAt=Date.now();delete s.shopBought;}
    if(${locking && !wasLock}){
      if(${restart})s.freshShopKey="p"+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      else delete s.freshShopKey;
    }
    if(!${locking})delete s.freshShopKey;
  })()`);
  let msg = "État : " + state;
  if (leaving) {
    const n = holdCartLines(k, leaving);
    const bits = [];
    if (n.left) bits.push(n.left + " ingrédient" + (n.left > 1 ? "s" : "") + " pas encore acheté" + (n.left > 1 ? "s" : "") + " " + (n.left > 1 ? "sortent" : "sort") + " de la liste");
    if (n.kept) bits.push(n.kept + " déjà coché" + (n.kept > 1 ? "s" : "") + " ou partagé" + (n.kept > 1 ? "s" : "") + " " + (n.kept > 1 ? "restent" : "reste"));
    msg = bits.length ? "Retiré des courses : " + bits.join(". ") + "." : "Retiré des courses.";
  } else if (state === "En courses") msg = restart ? "Nouvelle préparation : ingrédients à acheter." : "Envoyé aux Courses.";
  else if (state === "Gardé") msg = "Gardé : la proposition de semaine ne le changera plus.";
  else if (state === "Proposé") msg = "Ce repas pourra de nouveau changer.";
  shopIncludeWeek();
  rApplyStatusLocal(k, state);
  mzRefreshCoursesPaint();
  if (state === "En courses") {
    const st = mzShopSendStatus(k);
    if (st.phase !== "sent") return st.message;
    const after = mzShopCapture();
    if (snapBefore && snapBefore.ok && after && after.ok) return mzShopDiffToast(snapBefore, after);
    return msg;
  }
  return msg;
}

/* ---------- reading the carnet ---------- */
const MEAL_STATES = ["Proposé", "Gardé", "En courses", "Courses faites", "Terminé"];
// Coefficient de portions pour l’interface Maisonnée.
// Le Carnet possède sa propre fonction dans son iframe : elle n’est pas visible
// depuis cette page. Sans cette définition, ouvrir une fiche repas déclenche
// ReferenceError: mealPortionFactor is not defined (Repas et Courses).
function mealPortionFactor(slot) {
  const v = Number(slot && slot.portionMultiplier);
  return Number.isFinite(v) && v >= 0.25 && v <= 4 ? v : 1;
}
function slotHasDish(s) {
  return !!(s && !s.__removed && (s.id || s.recipe_id || s.note || s.left || String(s.label || "").trim()));
}
function mzMealsRowToSlot(row) {
  if (!row) return null;
  const raw = String(row.label || "").trim();
  const isLeft = /^restes/i.test(raw);
  const dishId = row.recipe_id || (!row.household_id ? row.id : "") || "";
  const s = {};
  if (dishId) s.id = dishId;
  s.n = Number(row.n || row.people) || 4;
  if (raw && !isLeft && !dishId) s.note = raw;
  if (isLeft) s.left = raw.replace(/^restes\s*[·:–-]?\s*/i, "") || "restes";
  if (raw && !mzLabelLooksLikeId(raw, dishId)) s.label = raw;
  if (row.entree) s.entree = row.entree;
  if (row.dessert) s.dessert = row.dessert;
  if (row.meal_state) {
    s.mealState = row.meal_state;
    s.stAt = row.state_at ? Date.parse(row.state_at) : 0;
    if (row.meal_state === "En courses" || row.meal_state === "Courses faites") s.lock = true;
  }
  return slotHasDish(s) ? s : null;
}
function mzViewSlot(k) {
  try {
    const x = (weekSlots(rWeek) || {})[k];
    if (!x) return null;
    let s = x.s ? Object.assign({}, x.s) : {};
    if (s.household_id || s.day || s.slot) s = mzMealsRowToSlot(s) || s;
    if (s.recipe_id && !s.id) s.id = s.recipe_id;
    if (!s.label && x.name && !mzLabelLooksLikeId(x.name, s.id)) s.label = x.name;
    if (!s.note && x.note) s.note = x.note;
    if (!s.left && x.left) s.left = x.left;
    if (!(Number(s.n) > 0)) s.n = 4;
    delete s.household_id;
    delete s.day;
    delete s.slot;
    delete s.cook;
    return slotHasDish(s) ? s : null;
  } catch (_) { return null; }
}
function mzSeedPlanSlot(k, seed) {
  if (!slotHasDish(seed)) return;
  if (!S.carnetPlan) S.carnetPlan = { weeks: {}, names: {} };
  S.carnetPlan.weeks = S.carnetPlan.weeks || {};
  S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
  const cur = Object.assign({}, S.carnetPlan.weeks[rWeek][k] || {});
  if (!cur.id && seed.id) cur.id = seed.id;
  if (!cur.note && seed.note) cur.note = seed.note;
  if (!cur.left && seed.left) cur.left = seed.left;
  if (!cur.label && seed.label) cur.label = seed.label;
  if (seed.entree && !cur.entree) cur.entree = seed.entree;
  if (seed.dessert && !cur.dessert) cur.dessert = seed.dessert;
  if (seed.n && !cur.n) cur.n = seed.n;
  S.carnetPlan.weeks[rWeek][k] = cur;
}
function mealState(s) {
  if (!slotHasDish(s)) return "";
  if (MEAL_STATES.includes(s.mealState)) return s.mealState;
  if (s.lock) return "En courses";
  if (s.keep) return "Gardé";
  return "Proposé";
}
function slotWhenKey(wk, k) {
  const [dn, m] = String(k || "").split("|");
  const i = RDAYS.indexOf(dn);
  if (i < 0 || (m !== "midi" && m !== "soir")) return "";
  return addDays(wk, i) + "|" + m;
}
function whenLte(a, b) {
  if (!a || !b) return false;
  const [ad, am] = String(a).split("|"), [bd, bm] = String(b).split("|");
  if (ad < bd) return true;
  if (ad > bd) return false;
  return am === bm || am === "midi";
}
function displayMealState(s, k) {
  return mealState(s);
}
function mealBadgeClass(st) { return ({"Proposé":"proposed","Gardé":"saved","En courses":"shopping","Courses faites":"purchased","Terminé":"completed"})[st] || ""; }
function mealBadgeLabel(st) { return ({"Proposé":"👨‍🍳 Proposé","Gardé":"✓ Gardé","En courses":"🛒 En courses","Courses faites":"🧺 Acheté","Terminé":"⚑ Terminé"})[st] || ""; }
const RDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
function weekSlotsFromPlan(wk) {
  const key = String(wk || "").slice(0, 10);
  const w = (S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[key]) || {};
  const names = (S.carnetPlan && S.carnetPlan.names) || {};
  const o = {};
  const t = today();
  for (let i = 0; i < 7; i++) {
    const day = addDays(key, i), dn = RDAYS[i];
    for (const m of ["midi", "soir"]) {
      const k = dn + "|" + m, s = w[k] || null;
      const gone = !!(s && s.__removed && !(s.id || s.note || s.left || String(s.label || "").trim()));
      const recName = !gone && s ? mzDishName(s, names, day, m) : "";
      const note = !gone && s && s.note ? String(s.note) : "";
      o[k] = {
        s: gone ? { __removed: true } : (s || null),
        removed: gone,
        past: day < t,
        skip: false,
        name: gone ? "" : recName,
        kind: "",
        left: gone ? "" : (s && !recName && s.left ? String(s.left) : ""),
        note: gone || recName || (s && s.label) ? "" : note,
        ent: "",
        des: ""
      };
    }
  }
  return o;
}
function mzLabelLooksLikeId(label, id) {
  const lab = String(label || "").trim();
  if (!lab) return true;
  if (id && lab === id) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lab)) return true;
  return /^(variante-|r2?-|c-|fete-)[a-z0-9-]+$/i.test(lab);
}
function mzLookupRecipeName(id, names) {
  if (!id) return "";
  const map = names || (S.carnetPlan && S.carnetPlan.names) || {};
  if (map[id]) return map[id];
  const list = S.recipes || [];
  const r = list.find(x => x && (x.legacy_id === id || x.id === id || ("c-" + x.id) === id));
  if (r && r.name) return r.name;
  if (typeof CK !== "undefined" && CK.ready) {
    try {
      const n = cj(`(()=>{const r=recipes[${JSON.stringify(id)}];return r&&r.name||"";})()`);
      if (n) return n;
    } catch (_) {}
  }
  return "";
}
function mzPolishSlots(sl) {
  const out = {};
  for (const [k, x] of Object.entries(sl || {})) {
    if (!x) { out[k] = x; continue; }
    const id = x.s && x.s.id;
    const name = mzLabelLooksLikeId(x.name, id) ? (mzDishName(x.s) || "") : x.name;
    out[k] = Object.assign({}, x, { name });
  }
  return out;
}
function mzPushNamesIntoCarnet() {
  const names = (S.carnetPlan && S.carnetPlan.names) || {};
  if (!CK.ready || !Object.keys(names).length) return;
  try {
    cev(`(()=>{const N=${JSON.stringify(names)};
      for (const w of Object.values(menu.weeks||{})) {
        for (const s of Object.values(w||{})) {
          if (!s || !s.id) continue;
          if (N[s.id]) s.label = N[s.id];
          else if (s.label === s.id) delete s.label;
        }
      }
    })()`);
  } catch (_) {}
}
function mzDishName(s, names, day, slot) {
  if (!s || s.__removed) return "";
  if (s.note) return String(s.note);
  if (s.left) return "Restes : " + String(s.left);
  const id = s.id || "";
  const fromBook = mzLookupRecipeName(id, names);
  if (fromBook) return fromBook;
  const lab = String(s.label || "").trim();
  if (lab && !mzLabelLooksLikeId(lab, id)) return lab;
  if (s.recipe_id && typeof mealName === "function") {
    const n = mealName(s);
    if (n && n !== "Recette") return n;
  }
  if (day && slot && typeof mealName === "function" && typeof mealAt === "function") {
    const n = mealName(mealAt(day, slot));
    if (n && n !== "Recette") return n;
  }
  return id ? "Repas prévu" : "";
}
function weekSlotsFilled(o) {
  return !!(o && Object.values(o).some(x => x && (x.name || x.note || x.left)));
}
function slotViewRemoved(x) {
  return !!(x && (x.removed || (x.s && x.s.__removed)));
}
function mealStateRank(s) {
  if (!s) return 0;
  if (MEAL_STATES.includes(s.mealState)) return MEAL_STATES.indexOf(s.mealState);
  if (s.shopBought) return 3;
  if (s.lock) return 2;
  if (s.keep) return 1;
  return 0;
}
function mzSlotTime(s) {
  if (!s) return 0;
  return Number(s.stAt || s.edAt || s.rmAt) || 0;
}
function mzPickStateSlot(a, b) {
  const at = Number(a && a.stAt) || 0, bt = Number(b && b.stAt) || 0;
  if (at !== bt) return at > bt ? (a || b) : (b || a);
  const ar = mealStateRank(a), br = mealStateRank(b);
  if (ar !== br) return ar >= br ? (a || b) : (b || a);
  const ae = mzSlotTime(a), be = mzSlotTime(b);
  if (ae !== be) return ae > be ? (a || b) : (b || a);
  return a || b;
}
function mzStatusHoldLsKey() {
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return "demo_repas__mz_status_hold";
  } catch (_) {}
  return "mz_status_hold";
}
function mzHeldStatus(k) {
  const id = rWeek + "|" + k;
  window.mzStatusHold = window.mzStatusHold || {};
  let h = window.mzStatusHold[id];
  if (!h || !h.state) {
    try {
      const bag = (typeof LS !== "undefined" && LS.get(mzStatusHoldLsKey(), {})) || {};
      h = bag[id];
      if (h && h.state) window.mzStatusHold[id] = h;
    } catch (_) {}
  }
  if (!h || !h.state) return "";
  if (h.at && Date.now() - h.at > 7 * 86400000) return "";
  let live = null;
  try { if (CK.ready) live = cj(`W()[${JSON.stringify(k)}]`); } catch (_) {}
  const liveSt = mealState(live);
  if (liveSt && liveSt !== h.state) {
    const liveAt = Number(live && (live.stAt || live.edAt)) || 0;
    if (!h.at || liveAt >= h.at) return liveSt;
  }
  const plan = ((S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[rWeek]) || {})[k];
  if (plan && mealState(plan) === h.state) {
    try {
      delete window.mzStatusHold[id];
      const bag = (typeof LS !== "undefined" && LS.get(mzStatusHoldLsKey(), {})) || {};
      delete bag[id];
      if (typeof LS !== "undefined") LS.set(mzStatusHoldLsKey(), bag);
    } catch (_) {}
    return h.state;
  }
  if (typeof repasDemoMode === "function" && repasDemoMode() && liveSt) return liveSt;
  return h.state;
}
function mergeSlotViews(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const out = {};
  for (const k of keys) {
    const x = a && a[k], y = b && b[k];
    if (slotViewRemoved(x) || slotViewRemoved(y)) {
      const gone = slotViewRemoved(x) ? x : y;
      const live = slotViewRemoved(x) ? y : x;
      const liveFill = live && (live.name || live.note || live.left || slotViewFilled(live));
      if (liveFill && mzSlotTime(live && live.s) > mzSlotTime(gone && gone.s)) {
        out[k] = Object.assign({}, live, { removed: false });
        continue;
      }
      out[k] = Object.assign({}, gone || {}, {
        removed: true,
        s: { __removed: true },
        name: "",
        note: "",
        left: "",
        ent: "",
        des: ""
      });
      continue;
    }
    const xf = x && (x.name || x.note || x.left), yf = y && (y.name || y.note || y.left);
    if (xf && yf) {
      const pick = mzPickStateSlot(x && x.s, y && y.s) === (y && y.s) ? y : x;
      const id = (pick.s && pick.s.id) || (x.s && x.s.id) || (y.s && y.s.id);
      const xn = mzLabelLooksLikeId(x.name, id) ? "" : x.name;
      const yn = mzLabelLooksLikeId(y.name, id) ? "" : y.name;
      out[k] = Object.assign({}, pick, { name: xn || yn || mzDishName(pick.s) || "", note: x.note || y.note, left: x.left || y.left });
    } else out[k] = xf ? x : (yf ? y : x || y);
  }
  return out;
}
function mzPushPlanIntoCarnet(opts) {
  const weeks = S.carnetPlan && S.carnetPlan.weeks;
  if (!CK.ready || !weeks || !S.carnetPlan.updatedAt) return;
  const cloudHousehold = typeof mzCloudActive === "function" && mzCloudActive() && !(typeof repasDemoMode === "function" && repasDemoMode());
  if (cloudHousehold && (!opts || !opts.afterCloud) && !CK.shopSynced) return;
  try {
    cev(`(()=>{const remote=${JSON.stringify(weeks)};
      const hh=typeof householdCarnet==="function"&&householdCarnet();
      menu.weeks=menu.weeks||{};
      for(const [wk,slots] of Object.entries(remote||{})){
        const cur=menu.weeks[wk]||{};
        const out=Object.assign({},cur);
        for(const k of Object.keys(slots||{})){
          if(String(k).indexOf("__")===0)continue;
          const a=cur[k], b=(slots||{})[k];
          if(b==null) continue;
          if(hh&&!a&&!(typeof cmIntentOpen==="function"&&cmIntentOpen(wk,k))) continue;
          out[k]=(typeof MzMeals!=="undefined"&&MzMeals.mergeSlot)?MzMeals.mergeSlot(a,b):b;
        }
        if(Object.keys(out).length) menu.weeks[wk]=out;
      }
      if(typeof cmStoreMenuRaw==="function")cmStoreMenuRaw(menu);
      else if(typeof LS!=="undefined")LS.set("cm_menu",menu);})()`);
    window.mzPlanPushedAt = S.carnetPlan.updatedAt;
    window.mzPlanPushedWin = CK.frame.contentWindow;
  } catch (e) {}
}
function slotViewFilled(x) {
  return !!(x && (x.name || x.note || x.left || (x.s && (x.s.id || x.s.recipe_id || x.s.note || x.s.left || x.s.label))));
}
function mzSameDish(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id) return a.id === b.id;
  if (a.note && b.note) return String(a.note) === String(b.note);
  if (a.left && b.left) return String(a.left) === String(b.left);
  return false;
}
function mzEngineSlotView(planView, liveView) {
  if (liveView && slotViewFilled(liveView) && planView && slotViewFilled(planView) && !mzSameDish(planView.s, liveView.s)) return liveView;
  return null;
}
function mzAlignSheetToEngine(k, x) {
  if (!CK.ready) return x;
  try {
    const live = cj(`(()=>{const s=${slotJs(k)};if(!s||s.__removed)return null;const r=s.id&&recipes[s.id];return {s, name:(r&&r.name)||""};})()`);
    if (!live || !live.s) return x;
    const name = (live.name && !mzLabelLooksLikeId(live.name, live.s.id)) ? live.name : (mzDishName(live.s) || (x && x.name) || "");
    return Object.assign({}, x || {}, { s: live.s, name });
  } catch (_) { return x; }
}
let mzWeekSlotsCache = { wk: "", at: 0, sl: null };
function mzWeekSlotsInvalidate() { mzWeekSlotsCache = { wk: "", at: 0, sl: null }; }
function weekSlots(wk) {
  const key = String(wk || "").slice(0, 10);
  const now = Date.now();
  if (mzWeekSlotsCache.wk === key && mzWeekSlotsCache.sl && now - mzWeekSlotsCache.at < 160) {
    return mzWeekSlotsCache.sl;
  }
  const plan = weekSlotsFromPlan(wk);
  const meals = weekSlotsFromMeals(wk);
  let live = null;
  try {
    if (CK.ready) {
      cev(`curWeek=${JSON.stringify(wk)}`);
      live = cj(`(()=>{const w=(menu.weeks||{})[curWeek]||{},o={};for(const k of SLOT_ORDER){const s=w[k],gone=!!(s&&s.__removed);
        const cur=gone?null:s||null;
        const name=cur&&typeof slotDishName==="function"?slotDishName(cur):"";
        o[k]={s:cur,removed:gone,past:isPast(k),skip:skipped(k),
        name:name||"",
        kind:cur&&recipes[cur.id]?KIND_LABEL[kindOf(recipes[cur.id])]||"":"",
        left:cur&&!recipes[cur.id]&&cur.left?String(cur.left):"",note:cur&&!cur.id&&cur.note?String(cur.note):"",ent:cur&&cur.entree&&recipes[cur.entree]?recipes[cur.entree].name:"",des:cur&&cur.dessert&&recipes[cur.dessert]?recipes[cur.dessert].name:""};}return o;})()`);
    }
  } catch (_) { live = null; }
  const keys = new Set([...Object.keys(plan || {}), ...Object.keys(meals || {}), ...Object.keys(live || {})]);
  const out = {};
  for (const k of keys) {
    const p = plan && plan[k], m = meals && meals[k], l = live && live[k];
    /* Tombeau plan : ne pas ressusciter un créneau depuis un live/meals périmé. */
    if (p && (p.removed || (p.s && p.s.__removed))) {
      out[k] = p;
      continue;
    }
    let base = slotViewFilled(p) ? p : (slotViewFilled(m) ? m : l);
    const engine = mzEngineSlotView(p, l);
    if (engine) base = engine;
    else if (slotViewFilled(p) && l && slotViewFilled(l) && mzSameDish(p.s, l.s)) {
      const mergedS = (typeof MzMeals !== "undefined" && MzMeals.mergeSlot) ? MzMeals.mergeSlot(l.s, p.s) : (mzPickStateSlot(l.s, p.s) || p.s || l.s);
      const id = mergedS && mergedS.id;
      const lNice = l.name && !mzLabelLooksLikeId(l.name, id) ? l.name : "";
      base = Object.assign({}, p, {
        s: mergedS,
        name: lNice || p.name || mzDishName(mergedS) || "",
        kind: l.kind || p.kind,
        ent: l.ent || p.ent,
        des: l.des || p.des
      });
    }
    if (!base) base = p || m || l;
    if (base && slotViewFilled(base) && (!base.name || mzLabelLooksLikeId(base.name, base.s && base.s.id))) {
      base = Object.assign({}, base, { name: mzDishName(base.s) || base.name || "" });
    }
    out[k] = base;
  }
  const polished = mzPolishSlots(out);
  mzWeekSlotsCache = { wk: key, at: now, sl: polished };
  return polished;
}
function weekSlotsFromMeals(wk) {
  const o = weekSlotsFromPlan(wk);
  if (!Array.isArray(S.meals) || !S.meals.length) return o;
  const key = String(wk || "").slice(0, 10);
  const t = today();
  for (let i = 0; i < 7; i++) {
    const day = addDays(key, i), dn = RDAYS[i];
    for (const m of ["midi", "soir"]) {
      const k = dn + "|" + m;
      if (o[k] && (o[k].removed || (o[k].s && o[k].s.__removed))) continue;
      const row = S.meals.find(x => x && x.day === day && x.slot === m);
      if (!row) continue;
      const raw = String(row.label || "").trim();
      const isLeft = /^restes/i.test(raw);
      const name = raw.replace(/^restes\s*[·:–-]?\s*/i, "");
      const plan = o[k] && o[k].s && !o[k].s.household_id ? o[k].s : null;
      const planName = o[k] && o[k].name && !mzLabelLooksLikeId(o[k].name, plan && plan.id) ? o[k].name : "";
      const tableName = typeof mealName === "function" ? mealName(row) : "";
      const niceTable = tableName && tableName !== "Recette" ? tableName : "";
      const niceLabel = name && !mzLabelLooksLikeId(name, plan && plan.id) ? name : "";
      if (planName && planName !== "Repas prévu" && plan) {
        const planTime = Number(plan.edAt || plan.stAt || plan.rmAt) || 0;
        const mealsDisagree = niceTable && niceTable !== planName && niceTable !== "Recette";
        if (mealsDisagree && planTime === 0) {
          o[k] = Object.assign({}, o[k], {
            s: Object.assign({}, plan, { id: row.recipe_id || plan.id, label: niceTable }),
            name: niceTable
          });
        } else if (row.meal_state && o[k] && o[k].s) {
          const at = row.state_at ? Date.parse(row.state_at) : 0;
          const curAt = Number(o[k].s.stAt) || 0;
          const curRank = mealStateRank(o[k].s);
          const rowRank = MEAL_STATES.indexOf(row.meal_state);
          /* Un En courses périmé ne doit pas écraser Courses faites (bug liste réapparue). */
          if (rowRank >= 0 && rowRank < curRank && at <= curAt) {
            /* ignore stale downgrade */
          } else if (at && at >= curAt) {
            const lock = row.meal_state === "En courses" || row.meal_state === "Courses faites";
            const next = Object.assign({}, o[k].s, { mealState: row.meal_state, stAt: at, lock: lock || !!o[k].s.lock });
            if (row.meal_state === "Courses faites") next.shopBought = true;
            else if (row.meal_state === "En courses") delete next.shopBought;
            o[k].s = next;
          }
        }
        continue;
      }
      o[k] = {
        s: plan || mzMealsRowToSlot(row) || Object.assign({}, row, row.meal_state ? { mealState: row.meal_state, stAt: row.state_at ? Date.parse(row.state_at) : 0 } : {}),
        past: day < t,
        skip: false,
        name: planName || (isLeft ? "" : (niceLabel || niceTable)),
        kind: (o[k] && o[k].kind) || "",
        left: (o[k] && o[k].left) || (isLeft ? name : ""),
        note: (o[k] && o[k].note) || (!row.recipe_id && !isLeft && !plan ? name : ""),
        ent: (o[k] && o[k].ent) || "",
        des: (o[k] && o[k].des) || ""
      };
    }
  }
  return o;
}

VIEWS.repas = function () {
  if (!repasDemoMode() && !mzCloudActive()) return mzMode() === "demo"
    ? `<div class="empty"><strong>Disponible avec un vrai foyer.</strong>La semaine de repas utilise le Carnet de menus du foyer.</div>`
    : `<div class="empty"><strong>Connexion à votre foyer…</strong>La semaine de repas s'affiche dès que la connexion est rétablie.<div class="btns"><button type="button" class="btn" onclick="location.reload()">Réessayer</button></div></div>`;
  carnetBoot();
  /* Rafraîchir le plan hors peinture : le faire ici relançait softRender pendant le scroll. */
  if (typeof refreshCarnetPlan === "function" && Date.now() - (CK.planAt || 0) > 15000) {
    CK.planAt = Date.now();
    setTimeout(() => {
      if (view !== "repas") return;
      refreshCarnetPlan().then(() => { if (view === "repas") softRender(); }).catch(() => {});
    }, 0);
  }
  if ((!rGMealStatus || !rGMealStatus.ok) && Date.now() - ((rGMealStatus && rGMealStatus.at) || 0) > 8000 && typeof rScheduleGoogleMeals === "function") rScheduleGoogleMeals();
  if (CK.err && !(S.carnetPlan && S.carnetPlan.weeks)) return `<div class="empty"><strong>Repas indisponibles pour l'instant.</strong>${esc(CK.err)}<div class="btns"><button class="btn primary" type="button" data-act="rCarnetRetry">Réessayer</button><a class="btn" href="${CARNET_URL}">Ouvrir le Carnet</a></div></div>`;
  if (CK.ready) try {
    mzPushNamesIntoCarnet();
    if (!repasDemoMode()) mzPushPlanIntoCarnet({ afterCloud: !!CK.shopSynced });
    mzHydrateRecipesFromBook();
  } catch (_) {}
  let sl = weekSlots(rWeek);
  if (!sl) sl = weekSlotsFromPlan(rWeek);
  sl = mzPolishSlots(sl);
  const d = today(), cur = mondayOf(d);
  const filled = Object.values(sl).filter(x => x.s && x.name && !x.past), open = filled.filter(x => !x.s.lock);
  let out = `<div class="weeknav" style="margin-top:0"><button class="icon-btn plain" data-act="rWeek" data-v="-7" aria-label="Semaine précédente">${I.left}</button>
      <strong>${rWeek === cur ? "Cette semaine" : rWeek === addDays(cur, 7) ? "Semaine prochaine" : "Semaine du " + esc(fmtShort(rWeek))}</strong>
      <button class="icon-btn plain" data-act="rWeek" data-v="7" aria-label="Semaine suivante">${I.right}</button></div>
    <div class="r-actions"><button class="btn primary" type="button" data-act="rPropose">✨ Proposer ma semaine</button><button class="btn" type="button" data-act="mzNewRecipe">＋ Recette</button><button class="icon-btn" type="button" data-act="rPrefs" aria-label="Réglages de la proposition" title="Réglages de la proposition">⚙️</button></div>${rGMealNeedsAttention() ? `<p class="r-sync">⚠️ ${esc(rGoogleMealsHint())} <button type="button" class="linkbtn small" data-act="rGoogleMeals">Mettre à jour maintenant</button></p>` : ""}`;
  for (let i = 0; i < 7; i++) {
    const day = addDays(rWeek, i), dn = RDAYS[i];
    // jour passé sans rien de noté : une seule ligne repliée (on peut la déplier pour noter un repas)
    const pastEmpty = day < d && ["midi", "soir"].every(m => { const y = sl[dn + "|" + m]; return !y || (!y.name && !y.left && !y.note && !y.skip); });
    out += pastEmpty
      ? `<details class="day-card past-empty" data-day="${dn}"><summary><b>${dn}</b><span>${esc(fmtShort(day))}</span><em>rien noté</em></summary>`
      : `<section class="day-card ${day === d ? "today" : ""}" data-day="${dn}"><header><h3>${dn}<span>${esc(fmtShort(day))}</span></h3></header>`;
    for (const m of ["midi", "soir"]) {
      const k = dn + "|" + m, x = sl[k] || { s: null, name: "", past: false, skip: false, kind: "", left: "", note: "", ent: "", des: "" };
      const state = mzHeldStatus(k) || displayMealState(x.s, k);
      const pin = x.removed || !slotViewFilled(x) || !state ? "" : `<span class="keep r-meal-badge ${mealBadgeClass(state)}" aria-label="État : ${esc(state)}">${mealBadgeLabel(state)}</span>`;
      if ((x.left || x.note) && !x.name) {
        out += `<button type="button" class="slot ${x.past ? "past" : ""}" data-act="rSlot" data-v="${esc(k)}"><b>${m === "midi" ? "Midi" : "Soir"}</b><span class="what">${x.note ? `✏️ ${esc(x.note)}` : `🥡 Restes<br><span class="muted small">${esc(x.left)}</span>`}</span>${pin || `<span class="keep left">${x.note ? "✏️" : "🥡"}</span>`}</button>`;
        continue;
      }
      out += `<button type="button" class="slot ${x.past ? "past" : ""}" data-act="rSlot" data-v="${esc(k)}">
        <b>${m === "midi" ? "Midi" : "Soir"}</b>
        <span class="what ${x.name ? "" : "none"}">${x.name ? esc(x.name) + rAfTag(x.s && x.s.id) + (x.kind ? ` <span class="muted small">· ${esc(x.kind)}</span>` : "") + (x.ent || x.des ? `<br><span class="muted small">${[x.ent && "entrée : " + esc(x.ent), x.des && "dessert : " + esc(x.des)].filter(Boolean).join(" · ")}</span>` : "")
          : x.skip ? "Pas de repas prévu" : x.past ? `<span class="muted small">— noter ce qu'on a mangé</span>` : "Choisir"}</span>
        ${pin}</button>`;
    }
    out += pastEmpty ? `</details>` : `</section>`;
  }
  const legendHtml = MEAL_STATES.map(st => `<span class="r-legend-item"><i class="r-meal-badge ${mealBadgeClass(st)}">${mealBadgeLabel(st)}</i><small>${({"Proposé":"À valider","Gardé":"Confirmé","En courses":"À acheter","Courses faites":"Coché au caddie","Terminé":"Cuisiné"})[st]}</small></span>`).join("");
  out += `<details class="r-legend-fold"><summary>ℹ️ Aide et légende</summary><p class="muted small" style="margin:0 2px 8px">Touchez un repas pour sa fiche. Appui long pour en changer, le retirer ou le déplacer.</p><div class="r-legend" aria-label="Légende des états des repas">${legendHtml}</div></details>`;
  return out;
};

/* ---------- sheets ---------- */
function rProposeSheet() {
  openSheet("Proposer ma semaine", `
    <p class="muted small" style="margin-top:6px">Le Carnet choisit selon vos réglages : favoris, végé et poisson, viandes de la semaine, soirs légers, sans répéter les recettes des dernières semaines.</p>
    <form data-form="rPropose">
      <div class="field"><span class="label">1. Quels repas remplir ?</span>${chipsHtml("rfill", [["empty", "Seulement les cases vides"], ["all", "Tout refaire"]], "empty")}
        <p class="muted small" style="margin:6px 2px 0">« Tout refaire » ne touche jamais aux repas <b>✓ Gardés</b> ni à ceux déjà <b>🛒 dans les courses</b>.</p></div>
      <div class="field"><span class="label">2. Et la liste de courses ?</span>${chipsHtml("rmode", [["draft", "Je choisirai repas par repas"], ["lock", "Tout mettre dans les courses"]], "draft")}
        <p class="muted small" style="margin:6px 2px 0">« Repas par repas » : rien ne part aux courses maintenant ; vous touchez ensuite chaque repas pour l'ajouter.</p></div>
      <p class="muted small">Le choix en <b>bleu avec ✓</b> est celui qui sera appliqué.</p>
      <div class="sheet-sticky btns"><button class="btn primary block" type="submit">Proposer</button></div>
    </form>`);
}
function rPrefsSheet() {
  const p = cj("menu.prefs"), styles = cj("DAY_STYLES");
  openSheet("Réglages de la proposition", `
    <form data-form="rPrefs">
      <div class="inline" style="justify-content:space-between;margin-top:10px"><span>Repas végétariens par semaine</span><span class="inline"><button type="button" class="icon-btn" data-act="rNum" data-v="veg:-1">−</button><strong id="rp-veg" style="min-width:2ch;text-align:center">${p.veg}</strong><button type="button" class="icon-btn" data-act="rNum" data-v="veg:1">+</button></span></div>
      <div class="inline" style="justify-content:space-between;margin-top:10px"><span>Repas poisson par semaine</span><span class="inline"><button type="button" class="icon-btn" data-act="rNum" data-v="fish:-1">−</button><strong id="rp-fish" style="min-width:2ch;text-align:center">${p.fish}</strong><button type="button" class="icon-btn" data-act="rNum" data-v="fish:1">+</button></span></div>
      <label class="switch"><span><strong>Privilégier les repas légers le soir</strong></span><input type="checkbox" name="lightEve" ${p.lightEve ? "checked" : ""}></label>
      <label class="switch"><span><strong>Varier les viandes sur la semaine</strong></span><input type="checkbox" name="varyMeat" ${p.varyMeat ? "checked" : ""}></label>
      <div class="field"><span class="label">Pas de repas le midi</span>${chipsHtml("rskip", RDAYS.map(d => [d, d.slice(0, 3) + "."]), p.skip || [], true)}</div>
      <div class="field"><span class="label">Style de chaque jour</span>${RDAYS.map(d => `<label class="inline" style="justify-content:space-between;margin-top:6px"><span class="small">${d}</span><select class="input" name="st-${d}" style="max-width:170px">${styles.map(([v, l]) => `<option value="${v}" ${((p.days || {})[d] || "") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`).join("")}</div>
      <label class="field"><span class="label">À éviter (séparés par des virgules)</span><input class="input" name="avoid" value="${esc(p.avoid || "")}" placeholder="Ex. champignons, céleri"></label>
      <p class="muted small">Ces réglages sont ceux du Carnet : ils valent pour tout le foyer.</p>
      <div class="sheet-sticky btns"><button class="btn primary block" type="submit">Enregistrer</button></div>
    </form>`, { veg: p.veg, fish: p.fish });
}
// Depuis l'accueil : le plat affiché (ce midi, ou ce soir après 15 h) ouvre sa fiche.
function openHomeMeal(day, slot) {
  if (!day || (slot !== "midi" && slot !== "soir")) return;
  if (!mzIsCloud()) { mealSheet(day, slot); return; }
  const open = () => {
    rWeek = mondayOf(day);
    mealSlotSheet(RDAYS[isoDay(day) - 1] + "|" + slot);
  };
  carnetBoot();
  if (CK.ready) { open(); return; }
  if (CK.err) { toast(CK.err); return; }
  toast("Ouverture du repas…");
  CK.waiters.push(() => { if (CK.ready) open(); });
}
function homeQty(q, u) {
  if (q == null || q === "") return "";
  const n = String(q).replace(".", ",");
  return !u || u === "pièce" ? n : n + " " + u;
}
function mzRecipePhotoUrlFromRow(r) {
  if (!r || !r.photo_path || typeof sb === "undefined" || !sb) return "";
  let pp = {};
  try { pp = JSON.parse(r.photo_path); } catch (_) { pp = { p: r.photo_path }; }
  const p = pp && pp.p;
  if (!p) return "";
  try {
    const u = sb.storage.from("recipe-photos").getPublicUrl(p).data.publicUrl;
    return u || "";
  } catch (_) { return ""; }
}
function mzRecipePhoto(r) {
  if (!r) return "";
  try {
    if (typeof CK !== "undefined" && CK.ready && typeof cj === "function") {
      const ids = [r.legacy_id, r.id].filter(Boolean);
      const s = cj(`(()=>{const ids=${JSON.stringify(ids)};
        if(typeof rPhotoSrc!=="function") return "";
        for(const id of ids){const a=rPhotoSrc(id);if(a)return a;const b=rPhotoSrc("c-"+id);if(b)return b;}
        return "";})()`);
      if (s) return s;
    }
  } catch (_) {}
  if (r.image) return r.image;
  return mzRecipePhotoUrlFromRow(r);
}
function mzHydrateRecipesFromBook() {
  if (!CK.ready) return;
  const list = (S.recipes && S.recipes.length) ? S.recipes : (typeof DEMO_RECIPES !== "undefined" ? DEMO_RECIPES : []);
  if (!list.length) return;
  const want = new Set();
  for (const w of Object.values((S.carnetPlan && S.carnetPlan.weeks) || {})) {
    for (const s of Object.values(w || {})) if (s && (s.id || s.recipe_id)) { want.add(s.id || s.recipe_id); if (s.recipe_id) want.add(s.recipe_id); }
  }
  try {
    for (const row of S.meals || []) if (row && row.recipe_id) want.add(row.recipe_id);
  } catch (_) {}
  try {
    const live = cj(`(()=>{const o={};for(const w of Object.values(menu.weeks||{}))for(const s of Object.values(w||{}))if(s&&s.id)o[s.id]=1;return o;})()`);
    Object.keys(live || {}).forEach(id => want.add(id));
  } catch (_) {}
  if (!want.size) return;
  const payload = {}, alias = {}, legacy = new Set(list.map(r => r && r.legacy_id).filter(Boolean));
  for (const r of list) {
    if (!r) continue;
    const keys = [r.legacy_id, r.id, r.id ? "c-" + r.id : ""].filter(Boolean);
    if (!keys.some(id => want.has(id))) continue;
    if (!(Array.isArray(r.ing) && r.ing.length) && !String(r.steps || "").trim()) continue;
    const row = { name: r.name || "", cat: r.cat || "Plat", time: r.time || 0, serves: r.serves || 4, ing: r.ing || [], steps: r.steps || "", image: r.image || null };
    for (const id of keys) if (want.has(id)) {
      payload[id] = row;
      if (r.legacy_id && id !== r.legacy_id && !legacy.has(id)) alias[id] = r.legacy_id;
    }
  }
  if (!Object.keys(payload).length) return;
  try {
    /* Un repas cite la recette par son identifiant de base : ce second nom renvoie à la vraie recette du Carnet.
       Il reste hors des listes et n'est jamais enregistré (sinon la recette apparaît deux fois). Les anciens doubles
       (identifiant de base, jamais reçus du serveur) sont repris de la même façon. */
    cev(`(()=>{const fill=${JSON.stringify(payload)},alias=${JSON.stringify(alias)};
      const full=r=>!!r&&(typeof recipeHasContent==="function"?recipeHasContent(r):!!(r.ing&&r.ing.length));
      const same=(a,b)=>JSON.stringify([a.ing,a.steps])===JSON.stringify([b.ing,b.steps]);
      const twins=Object.entries(recipes).filter(([id,r])=>r&&!r.cloudAuthor&&!alias[id]&&/^(c-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id));
      for(const [id,r] of twins){
        const t=Object.entries(recipes).filter(([k,x])=>x&&x.cloudAuthor&&x.name===r.name);
        const hit=t.find(([k,x])=>same(x,r))||t[0];if(hit)alias[id]=hit[0];
      }
      for(const [id,real] of Object.entries(alias)){
        const d=Object.getOwnPropertyDescriptor(recipes,id),o=d&&!d.get?d.value:null;
        if((d&&d.get)||(o&&o.cloudAuthor)||!full(recipes[real]))continue;
        if(o&&full(o)&&!same(o,recipes[real])&&typeof LS!=="undefined"){const k=LS.get("cm_alias_retires",{});k[id]=o;LS.set("cm_alias_retires",k);}
        Object.defineProperty(recipes,id,{configurable:true,enumerable:false,get(){return recipes[real];},set(v){recipes[real]=v;}});
      }
      for(const [id,row] of Object.entries(fill)){
        const cur=recipes[id];
        const hollow=!cur||(typeof recipeHasContent==="function"?!recipeHasContent(cur):!(cur.ing&&cur.ing.length));
        if(!hollow) continue;
        recipes[id]=Object.assign({},cur||{createdAt:new Date().toISOString()},row);
      }
      if(typeof LS!=="undefined")LS.set("cm_recipes",recipes);
    })()`);
  } catch (_) {}
}
function homeRecipeFromBook(id) {
  const list = S.recipes || (typeof DEMO_RECIPES !== "undefined" ? DEMO_RECIPES : []);
  const r = mzRx(list.find(x => x && (x.legacy_id === id || x.id === id || ("c-" + x.id) === id)));
  if (!r) return null;
  const steps = rCookNormSteps(r.steps);
  return {
    id: r.legacy_id || r.id,
    name: r.name || "Recette",
    ph: mzRecipePhoto(r),
    time: r.time || 0,
    serves: r.serves || 4,
    fav: !!r.fav,
    ing: (r.ing || []).filter(i => i && i.n).map(i => ({ n: String(i.n).trim(), qt: homeQty(i.q, i.u) })),
    steps
  };
}
function homeRecipeFromCarnet(id) {
  if (!CK.ready || !id) return null;
  return cj(`(()=>{
    const want=${JSON.stringify(id)};
    const key=recipes[want]?want:(recipes["c-"+want]?"c-"+want:Object.keys(recipes).find(k=>recipes[k]&&(k===want||recipes[k].legacy===want))||"");
    const r=(typeof rx==="function"?rx(key):recipes[key]); if(!r) return null;
    let steps=[]; try{steps=stepsFor(key).steps||[];}catch(e){}
    if(!steps.length) steps=String(r.steps||"").split("\\n").map(x=>x.trim()).filter(Boolean);
    steps=steps.map(x=>typeof x==="string"?x:(x&&(x.t||x.text))||"").filter(Boolean);
    const ing=(r.ing||[]).filter(i=>i&&i.n).map(i=>{const [q,u]=toBase(i.q,i.u); return {n:i.n.trim(),qt:q?fmt(q,u)||"":""};});
    return {id:key,name:r.name||"Recette",ph:(typeof rPhotoSrc==="function"?rPhotoSrc(key):"")||"",time:r.time||0,serves:r.serves||4,fav:!!r.fav,ing,steps};
  })()`);
}
function openMealSheet(title, html, extra) {
  openSheet(title, html, Object.assign({ fullScreen: true }, extra || {}));
}
function homeRecipeSheet(R) {
  if (!R) { toast("Cette recette n'est pas disponible."); return; }
  const ing = R.ing.length
    ? `<div class="list">${R.ing.map(i => `<div class="cx-item"><span class="nm">${typeof IngredientEmoji !== "undefined" ? IngredientEmoji.html(i.n) : ""} ${esc(i.n)}</span><span class="q">${esc(i.qt)}</span></div>`).join("")}</div>`
    : `<p class="muted">Aucun ingrédient renseigné.</p>`;
  const steps = R.steps.length
    ? `<ol style="padding-left:22px;display:flex;flex-direction:column;gap:10px;line-height:1.5">${R.steps.map(t => `<li>${esc(t)}</li>`).join("")}</ol>`
    : `<p class="muted">Aucune étape notée.</p>`;
  const livre = (S.recipes || (typeof DEMO_RECIPES !== "undefined" ? DEMO_RECIPES : [])).find(x => x && (x.id === R.id || x.legacy_id === R.id || "c-" + x.id === R.id));
  openMealSheet("Recette", `
    <section class="meal-compact mf">
      <div class="mf-hero${R.ph ? "" : " mf-vide"}">
        <div class="mf-photo">${R.ph ? `<img src="${esc(R.ph)}" alt="Photo du plat">` : `<span>🍽️</span>`}</div>
        <button type="button" class="mf-fav" data-act="rHomeFav" data-v="${esc(R.id)}" aria-pressed="${!!R.fav}" aria-label="Favori">${R.fav ? "★" : "☆"}</button>
      </div>
      <strong class="mf-nom">${esc(R.name)}</strong>
      <div class="mf-puces">${R.time ? `<span>⏱ ${R.time} min</span>` : ""}<span>${R.serves} personnes</span></div>
      <div class="mf-card"><h3>🛒 Ingrédients</h3>${ing}</div>
      <div class="mf-card"><h3>📝 Étapes</h3>${steps}</div>
    </section>
    <div class="sheet-sticky mf-bar${livre ? " deux" : " une"}">
      ${livre ? `<button type="button" class="btn" data-act="mzAddOpen" data-v="${esc(livre.id)}"><span>📅</span>Menu</button>` : ""}
      <button type="button" class="btn primary" data-act="rHomeCook" data-v="${esc(R.id)}"><span>👨‍🍳</span>Cuisiner</button>
    </div>`);
}
function rQuickSheet(k) {
  const x = (weekSlots(rWeek) || {})[k] || {};
  const [dn, m] = String(k || "").split("|");
  const title = `${dn || ""} ${m || ""}`;
  if (!slotViewFilled(x)) { mealSlotSheet(k); return; }
  const name = x.name || x.note || (x.left ? "Restes" : "Ce repas");
  openSheet(title, `<div class="mf r-menu">
    <p class="r-menu-nom">${esc(name)}</p>
    <div class="mf-liste">
      <button type="button" data-act="rChoose" data-v="${esc(k)}" data-r="main"><i>🔁</i>Choisir un autre plat</button>
      <button type="button" data-act="rMove" data-v="${esc(k)}"><i>📅</i>Déplacer ce repas</button>
      <button type="button" data-act="rLeft" data-v="${esc(k)}"><i>🥡</i>Restes</button>
      <button type="button" data-act="rNote" data-v="${esc(k)}"><i>✏️</i>Noter un repas</button>
    </div>
    <div class="mf-liste">
      <button type="button" class="mf-retirer" data-act="rRemoveChoose" data-v="${esc(k)}"><i>🗑️</i>Retirer ce repas</button>
    </div></div>`, { compact: true });
}
function rSlotHoldTarget(e) {
  if (view !== "repas" || (e.target && e.target.closest && e.target.closest("#sheet"))) return null;
  const b = e.target && e.target.closest && e.target.closest('.slot[data-act="rSlot"]');
  return b && b.dataset.v ? b : null;
}
function rAdoptMovedSlots(fromW, fromK, toW, toK) {
  if (!S.carnetPlan) S.carnetPlan = { weeks: {}, names: {} };
  S.carnetPlan.weeks = S.carnetPlan.weeks || {};
  const read = (w, k) => cj(`(()=>{const s=((menu.weeks||{})[${JSON.stringify(w)}]||{})[${JSON.stringify(k)}];return s==null?null:s;})()`);
  const write = (w, k, s) => {
    S.carnetPlan.weeks[w] = S.carnetPlan.weeks[w] || {};
    if (!s || s.__removed) {
      S.carnetPlan.weeks[w][k] = { __removed: true, rmAt: Number(s && s.rmAt) || Date.now() };
    } else {
      const copy = JSON.parse(JSON.stringify(s));
      copy.edAt = Date.now();
      delete copy.__removed;
      delete copy.rmAt;
      S.carnetPlan.weeks[w][k] = copy;
    }
  };
  write(fromW, fromK, read(fromW, fromK));
  write(toW, toK, read(toW, toK));
  if (typeof mzWeekSlotsInvalidate === "function") mzWeekSlotsInvalidate();
}
/** Persistance légère d’un déplacement : 2 créneaux (+ shopDays) via RPC dédiée, sans scanner tout le menu. */
async function rPersistRelocation(opts) {
  rSyncPlanFromCarnet();
  if (typeof repasDemoMode === "function" && repasDemoMode()) return true;
  if (!mzIsCloud()) return false;
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    window.mzFlushLastErr = { code: "offline", message: mzCloudFirst.MSG, offline: true };
    return false;
  }
  if (typeof loadSb === "function") await loadSb();
  const owner = S.hh && S.hh.carnet_user;
  const weeks = S.carnetPlan && S.carnetPlan.weeks;
  if (!sb || !owner || !weeks || !opts) return false;
  const fromBody = ((weeks[opts.fromW] || {})[opts.fromK]) || { __removed: true, rmAt: Date.now() };
  const toBody = ((weeks[opts.toW] || {})[opts.toK]) || { __removed: true, rmAt: Date.now() };
  let shopDays = null;
  try {
    shopDays = cj("Array.isArray(menu.shopDays)?menu.shopDays.slice():null");
  } catch (_) {}
  const payload = {
    p_slots: [
      { week: opts.fromW, key: opts.fromK, body: fromBody },
      { week: opts.toW, key: opts.toK, body: toBody }
    ],
    p_shop_days: Array.isArray(shopDays) ? shopDays : null
  };
  try {
    const { data, error } = await sb.rpc("commit_menu_slots", payload);
    if (error) {
      window.mzFlushLastErr = { code: error.code || "rpc", message: error.message || "Menu non enregistré" };
      return false;
    }
    if (!data || data.ok !== true) {
      window.mzFlushLastErr = {
        code: (data && (data.error || data.code)) || "rpc",
        message: (data && (data.message || data.error)) || "Menu non enregistré"
      };
      return false;
    }
    if (typeof cmAdoptRemote === "function" && data.menu) {
      try { cmAdoptRemote(data.menu, data.menu_rev, data.updated_at); } catch (_) {}
    }
    window.mzFlushLastErr = null;
    window.mzPlanSeen = data.updated_at || new Date().toISOString();
    if (CK.ready) {
      try {
        const proj = cev("typeof mealsPushFromCarnet==='function'?mealsPushFromCarnet():null");
        if (proj && typeof proj.then === "function") await proj;
      } catch (e) { console.warn("projection repas", e); }
    }
    if (typeof saveLocal === "function") try { saveLocal(); } catch (_) {}
    /* Pas de softRender ici : la feuille de déplacement est encore ouverte (pending),
       et rMoveFinishOk repeint la semaine juste après la fermeture. */
    rScheduleGoogleMeals();
    return true;
  } catch (e) {
    window.mzFlushLastErr = { code: (e && e.code) || "error", message: (e && e.message) || "Menu non enregistré" };
    return false;
  }
}
async function rApplyRelocation(opts) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    return mzCloudFirst.refuse();
  }
  if (!CK.ready) { toast("Le Carnet de menus charge encore…"); return { ok: false, code: "boot" }; }
  const res = cj(`typeof tryMealRelocation==="function"?tryMealRelocation(${JSON.stringify(opts)}):applyMealRelocation(${JSON.stringify(opts)})`);
  if (!res || res.needChoice) return res || { ok: false };
  if (!res.ok) {
    toast(res.code === "past" ? "Date passée." : res.code === "shop" ? "Déplacement annulé : les courses auraient changé de façon incohérente." : res.code === "same" ? "Même créneau." : "Déplacement impossible.");
    return res;
  }
  rAdoptMovedSlots(opts.fromW, opts.fromK, opts.toW, opts.toK);
  const ok = await rPersistRelocation(opts);
  if (!ok) {
    if (res.snap) {
      try { cev(`restoreMealSnap(${JSON.stringify(res.snap)})`); } catch (_) {}
      if (S.carnetPlan && res.snap.weeks) S.carnetPlan.weeks = JSON.parse(JSON.stringify(res.snap.weeks));
    }
    if (typeof saveLocal === "function") try { saveLocal(); } catch (_) {}
    softRender();
    if (typeof toast === "function") toast(mzFlushErrorToast(window.mzFlushLastErr));
    return { ok: false, code: "persist" };
  }
  return res;
}
mzAppuiLong({ cible: rSlotHoldTarget, ouvrir: b => rQuickSheet(b.dataset.v), annuler: () => { try { closeSheet(); } catch (_) {} } });
function openHomeRecipe(id) {
  if (!id) return;
  const show = () => homeRecipeSheet(homeRecipeFromCarnet(id) || homeRecipeFromBook(id));
  if (!mzIsCloud()) { homeRecipeSheet(homeRecipeFromBook(id)); return; }
  carnetBoot();
  if (CK.ready) { show(); return; }
  if (CK.err) { show(); return; }
  toast("Ouverture de la recette…");
  CK.waiters.push(() => { if (CK.ready) show(); });
}
function mzBookRecipe(id) {
  if (!id) return null;
  const list = S.recipes || [];
  return list.find(r => r && (r.legacy_id === id || r.id === id || ("c-" + r.id) === id)) || null;
}
function ingredientsFromBook(id, people, skip) {
  const r = mzRx(mzBookRecipe(id));
  if (!r || !Array.isArray(r.ing) || !r.ing.length) return [];
  const n = Number(people) || 4, serves = Number(r.serves) || 4, f = n / (serves || 4);
  const skipSet = new Set(skip || []);
  return r.ing.filter(i => i && i.n).map(i => {
    const u = i.u || "";
    const key = String(i.n).trim().toLowerCase() + "|" + u;
    const q = Number(i.q) || 0;
    return { key, n: String(i.n).trim(), qt: q ? homeQty(Math.round(q * f * 100) / 100, u) : "", on: !skipSet.has(key) && !(i.from && skipSet.has(i.from)) };
  });
}
function mzSlotPhoto(id) {
  if (!id) return "";
  try {
    if (CK.ready) {
      const s = cj(`(typeof rPhotoSrc==="function"&&rPhotoSrc(${JSON.stringify(id)}))||""`);
      if (s) return s;
    }
  } catch (_) {}
  const book = mzBookRecipe(id);
  const fromBook = mzRecipePhoto(book);
  return fromBook || "";
}
function mealSlotSheet(k) {
  rClearSheetStack();
  mzHydrateRecipesFromBook();
  try { if (CK.ready) cev(`curWeek=${JSON.stringify(rWeek)}`); } catch (_) {}
  let x = (weekSlots(rWeek) || {})[k] || { s: null, name: "", past: false, skip: false, kind: "", left: "", note: "", ent: "", des: "" };
  x = mzAlignSheetToEngine(k, x);
  const s = x.s, [dn, m] = String(k || "").split("|"), day = addDays(rWeek, RDAYS.indexOf(dn));
  const title = `${dn || ""} ${m || ""} · ${fmtShort(day)}`;
  const shown = mzPickStateSlot(s, ((weekSlotsFromPlan(rWeek) || {})[k] || {}).s) || s;
  const stNow = mzHeldStatus(k) || mealState(shown);
  try {
    const leftover = !!(x.left || (s && s.left));
    const noted = !!(x.note || (s && s.note)) && !(s && s.id);
    if ((leftover || noted) && !(s && s.id)) return rLeftShow(k, title, Object.assign({}, x, { left: x.left || (s && s.left) || "", note: x.note || (s && s.note) || "", stNow }));
    if (s && (s.id || s.label)) {
      const fromDish = mzDishName(s);
      if (fromDish && fromDish !== x.name) x = Object.assign({}, x, { name: fromDish });
      else if (!x.name || mzLabelLooksLikeId(x.name, s.id)) {
        x = Object.assign({}, x, { name: fromDish || (mzLabelLooksLikeId(s.label, s.id) ? "" : s.label) || "Recette" });
      }
    }
    if (x.past && !slotViewFilled(x)) return rNoteSheet(k);
    if (!slotViewFilled(x) && !(s && s.id)) {
      rPick = { k, role: "main", q: "" };
      if (!CK.ready) {
        openMealSheet(title, `<p class="muted" style="margin-top:8px">Choisissez un plat, notez le repas, ou indiquez des restes.</p>
          <div class="btns"><button type="button" class="btn primary" data-act="rChoose" data-v="${esc(k)}" data-r="main">Choisir une recette</button>
          <button type="button" class="btn" data-act="rNote" data-v="${esc(k)}">✏️ Noter un repas</button>
          <button type="button" class="btn" data-act="rLeft" data-v="${esc(k)}">🥡 Restes</button></div>
          <div class="sheet-sticky btns"><button type="button" class="btn block" data-act="closeSheet">Fermer</button></div>`);
        rNeedCarnet(() => { if ($("#sheet") && $("#sheet").open) mealSlotSheet(k); }, { toast: false });
        return;
      }
      return rPickSheet(title);
    }
  } catch (err) {
    console.warn("fiche repas", err);
    openMealSheet(title, `<p><strong>${esc(x.name || x.note || "Repas")}</strong></p><p class="muted">La fiche n’a pas pu s’ouvrir complètement. Refermez et retapez le repas.</p><div class="sheet-sticky btns"><button type="button" class="btn block" data-act="closeSheet">Fermer</button></div>`);
    return;
  }
  const dlg = $("#sheet"), inn = $("#sheetIn");
  const same = !!(dlg && dlg.open && ($("#sheetTitle") || {}).textContent === title);
  const st = dlg ? dlg.scrollTop : 0, si = inn ? inn.scrollTop : 0;
  let favorite = false, photo = "";
  if (s && s.id) {
    try { if (CK.ready) favorite = !!cj(`!!(recipes[${JSON.stringify(s.id)}]&&recipes[${JSON.stringify(s.id)}].fav)`); } catch (_) {}
    photo = mzSlotPhoto(s.id);
    const priv = S.carnetPlan && S.carnetPlan.priv && S.carnetPlan.priv[s.id];
    if (!favorite && priv && priv.fav) favorite = true;
  }
  const bought = stNow === "Courses faites" || stNow === "Terminé";
  const shopBtn = bought ? `<button type="button" class="btn" disabled><span>✓</span>Achetés</button>`
    : stNow === "En courses" ? `<button type="button" class="btn" data-act="rGoCourses"><span>🛒</span>Voir les courses</button>`
    : `<button type="button" class="btn meal-send-shop" data-act="rSendShop" data-v="${esc(k)}"><span>🛒</span>Courses</button>`;
  openMealSheet(title, `
    <section class="meal-compact mf">
      <div class="mf-hero${photo ? "" : " mf-vide"}">
        ${photo ? `<button type="button" class="mf-photo" data-act="rPhotoEdit" data-v="${esc(k)}" aria-label="Changer la photo"><img src="${esc(photo)}" alt=""></button>` : `<button type="button" class="mf-photo" data-act="rPhotoEdit" data-v="${esc(k)}"><span>🍽️</span>📷 Ajouter une photo</button>`}
        <button type="button" class="mf-fav" data-act="rFav" data-v="${esc(k)}" aria-pressed="${favorite}" aria-label="Favori">${favorite ? "★" : "☆"}</button>
      </div>
      <strong class="mf-nom">${esc(x.name)}${rAfTag(s && s.id)}</strong>
      ${stNow === "En courses" && mzShopSendStatus(k).phase !== "sent" ? `<div class="mf-card">${mealShopSendHtml(k, stNow)}</div>` : ""}
      <div class="mf-card"><div class="meal-ingredient-controls"><div class="meal-persons"><span>👥 Personnes</span><div class="meal-stepper"><button class="icon-btn" data-act="rServ" data-v="${esc(k)}" data-d="-1" aria-label="Une personne de moins">−</button><strong>${s.n || 4}</strong><button class="icon-btn" data-act="rServ" data-v="${esc(k)}" data-d="1" aria-label="Une personne de plus">+</button></div></div>
          <label class="meal-persons meal-portions"><span>🍽️ Portions</span><select class="input meal-portion-select" data-meal-portion="${esc(k)}" aria-label="Choisir les portions"><option value="1" ${mealPortionFactor(s)===1?'selected':''}>Normale ×1</option><option value="1.5" ${mealPortionFactor(s)===1.5?'selected':''}>Généreuse ×1,5</option><option value="custom" ${![1,1.5].includes(mealPortionFactor(s))?'selected':''}>${![1,1.5].includes(mealPortionFactor(s))?'Personnalisée '+String(mealPortionFactor(s)).replace('.',',')+'×':'Personnalisée…'}</option></select></label></div>
</div>
      ${ingBlock(k, s)}
      ${stNow === "En courses" && mzShopSendStatus(k).phase === "sent" ? `<div class="btns"><button type="button" class="btn block meal-bought-btn" data-act="rBought" data-v="${esc(k)}">Déjà acheté pour ce repas</button></div>` : ""}
      <details class="mf-plus"${x.ent || x.des ? " open" : ""}><summary>🍴 Entrée et dessert</summary><div class="meal-compose-grid">
        <div class="meal-compose-item meal-compose-main"><b>🍽️ Plat principal</b><span>${esc(x.name)}</span></div>
        <div class="meal-compose-item meal-compose-side"><b>🥗 Entrée</b>${x.ent ? `<span>${esc(x.ent)}</span><button class="linkbtn small" data-act="rSide" data-v="${esc(k)}" data-r="entree">Retirer</button>` : `<button class="btn" data-act="rChoose" data-v="${esc(k)}" data-r="entree">+ Ajouter une entrée</button>`}</div>
        <div class="meal-compose-item meal-compose-side"><b>🍰 Dessert</b>${x.des ? `<span>${esc(x.des)}</span><button class="linkbtn small" data-act="rSide" data-v="${esc(k)}" data-r="dessert">Retirer</button>` : `<button class="btn" data-act="rChoose" data-v="${esc(k)}" data-r="dessert">+ Ajouter un dessert</button>`}</div>
      </div></details>
      <details class="mf-plus"><summary>⋯ Autres actions</summary>
        <p class="mf-groupe">La recette</p>
        <div class="mf-liste">
          <button type="button" data-act="rRecipe" data-v="${esc(k)}"><i>📖</i>Voir la recette</button>
          ${rCanCorrect() ? `<button type="button" data-act="rCorrect" data-v="${esc(k)}" data-tab="ing"><i>✏️</i>Modifier la recette</button>` : `<details class="mf-sous"><summary><i>✏️</i>Modifier la recette</summary>
            <button type="button" data-act="rQuantities" data-v="${esc(k)}"><i></i>Les quantités</button>
            <button type="button" data-act="rEditIngredients" data-v="${esc(k)}"><i></i>La liste des ingrédients</button>
            <button type="button" data-act="rVariant" data-v="${esc(k)}"><i></i>En faire une copie à mon goût</button>
          </details>`}
          <button type="button" data-act="rRename" data-v="${esc(k)}"><i>🔤</i>Renommer</button>
        </div>
        <p class="mf-groupe">Ce repas</p>
        <div class="mf-liste">
          <button type="button" data-act="rChoose" data-v="${esc(k)}" data-r="main"><i>🔁</i>Choisir un autre plat</button>
          <button type="button" data-act="rReroll" data-v="${esc(k)}"><i>🎲</i>Proposer un autre plat</button>
          <button type="button" class="mf-retirer" data-act="rRemoveChoose" data-v="${esc(k)}"><i>🗑️</i>Retirer ce repas</button>
        </div>
        ${mealShopStatesHtml(k, stNow)}</details>
    </section>
    <div class="sheet-sticky mf-bar">
      <button type="button" class="btn" data-act="rMove" data-v="${esc(k)}"><span>📅</span>Déplacer</button>
      ${shopBtn}
      <button type="button" class="btn primary" data-act="rCook" data-v="${esc(k)}"><span>👨‍🍳</span>Cuisiner</button>
    </div>`);
  if (same && dlg) { dlg.scrollTop = st; if (inn) inn.scrollTop = si; }
}
// Fenêtre de retrait persistante : revenir à la fiche seulement avec « Fermer ».
let rRemoveContext = null;
function rRemoveChooseSheet(k) {
  if (!rRemoveContext || rRemoveContext.k !== k) rRemoveContext = {k, week:rWeek, all:false};
  const x = weekSlots(rWeek)[k], slot = x && x.s;
  const hasMain = !!(slot && x.name), hasEntree = !!(slot && slot.entree), hasDessert = !!(slot && slot.dessert);
  const empty = !hasMain && !hasEntree && !hasDessert;
  const buttons = empty ? `<p class="muted" role="status">Aucun élément restant dans ce repas.</p>` : `
    ${hasMain ? `<button type="button" class="btn block" data-act="rRemovePart" data-v="${esc(k)}" data-r="main">🍽️ Plat principal · ${esc(x.name)}</button>` : ""}
    ${hasEntree ? `<button type="button" class="btn block" data-act="rRemovePart" data-v="${esc(k)}" data-r="entree">🥗 Entrée · ${esc(x.ent || "Entrée")}</button>` : ""}
    ${hasDessert ? `<button type="button" class="btn block" data-act="rRemovePart" data-v="${esc(k)}" data-r="dessert">🍰 Dessert · ${esc(x.des || "Dessert")}</button>` : ""}
    <button type="button" class="btn danger block" data-act="rRemovePart" data-v="${esc(k)}" data-r="all">🗑️ Tout le repas</button>`;
  openMealSheet("Retirer un élément de ce repas", `<div class="meal-remove-choice">
    <p class="muted">Que souhaitez-vous retirer ?</p>
    ${slot && slot.lock ? `<p class="muted small">Ce repas est dans les courses. Le retirer enlève les ingrédients qui ne sont pas encore cochés. Ce qui est déjà dans le caddie, ou partagé avec un autre repas, reste.</p>` : ""}
    ${buttons}
  </div>`);
}
// the ingredients of this meal (dish, starter, dessert) for its number of people, computed like the Carnet's shopping list
function slotIngredients(k) {
  let list = null;
  if (CK.ready) {
    try {
      list = cj(`(()=>{const s=${slotJs(k)};if(!s)return[];const acc={},excl=(key)=>window.MzIngEvt?window.MzIngEvt.isExcluded(s,key):(Array.isArray(s.noIng)?s.noIng:[]).includes(key);
        const add=(rid)=>{const r=(typeof rx==="function"?rx(rid):recipes[rid]);if(!r)return;const n=(s.n||menu.people||4)*mealPortionFactor(s),f=n/(r.serves||4);
          for(const i of r.ing||[]){if(!i.n)continue;const[q,u]=toBase(i.q,i.u),key=norm(i.n)+"|"+u;
            if(!acc[key])acc[key]={key,n:i.n.trim(),u,q:0,from:i.from};acc[key].q+=q*ingMult(r,i,f*(r.serves||4));}};
        add(s.id);if(s.entree)add(s.entree);if(s.dessert)add(s.dessert);
        if(Array.isArray(s.ingCustom)&&s.ingCustom.length)return s.ingCustom.map(i=>({key:i.key,n:i.n,qt:typeof customIngredientQuantity==="function"?mealCustomQuantity(i.qt,s):i.qt||"",on:!excl(i.key)}));
        return Object.values(acc).map(i=>({key:i.key,n:i.n,qt:fmt(i.q,i.u)||"",on:!excl(i.key)&&!(i.from&&excl(i.from))}));})()`);
    } catch (_) { list = null; }
  }
  if (Array.isArray(list) && list.length) return list;
  const s = ((weekSlotsFromPlan(rWeek) || {})[k] || {}).s || ((weekSlots(rWeek) || {})[k] || {}).s || {};
  const skip = Array.isArray(s.noIng) ? s.noIng : [];
  const people = s.n || 4;
  return ingredientsFromBook(s.id, people, skip)
    .concat(ingredientsFromBook(s.entree, people, skip), ingredientsFromBook(s.dessert, people, skip));
}
function rFriendlyQty(qt){
  const t=String(qt||"");
  const m=t.match(/^\s*(\d+(?:[.,]\d+)?)\s*(tranches?|pièces?|unités?|oeufs?|œufs?)\s*$/i);
  if(!m)return t;
  return String(Math.max(0,Math.round(Number(m[1].replace(",",".")))))+" "+m[2];
}
function rEditIngredientsSheet(k) {
  rPushSheetBack(() => rRecipeSheet(k, "ing"), "recipe:" + k);
  const items=slotIngredients(k);
  const meta=cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];return {people:Number(s&&s.n)||Number(menu.people)||4,base:Number(r&&r.serves)||4,name:r&&r.name||"Recette",shared:!!(r&&r.shared)};})()`);
  openMealSheet("Modifier les ingrédients · "+meta.name, `<p class="muted small"><strong>Quantités de ce repas, pour ${meta.people} pers.</strong> La recette elle-même est écrite pour ${meta.base} pers.</p>
    <form id="rIngEditForm" data-k="${esc(k)}" data-n="${items.length}"><div id="rIngEditRows">${items.map((i,j)=>`<div class="field" style="display:flex;gap:8px;align-items:center;margin:8px 0"><span style="font-size:23px">${IngredientEmoji.html(i.n)}</span><input class="input" name="name${j}" aria-label="Ingrédient" value="${esc(i.n)}" style="flex:2;min-width:0"><input class="input" name="qty${j}" aria-label="Quantité" value="${esc(rFriendlyQty(i.qt))}" style="flex:1;min-width:0"><button type="button" class="btn" data-act="rIngDelete" aria-label="Supprimer">×</button></div>`).join("")}</div>
    <div class="btns"><button type="button" class="btn" data-act="rIngAdd">+ Ajouter un ingrédient</button></div>
    <p class="group-h">Enregistrer les modifications</p>
    <div class="r-save-options" style="display:grid;gap:8px">
      <label class="card" style="padding:12px"><input type="radio" name="saveMode" value="meal" checked> <strong>Enregistrer pour ce repas</strong><br><small>La recette originale reste inchangée.</small></label>
      ${rCanCorrect() ? `<button type="button" class="btn" data-act="rCorrect" data-v="${esc(k)}" data-tab="ing">✏️ Modifier la recette elle-même (quantités pour ${meta.base} pers.)</button><small class="muted">Pour tous les prochains repas. Les changements tapés ci-dessus n’y sont pas repris.</small>` : `<label class="card" style="padding:12px"><input type="radio" name="saveMode" value="original" ${meta.shared||rIsCorrected(rSlotRecipeId(k))?'disabled':''}> <strong>Enregistrer sur la recette existante</strong><br><small>Met à jour la recette pour tous ses futurs usages.</small></label>
      <label class="card" style="padding:12px"><input type="radio" name="saveMode" value="variant"> <strong>Créer une nouvelle variante</strong><br><small>Conserve la recette originale.</small></label>`}
    </div>
    <div class="sheet-sticky btns"><button type="button" class="btn" data-act="rRecipeTab" data-v="${esc(k)}" data-tab="ing">Annuler</button><button type="submit" class="btn primary">✓ Enregistrer</button></div></form>`);
}

function rPaintIngTick(b) {
  const on = b.getAttribute("aria-pressed") !== "true";
  b.setAttribute("aria-pressed", String(on));
  b.classList.toggle("on", on);
  b.closest(".ing-emoji-row")?.querySelector(".ing-emoji-label")?.classList.toggle("on", on);
  const field = b.closest(".field"), label = field && field.querySelector(".label");
  if (label) label.textContent = label.textContent.replace(/\d+(?=\/\d+ cochés)/, field.querySelectorAll('[data-act="rIng"][aria-pressed="true"]').length);
}
/* Un seul enregistrement à la fois : les coches faites pendant l'envoi partent ensemble juste après (sinon le serveur les refuse). */
let rIngSaving = null, rIngAgain = false;
function rSaveIngTicks() {
  if (rIngSaving) { rIngAgain = true; return rIngSaving; }
  rIngSaving = (async () => {
    let ok = true;
    try {
      do { rIngAgain = false; ok = await carnetPersistSlot("", null, { quiet: true }); } while (rIngAgain);
    } finally { rIngSaving = null; }
    /* La fiche n'est pas rouverte, même en cas d'échec : le message le signale. */
    if (!ok && window.mzFlushLastErr?.code !== "demo") toast(mzFlushErrorToast(window.mzFlushLastErr));
  })();
  return rIngSaving;
}
function ingBlock(k, s) {
  let list = [];
  try { list = slotIngredients(k); } catch (_) {}
  const n = list.filter(i => i.on).length;
  const st = mealState(s);
  const onList = MEAL_LOCK_STATES.includes(st);
  const rows = list.length ? `<div class="card" style="padding:0">${list.map(i => `<div class="ing-emoji-row"><button type="button" class="shop-item ing-item ${i.on ? "on" : ""}" data-act="rIng" data-v="${esc(k)}" data-k="${esc(i.key)}" aria-pressed="${i.on}"><span class="box">${I.tick}</span></button><button type="button" class="ing-emoji-change" data-ing-emoji-name="${esc(i.n)}" title="Changer l’emoji de ${esc(i.n)}">${IngredientEmoji.html(i.n)}</button><span class="ing-emoji-label ${i.on ? 'on' : ''}">${esc(i.n)}</span><span class="ing-emoji-qty">${esc(i.qt)}</span></div>`).join("")}</div>` : `<p class="muted small">Pas d'ingrédients notés pour cette recette.</p>`;
  return `<p class="group-h" style="margin-top:20px">Les courses</p><div class="field" style="margin-top:0"><span class="label">${list.length ? `Ingrédients pour ${s.n || 4} pers. · ${n}/${list.length} cochés` : "Ingrédients"}</span>
    <p class="muted small" style="margin:2px 0 6px">${onList ? "Décochez ce que vous avez déjà : seuls les ingrédients cochés restent dans la liste." : "Décochez ce que vous avez déjà. Ils partiront dans la liste quand le repas passera « En courses »."}</p>
    ${rows}</div>
    <div class="meal-quick-add">
      <p class="group-h">Ajouter à ce repas</p>
      <div class="meal-quick-row"><input class="input" name="qn" maxlength="80" placeholder="Ingrédient" autocomplete="off" aria-label="Ingrédient à ajouter"><input class="input" name="qq" maxlength="40" placeholder="Quantité" autocomplete="off" aria-label="Quantité"><button type="button" class="btn primary" data-act="rQuickIng" data-v="${esc(k)}">Ajouter</button></div>
      <p class="muted small">${onList ? "La ligne arrive tout de suite dans la liste de courses." : "La ligne rejoint ce repas. Elle partira aux courses avec lui."}</p>
    </div>`;
}
// Fiche cuisine Maisonnée : les données restent celles du Carnet embarqué.
let rRecipeTab = "ing";
const rSheetStack = [];
function rClearSheetStack() { rSheetStack.length = 0; }
function rPushSheetBack(fn, tag) {
  if (typeof fn !== "function") return;
  if (tag) fn._to = tag;
  rSheetStack.push(fn);
}
function rBackToMeal(k) {
  rPushSheetBack(() => {
    const x = (typeof weekSlots === "function" && weekSlots(rWeek) || {})[k];
    if (x && (typeof slotViewFilled === "function" ? slotViewFilled(x) : (x.name || x.note || x.left))) mealSlotSheet(k);
    else { rClearSheetStack(); const d = document.querySelector("#sheet"); if (d && d.open) d.close(); }
  });
}
function rHandleSheetBack() {
  if (rCookSession && rCookRecipeVisible) { rCookRestore(); return true; }
  if (rRemoveContext && document.querySelector("#sheetTitle")?.textContent.includes("Retirer un élément de ce repas")) {
    const ctx = rRemoveContext; rRemoveContext = null;
    rWeek = ctx.week;
    if (ctx.all) { rClearSheetStack(); const d = document.querySelector("#sheet"); if (d && d.open) d.close(); if (typeof render === "function") render(); return true; }
    const x = weekSlots(rWeek)[ctx.k];
    if (x && x.s && x.name) mealSlotSheet(ctx.k);
    else if (x && x.s) { rPick = { k: ctx.k, role: "main", q: "" }; rPickSheet(); }
    else { rClearSheetStack(); const d = document.querySelector("#sheet"); if (d && d.open) d.close(); if (typeof render === "function") render(); }
    return true;
  }
  if (rSheetStack.length) { const fn = rSheetStack.pop(); fn(); return true; }
  return false;
}
document.addEventListener("click", e => {
  const btn = e.target.closest('[data-act="closeSheet"]');
  const sheet = document.querySelector("#sheet");
  const backdrop = sheet && e.target === sheet;
  if (!btn && !backdrop) return;
  if (!rHandleSheetBack()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
document.querySelector("#sheet")?.addEventListener("cancel", e => {
  if (!rHandleSheetBack()) return;
  e.preventDefault();
});
function rRecipeSheet(k, tab) {
  const top = rSheetStack[rSheetStack.length - 1];
  if (top && top._to === "recipe:" + k) rSheetStack.pop();
  if (!rSheetStack.length) rBackToMeal(k);
  if (tab) rRecipeTab = tab;
  mzHydrateRecipesFromBook();
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  let R = null;
  try {
    R = cj(`(()=>{const s=${slotJs(k)};const r=s&&(typeof rx==="function"?rx(s.id):recipes[s.id]);if(!r)return null;
    const n=(s.n||menu.people||4)*mealPortionFactor(s),f=n/(r.serves||4);
    const ing=Array.isArray(s.ingCustom)?s.ingCustom.filter(i=>i.n).map(i=>({n:i.n.trim(),qt:typeof customIngredientQuantity==="function"?mealCustomQuantity(i.qt,s):i.qt||""})):(r.ing||[]).filter(i=>i.n).map(i=>{const[q,u]=toBase(i.q,i.u);const qq=q*ingMult(r,i,f*(r.serves||4));return{n:i.n.trim(),qt:q?fmt(qq,u)||"":""};});
    let steps=[];try{steps=stepsFor(s.id).steps||[];}catch(e){steps=String(r.steps||"").split("\\n").filter(Boolean);}
    steps=steps.map(x=>typeof x==="string"?x:(x&&(x.t||x.text))||"").filter(Boolean).map(x=>CarnetEtapes.scaleStepText(x,f));
    return{id:s.id,name:r.name,ph:rPhotoSrc(s.id)||"",time:r.time||0,n,ing,steps,fav:!!r.fav,
      serves:r.serves||4,src:typeof r.source==="string"&&/^https?:/.test(r.source)?r.source:"",
      info:r.note||r.notes||r.description||"",wine:r.wine||r.wines||""};})()`);
  } catch (_) { R = null; }
  if (!R || (!(R.ing || []).length && !(R.steps || []).length)) {
    const id = (R && R.id) || (() => { try { return cj(`(()=>{const s=${slotJs(k)};return s&&s.id||"";})()`); } catch (_) { return ""; } })();
    const book = homeRecipeFromBook(id);
    if (book) R = Object.assign({}, book, { n: (R && R.n) || 4, fav: !!(R && R.fav), src: (R && R.src) || "", info: (R && R.info) || "", wine: (R && R.wine) || "" });
  }
  if (!R) return;
  const [dn,m]=k.split("|");
  const tabs=`<div class="btns" style="margin-top:14px;display:flex;gap:6px">${[["ing","🥕 Ingrédients"],["steps","📝 Étapes"],["info","ℹ️ Infos"]].map(([id,label])=>`<button class="btn ${rRecipeTab===id?"primary":""}" style="flex:1;padding:9px 4px" data-act="rRecipeTab" data-v="${esc(k)}" data-tab="${id}">${label}</button>`).join("")}</div>`;
  let body="";
  if(rRecipeTab==="ing") body=`<p class="muted small">Recette de référence : ${R.serves} personne(s). Repas prévu : ${R.n} personne(s). Les quantités affichées ci-dessous correspondent au repas prévu${cj(`(()=>{const s=${slotJs(k)};return s&&Array.isArray(s.ingCustom)?" (personnalisé)":""})()`)}.</p><div class="btns" style="margin-top:12px"><button class="btn primary block" data-act="rEditIngredients" data-v="${esc(k)}">✏️ Modifier les ingrédients et quantités</button></div>
    ${R.ing.length?`<div class="list">${R.ing.map(i=>`<div class="cx-item"><span class="nm"><button type="button" class="ing-emoji-change" data-ing-emoji-name="${esc(i.n)}" title="Changer l’emoji">${IngredientEmoji.html(i.n)}</button> ${esc(i.n)}</span><span class="q">${esc(i.qt)}</span></div>`).join("")}</div>`:`<p class="muted">Aucun ingrédient renseigné.</p>`}`;
  if(rRecipeTab==="steps") body=`<div class="btns" style="margin-top:12px"><button class="btn primary" data-act="rEditSteps" data-v="${esc(k)}">✏️ Ajouter / modifier les étapes</button></div>${R.steps.length?`<ol style="padding-left:22px;display:flex;flex-direction:column;gap:10px;line-height:1.5">${R.steps.map(t=>`<li>${esc(t)}</li>`).join("")}</ol>`:`<p class="muted">Aucune étape : ajoutez votre préparation.</p>`}${rVarBlock(k)}`;
  if(rRecipeTab==="info") body=`<div style="margin-top:14px">${R.info?`<p>${esc(typeof R.info==="string"?R.info:JSON.stringify(R.info))}</p>`:`<p class="muted">Aucune note enregistrée pour cette recette.</p>`}${R.wine?`<p>🍷 ${esc(typeof R.wine==="string"?R.wine:JSON.stringify(R.wine))}</p>`:""}${R.src?`<p><a href="${esc(R.src)}" target="_blank" rel="noopener">Recette d'origine ↗</a></p>`:""}<button class="btn" data-act="rRecipeOpen" data-v="${esc(k)}" data-id="${esc(R.id)}">Toutes les informations dans le Carnet ↗</button></div>`;
  openMealSheet(R.name,`
    <div data-recipe-detail="1" style="display:none"></div>
    ${R.ph?`<img src="${esc(R.ph)}" alt="" style="width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:14px;margin-top:6px">`:""}
    <p class="muted small" style="margin:8px 0">${esc(dn)} ${esc(m)}${R.time?` · ⏱ ${R.time} min`:""}</p>
    <div class="btns" style="align-items:center"><button class="btn" data-act="rRecipeServ" data-v="${esc(k)}" data-d="-1" ${R.n<=1?"disabled":""}>−</button><strong>${R.n} pers.</strong><button class="btn" data-act="rRecipeServ" data-v="${esc(k)}" data-d="1">+</button><button class="btn" data-act="rRecipeFav" data-v="${esc(k)}">${R.fav?"★ Favori":"☆ Favori"}</button></div>
    ${tabs}${(() => { try { return rModeChips(k, R.id); } catch (_) { return ""; } })()}${body}
    <div class="btns" style="margin-top:16px"><button class="btn primary" data-act="rCook" data-v="${esc(k)}">👨‍🍳 Cuisiner pas à pas</button><button class="btn" data-act="rRecipeOpen" data-v="${esc(k)}" data-id="${esc(R.id)}">Ouvrir dans le Carnet</button></div>
    <div class="sheet-sticky btns"><button class="btn" data-act="rSlot" data-v="${esc(k)}">← Retour au repas</button><button class="btn" data-act="rChoose" data-v="${esc(k)}" data-r="main">Changer de recette</button></div>`);
}
/* Recette corrigée par le foyer : les éditeurs ci-dessous écrivent dans l'original et se préremplissent avec ce qui est affiché.
   Ils recopieraient donc la correction dans l'original : on les ferme pour ces recettes, jusqu'à l'éditeur de corrections. */
function rIsCorrected(id) { try { return !!id && !!cev(`typeof rx==="function"&&!!(rx(${JSON.stringify(id)})||{}).corr`); } catch (_) { return false; } }
function rSlotRecipeId(k) { try { return cj(`(()=>{const s=${slotJs(k)};return s&&s.id||""})()`); } catch (_) { return ""; } }
/* Corrections activées pour le foyer : toute modification durable d'une recette passe par l'éditeur de corrections.
   L'original ne change pas et aucune copie n'est créée. */
function rCanCorrect() { try { if (!mzCorr || mode !== "cloud" || !window.CarnetEditeur) return false; mzCorr.reread(); return mzCorr.canEdit(); } catch (_) { return false; } }
async function mzOpenCorrection(k, tab) {
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const id = rSlotRecipeId(k);
  if (!id) return;
  if (!sb || !user) { toast("Connectez-vous pour modifier la recette."); return; }
  const info = cj(`(()=>{const r=recipes[${JSON.stringify(id)}];return r?{shared:!!r.shared,modes:r.modes||null}:null;})()`);
  if (!info) return;
  if (info.shared) { alert("Cette recette est partagée en lecture seule. Personnalisez-la dans le Carnet de menus."); return; }
  let catalog = { recipes: {} };
  try { const x = await fetch("../etapes-detaillees.json", { cache: "no-cache" }); if (x.ok) catalog = await x.json(); } catch (_) { toast("Modification impossible hors connexion."); return; }
  return CarnetEditeur.open({ sb, userId: user.id, key: id, catalog, ownModes: info.modes, client: "maison", tab,
    onSaved: async () => {
      try { await cev(`(async()=>{if(cloud.user)await cmCorrectionsRefresh(await sbc(),cloud.user.id);})()`); } catch (e) { console.warn("corrections carnet", e); }
      await mzCorrectionsRefresh();
      if (typeof render === "function") render();
    },
    onClose: changed => { if (changed) rRecipeSheet(k, tab === "modes" ? "steps" : tab || "ing"); }
  });
}
function rBlockCorrected(id) {
  if (!rIsCorrected(id)) return false;
  alert("Cette recette est corrigée par le foyer. Sa modification arrivera avec l'éditeur de corrections ; pour ce repas, modifie seulement ses ingrédients.");
  return true;
}
function rEditStepsSheet(k) {
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  if (rCanCorrect()) { mzOpenCorrection(k, "steps"); return; }
  if (rBlockCorrected(rSlotRecipeId(k))) return;
  rPushSheetBack(() => rRecipeSheet(k, "steps"), "recipe:" + k);
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const data=cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];if(!r)return null;return{id:s.id,name:r.name,steps:String(r.steps||"").split("\\n").map(x=>x.trim()).filter(Boolean),display:stepsFor(s.id).steps||[],shared:!!r.shared};})()`);
  if(!data)return;
  if(data.shared){alert("Cette recette est partagée en lecture seule. Personnalisez-la dans le Carnet de menus.");return;}
  // Les étapes détaillées du catalogue sont parfois distinctes de r.steps : préremplir avec les étapes visibles.
  const steps=data.display.length?data.display:data.steps;
  openMealSheet("Modifier les étapes · "+data.name,`<p class="muted small">Les étapes enregistrées seront utilisées dans Maisonnée et Carnet de menus. Vous pouvez les réordonner.</p>
    <form id="rStepsForm" data-k="${esc(k)}" data-id="${esc(data.id)}"><div id="rStepsRows">${steps.map(t=>rStepRow(t)).join("")}</div>
    <button type="button" class="btn" data-act="rStepAdd">+ Ajouter une étape</button>
    <div class="sheet-sticky btns"><button type="button" class="btn" data-act="rRecipeTab" data-v="${esc(k)}" data-tab="steps">Annuler</button><button class="btn primary" type="submit">Enregistrer les étapes</button></div></form>`);
}
/* ---------- Variantes de cuisson à soi (air fryer, autocuiseur…) : rangées dans la recette (r.modes), synchronisées avec le Carnet ---------- */
const RVAR_MODES=[["airfryer","Air fryer"],["autocuiseur","Autocuiseur"],["four","Four"],["poele","Poêle"]];
/* Réglages air fryer publiés pour l'agenda de Home Assistant (voir migration 0046) : { recipes: { "<nom normalisé>": { name, temp, min } } }.
   Seuls le nom, la température et la durée sont publiés ; l'agenda les lit pour « Préparer la friteuse ». */
const RFRY_PUB = "https://cluqleqbbidozpioekog.supabase.co/storage/v1/object/public/friteuse/variantes.json";
const rNormName = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
async function mzPublishFryer(recipeId) {
  try {
    if (typeof repasDemoMode === "function" && repasDemoMode()) return;
    if (typeof loadSb === "function") await loadSb();
    if (typeof sb === "undefined" || !sb || !sb.storage) return;
    const r = cj(`(()=>{const r=recipes[${JSON.stringify(recipeId)}];if(!r)return null;const a=r.modes&&r.modes.airfryer;return{name:String(r.name||""),af:a&&a.temp&&a.min?{temp:a.temp,min:a.min}:null};})()`);
    if (!r || !r.name) return;
    let cur = { v: 1, recipes: {} };
    try { const x = await fetch(RFRY_PUB + "?t=" + Date.now(), { cache: "no-store" }); if (x.ok) { const j = await x.json(); if (j && j.recipes) cur = j; } } catch (_) {}
    const key = rNormName(r.name);
    if (r.af) cur.recipes[key] = { name: r.name, temp: r.af.temp, min: r.af.min }; else delete cur.recipes[key];
    cur.updated = new Date().toISOString().slice(0, 10);
    const { error } = await sb.storage.from("friteuse").upload("variantes.json", new Blob([JSON.stringify(cur)], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "60" });
    if (error) console.warn("mzPublishFryer", error.message);
  } catch (e) { console.warn("mzPublishFryer", e); }
}

function rVarList(k){
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  return cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];if(!r)return null;const d=detailOf(r,s.id),um=r.modes||{};return{id:s.id,all:d?Object.entries(d.modes).map(([m,v])=>({m,label:v.label||m,mine:!!um[m]})):[]};})()`);
}
function rVarBlock(k){
  try{const v=rVarList(k);if(!v)return"";
    if(rCanCorrect())return `<div class="btns" style="margin-top:18px"><button class="btn" data-act="rCorrect" data-v="${esc(k)}" data-tab="modes">✏️ Modifier les cuissons</button></div>`;
    return `<h4 style="margin:18px 0 6px">Variantes de cuisson</h4>${v.all.length?`<div class="list">${v.all.map(x=>`<div class="cx-item"><span class="nm">${RCOOK_ICON[x.m]||"🍽️"} ${esc(x.label)}${x.mine?"":' <span class="muted small">(catalogue)</span>'}</span>${x.mine?`<span><button class="btn" data-act="rVarEdit" data-v="${esc(k)}" data-m="${esc(x.m)}" aria-label="Modifier">✏️</button> <button class="btn" data-act="rVarDel" data-v="${esc(k)}" data-m="${esc(x.m)}" aria-label="Supprimer">🗑️</button></span>`:""}</div>`).join("")}</div>`:`<p class="muted small">Aucune variante pour cette recette.</p>`}<div class="btns" style="margin-top:8px"><button class="btn" data-act="rVarEdit" data-v="${esc(k)}" data-m="">➕ Ajouter une variante</button></div>`;
  }catch(_){return"";}
}
function rVarSheet(k,mk){
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  if (rCanCorrect()) { mzOpenCorrection(k,"modes"); return; }
  if (rBlockCorrected(rSlotRecipeId(k))) return;
  rPushSheetBack(()=>rRecipeSheet(k,"steps"),"recipe:"+k);
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const d=cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];if(!r)return null;const dd=detailOf(r,s.id),mv=dd&&dd.modes[${JSON.stringify(mk)}]||null,base=stepsFor(s.id,dd&&dd.base?dd.base.k:"");return{id:s.id,name:r.name,time:Number(r.time)||0,v:mv?{label:mv.label||"",time:mv.time||0,temp:mv.temp||0,min:mv.min||0,prep:mv.prep||"",steps:mv.steps||[]}:null,baseSteps:base.steps||[],basePrep:base.prep||""};})()`);
  if(!d)return;
  const v=d.v||{label:"",time:d.time,temp:0,min:0,prep:d.basePrep,steps:d.baseSteps};
  const opt=RVAR_MODES.map(([m,l])=>`<option value="${m}"${m===(mk||"airfryer")?" selected":""}>${l}</option>`).join("");
  openMealSheet((mk?"Modifier la variante · ":"Nouvelle variante · ")+d.name,`<p class="muted small">Tes étapes pour une autre façon de cuire cette recette. La recette de base ne change pas. En air fryer, la température et la durée servent à régler la friteuse (« Envoyer à la friteuse »).</p>
    <form id="rVarForm" data-k="${esc(k)}" data-id="${esc(d.id)}" data-edit="${mk?"1":""}">
      <label class="field">Mode<select class="input" name="mode" ${mk?"disabled":""}>${opt}</select></label>
      <div class="field" style="display:flex;gap:8px;flex-wrap:wrap"><label style="flex:1;min-width:110px">Température (°C)<input class="input" type="number" name="temp" min="60" max="230" step="5" inputmode="numeric" value="${v.temp||""}" placeholder="180"></label>
        <label style="flex:1;min-width:110px">Cuisson (min)<input class="input" type="number" name="min" min="1" max="180" inputmode="numeric" value="${v.min||""}" placeholder="12"></label>
        <label style="flex:1;min-width:110px">Temps total (min)<input class="input" type="number" name="time" min="1" max="600" inputmode="numeric" value="${v.time||""}"></label></div>
      <label class="field">Préparation (facultatif)<textarea class="input" name="prep" rows="3">${esc(v.prep)}</textarea></label>
      <h4 style="margin:10px 0 0">Étapes</h4><div id="rStepsRows">${(v.steps.length?v.steps:[""]).map(t=>rStepRow(t)).join("")}</div>
      <button type="button" class="btn" data-act="rStepAdd">+ Ajouter une étape</button>
      <div class="sheet-sticky btns"><button type="button" class="btn" data-act="rRecipeTab" data-v="${esc(k)}" data-tab="steps">Annuler</button><button class="btn primary" type="submit">Enregistrer la variante</button></div></form>`);
}
document.addEventListener("submit",async e=>{
  const f=e.target.closest("#rVarForm");if(!f||!CK.ready)return;
  e.preventDefault();
  const fd=new FormData(f),mk=f.dataset.edit?f.querySelector("[name=mode]").value:String(fd.get("mode")||"airfryer"),id=f.dataset.id,k=f.dataset.k;
  const steps=[...f.querySelectorAll("#rStepsRows textarea")].map(x=>x.value.trim()).filter(Boolean);
  if(!steps.length){alert("Ajoute au moins une étape.");return;}
  const num=n=>{const x=Number(fd.get(n));return Number.isFinite(x)&&x>0?Math.round(x):0;},temp=num("temp"),min=num("min"),time=num("time");
  if(mk==="airfryer"&&(!temp||!min)&&!confirm("Sans température ni durée, « Envoyer à la friteuse » ne pourra pas régler la friteuse. Enregistrer quand même ?"))return;
  if(temp&&(temp<60||temp>230)){alert("Température : entre 60 et 230 °C.");return;}
  const label=(RVAR_MODES.find(x=>x[0]===mk)||[mk,mk])[1];
  const v={label,time,prep:String(fd.get("prep")||"").trim(),steps};if(temp)v.temp=temp;if(min)v.min=min;
  try{
    const exists=!f.dataset.edit&&cj(`!!(recipes[${JSON.stringify(id)}]&&recipes[${JSON.stringify(id)}].modes&&recipes[${JSON.stringify(id)}].modes[${JSON.stringify(mk)}])`);
    if(exists&&!confirm("Tu as déjà une variante « "+label+" » pour cette recette. La remplacer ?"))return;
    await cev(`(async()=>{const id=${JSON.stringify(id)},r=recipes[id];if(!r)throw Error("Recette introuvable");const modes=Object.assign({},r.modes||{});modes[${JSON.stringify(mk)}]=${JSON.stringify(v)};saveRecipe(id,{...r,modes});})()`);
    mzPublishFryer(id);
    toast("Variante enregistrée.");rRecipeSheet(k,"steps");
  }catch(err){console.error(err);alert("Impossible d'enregistrer la variante.");}
});
async function rVarDelete(k,mk){
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  if (rCanCorrect()) { mzOpenCorrection(k,"modes"); return; }
  if (rBlockCorrected(rSlotRecipeId(k))) return;
  if(!mk||!confirm("Supprimer cette variante ? La recette de base ne change pas."))return;
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  try{
    const rid = cj(`(()=>{const s=${slotJs(k)};return s&&s.id||""})()`);
    await cev(`(async()=>{const s=${slotJs(k)},r=s&&recipes[s.id];if(!r)throw Error("Recette introuvable");const modes=Object.assign({},r.modes||{});delete modes[${JSON.stringify(mk)}];const n={...r};if(Object.keys(modes).length)n.modes=modes;else delete n.modes;saveRecipe(s.id,n);})()`);
    if (rid) mzPublishFryer(rid);
    toast("Variante supprimée.");rRecipeSheet(k,"steps");
  }catch(err){console.error(err);alert("Impossible de supprimer la variante.");}
}

/* ---------- « Envoyer à la friteuse » : ouvre Home Assistant sur le panneau de choix de zone, avec la température et la durée dans l'adresse.
   (Maisonnée est en https et Home Assistant en http : un appel direct serait bloqué, un lien est autorisé.) Ne démarre jamais la cuisson. ---------- */
const RFRY_KEY="mz_ha_base",RFRY_DEF="http://192.168.0.120",RFRY_PATH="pixar-board-v3-premium";
const rFryerBase=()=>{try{return(localStorage.getItem(RFRY_KEY)||RFRY_DEF).replace(/\/+$/,"");}catch(_){return RFRY_DEF;}};
function rFryerSettings(){
  if(!rCookSession)return null;
  let t=0,m=0;
  try{const d=cj(`(()=>{const r=recipes[${JSON.stringify(rCookSession.id)}],dd=r&&detailOf(r,${JSON.stringify(rCookSession.id)}),a=dd&&dd.modes&&dd.modes.airfryer;return a?{temp:a.temp||0,min:a.min||0}:null;})()`);if(d){t=d.temp;m=d.min;}}catch(_){}
  if(!t||!m){const ph=rAirfryerPhases(rCookSession.data.steps||[])[0];if(ph){t=t||ph.temp;m=m||ph.min;}}
  return t&&m?{temp:t,min:m}:null;
}
function rFryerSheet(){
  const st=rFryerSettings(),el=rCookEl();
  const panel=document.createElement("div");panel.id="mzFryerPanel";
  panel.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit";
  const B="display:block;box-sizing:border-box;width:100%;margin:10px 0 0;padding:16px 14px;border:0;border-radius:14px;font:inherit;font-size:18px;font-weight:700;text-align:center;text-decoration:none;cursor:pointer;";
  const PRI=B+"background:#e8743b;color:#fff;",SEC=B+"background:#e9edf3;color:#1c2330;",GHO=B+"background:none;color:#5b6577;font-weight:600;font-size:16px;";
  let body;
  if(!st)body=`<h3 style="margin:0 0 8px;font-size:22px">Friteuse</h3><p style="font-size:17px;line-height:1.45;margin:8px 0">Je ne trouve ni la température ni la durée dans cette variante. Ouvre la variante (onglet Étapes) et renseigne-les.</p><button style="${SEC}" data-fry-close>Fermer</button>`;
  else{
    const q=`fry_temp=${st.temp}&fry_min=${st.min}&fry_name=${encodeURIComponent((rCookSession.data.name||"").slice(0,80))}`;
    const web=`${rFryerBase()}/${RFRY_PATH}?${q}`;
    body=`<h3 style="margin:0 0 6px;font-size:22px">Envoyer à la friteuse</h3>
      <p style="font-size:24px;font-weight:800;margin:6px 0 10px">🌀 ${st.temp} °C · ${st.min} min</p>
      <p style="font-size:16px;line-height:1.45;margin:0;color:#3a4356">Home Assistant s'ouvre sur le choix de la zone (1, 2, les deux ou la grande zone). Il règle seulement la friteuse : <b>il ne la démarre pas</b>, tu la démarres toi-même. Il faut être chez toi, sur ton wifi.</p>
      <p style="font-size:14px;line-height:1.4;margin:10px 0 0;color:#5b6577">Plus simple si tu es déjà dans Home Assistant : Agenda › ouvre le repas › « 🌀 Préparer la friteuse » (même panneau, sans ouvrir une deuxième fenêtre).</p>
      <a style="${PRI}" href="${esc(web)}" target="_blank" rel="noopener">Ouvrir Home Assistant</a>
      <button style="${GHO}" data-fry-close>Fermer</button>
      <button style="${GHO}font-size:14px;font-weight:500" data-fry-base>Adresse de Home Assistant</button>`;
  }
  panel.innerHTML=`<div style="background:#fff;color:#1c2330;border-radius:20px;padding:22px;max-width:460px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.5);max-height:92vh;overflow:auto">${body}</div>`;
  document.querySelector("#mzFryerPanel")?.remove();
  (el||document.body).appendChild(panel);
  panel.addEventListener("click",ev=>{
    if(ev.target.closest("[data-fry-close]")||ev.target===panel)panel.remove();
    if(ev.target.closest("[data-fry-base]")){const v=prompt("Adresse de Home Assistant chez toi (http://…)",rFryerBase());if(v&&/^https?:\/\/[^\s/]+(:\d+)?$/.test(v.trim().replace(/\/+$/,""))){try{localStorage.setItem(RFRY_KEY,v.trim().replace(/\/+$/,""));}catch(_){}panel.remove();rFryerSheet();}else if(v)alert("Adresse non valide.");}
  });
}
function rStepRow(t="") {return `<div class="field r-step-edit" style="display:flex;gap:6px;align-items:flex-start;margin:8px 0"><textarea class="input" rows="3" style="flex:1;min-width:0" aria-label="Texte de l'étape">${esc(t)}</textarea><div style="display:flex;flex-direction:column;gap:4px"><button type="button" class="btn" data-act="rStepUp" aria-label="Monter">↑</button><button type="button" class="btn" data-act="rStepDown" aria-label="Descendre">↓</button><button type="button" class="btn" data-act="rStepDelete" aria-label="Supprimer">×</button></div></div>`;}
// Enregistrer dans le moteur de recettes existant, sans toucher au repas planifié.
document.addEventListener("submit",async e=>{
  const f=e.target.closest("#rStepsForm");if(!f||!CK.ready)return;
  e.preventDefault();const steps=[...f.querySelectorAll("textarea")].map(x=>x.value.trim()).filter(Boolean);
  if(!steps.length&&!confirm("Enregistrer une recette sans aucune étape ?"))return;
  const id=f.dataset.id,k=f.dataset.k;
  try {
    await cev(`(async()=>{const id=${JSON.stringify(id)},r=recipes[id];if(!r)throw Error("Recette introuvable");saveRecipe(id,{...r,steps:${JSON.stringify(steps.join("\n"))}});})()`);
    toast("Étapes enregistrées localement ; synchronisation en cours.");rRecipeSheet(k,"steps");
  }catch(err){console.error(err);alert("Impossible d'enregistrer les étapes.");}
});
// Édition ciblée des quantités de la recette, sans changer les emojis existants.
function rQuantitiesSheet(k) {
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  if (rCanCorrect()) { mzOpenCorrection(k, "ing"); return; }
  if (rBlockCorrected(rSlotRecipeId(k))) return;
  rPushSheetBack(() => mealSlotSheet(k));
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const data=cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];return r?{id:s.id,name:r.name,serves:Number(r.serves)||4,mealPeople:Number(s.n)||Number(menu.people)||4,ing:r.ing||[]}:null})()`);
  if(!data)return;
  const rows=data.ing.map((i,j)=>`<label class="field" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
    <span style="font-size:24px">${IngredientEmoji.html(i.n||"")}</span><span style="flex:1;min-width:110px">${esc(i.n||"")}</span>
    <input class="input" type="number" min="0" step="any" inputmode="decimal" name="q${j}" value="${esc(i.q??"")}" style="width:92px" aria-label="Quantité ${esc(i.n||"")}">
    <span>${esc(i.u||"")}</span></label>`).join("");
  openMealSheet("Quantités · "+data.name,`<p class="muted small"><strong>Quantités de référence pour ${data.serves} personne(s).</strong><br>Repas prévu pour ${data.mealPeople} personne(s). Les valeurs ci-dessous sont celles de la recette de référence, pas celles du repas prévu. Les emojis, ingrédients et étapes sont conservés.</p>
    <form id="rQuantityForm" data-k="${esc(k)}" data-id="${esc(data.id)}">
      ${rows}<div class="sheet-sticky btns" style="display:flex;flex-wrap:wrap">
      <button type="button" class="btn" data-act="rRecipe" data-v="${esc(k)}">Annuler</button>
      <button type="submit" class="btn primary" name="mode" value="original">Enregistrer sur cette recette</button>
      <button type="submit" class="btn" name="mode" value="variant">Créer une variante</button>
      </div></form>`);
}
document.addEventListener("submit",async e=>{
  const f=e.target.closest("#rQuantityForm");if(!f||!CK.ready)return;
  e.preventDefault();
  const submitter=e.submitter,mode=submitter?.value==="variant"?"variant":"original";
  const id=f.dataset.id,k=f.dataset.k;
  const values=[...f.querySelectorAll('input[type="number"]')].map(x=>x.value.trim());
  if(values.some(x=>x!==""&&(!Number.isFinite(Number(x))||Number(x)<0))){alert("Quantité invalide.");return;}
  let newName="";
  if(mode==="variant"){
    newName=prompt("Nom de la nouvelle variante :");
    if(newName===null)return;
    newName=newName.trim();
    if(!newName){alert("Donnez un nom à la variante.");return;}
  } else if(!confirm("Modifier les quantités de cette recette pour tous ses usages ?"))return;
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const newId=mode==="variant"?"variante-"+Math.random().toString(36).slice(2,11):id;
  const result=cev(`(()=>{const id=${JSON.stringify(id)},nid=${JSON.stringify(newId)},r=recipes[id];if(!r)return null;
    const v=${JSON.stringify(values)},n=JSON.parse(JSON.stringify(r));
    n.ing=(n.ing||[]).map((i,j)=>({...i,q:v[j]===""?i.q:Number(v[j])}));
    if(nid!==id){n.name=${JSON.stringify(newName)};n.variantOf=id;delete n.shared;delete n.sharedBy;delete n.cloudAuthor;}
    return {id:nid,recipe:n};})()`);
  if(!result)return;
  try{
    await cev(`saveRecipe(${JSON.stringify(result.id)},${JSON.stringify(result.recipe)})`);
    if(mode==="variant"){
      cev(`(()=>{const s=${slotJs(k)};if(s)s.id=${JSON.stringify(newId)};})()`);
      carnetSave("Variante créée et placée dans le repas.");
    }else carnetSave("Quantités de la recette enregistrées.");
    rRecipeSheet(k);
  }catch(err){console.error(err);alert("Enregistrement impossible. Aucune modification confirmée.");}
});
// leaving for the Carnet: remember where we are, to come back to the same week with the same meal open
function rRecipeOpen(k, id) {
  LS.set("mz_return", { view: "repas", week: rWeek, slot: k, at: Date.now() });
  location.assign(CARNET_URL + "?recette=" + encodeURIComponent(id));
}
(function rReturn() {
  const r = LS.get("mz_return", null); if (!r) return;
  LS.del("mz_return");
  if (Date.now() - r.at > 6 * 3600e3) return;
  view = r.view || "repas"; LS.set("mz_view", view); if (r.week) rWeek = r.week;
  if (r.slot) CK.waiters.push(() => setTimeout(() => { if (view === "repas") mealSlotSheet(r.slot); }, 50));
})();
function rPickWebHrefs(q) {
  const e = encodeURIComponent(String(q || "").trim());
  return {
    m: e ? `https://www.marmiton.org/recettes/recherche.aspx?aqt=${e}` : "https://www.marmiton.org",
    g: e ? `https://www.750g.com/recherche?q=${e}` : "https://www.750g.com",
    j: e ? `https://www.google.com/search?q=${e}+site%3Ajow.fr` : "https://jow.fr"
  };
}
function rPickWebLinks() {
  const h = rPickWebHrefs($("#rPickQ") && $("#rPickQ").value);
  const m = $("#rPick-m"), g = $("#rPick-7"), j = $("#rPick-j");
  if (m) m.href = h.m;
  if (g) g.href = h.g;
  if (j) j.href = h.j;
}
function rPickSheet(title) {
  if (rPick && rPick.k) rBackToMeal(rPick.k);
  const p = rPick, label = { main: "Choisir le plat", entree: "Choisir l'entrée", dessert: "Choisir le dessert" }[p.role];
  const h = rPickWebHrefs("");
  openMealSheet(title || label, `<p class="muted small" style="margin-top:6px">${label}</p>
    ${p.role === "main" ? `<div class="btns" style="margin-top:4px"><button class="btn primary" data-act="rReroll" data-v="${esc(p.k)}">✨ Laisser le Carnet choisir</button><button class="btn" data-act="rLeft" data-v="${esc(p.k)}">🥡 Restes</button><button class="btn" data-act="rNote" data-v="${esc(p.k)}">✏️ Noter un repas</button></div>` : ""}
    <p class="muted small" id="rPickHead" style="margin:12px 0 0">Ou choisir dans mes recettes</p>
    <input class="input" id="rPickF" type="search" placeholder="🔍 Chercher dans mes recettes" autocomplete="off" style="margin-top:6px;width:100%;box-sizing:border-box">
    <details class="card" style="margin-top:14px;padding:10px 12px"><summary style="font-weight:700;cursor:pointer">Importer depuis Internet</summary>
      <p class="muted small" style="margin:8px 0 0">Tapez un plat, ouvrez Marmiton, 750g ou Jow, puis copiez le lien de la recette.</p>
      <input class="input" id="rPickQ" type="search" placeholder="Ex. gratin courgettes" autocomplete="off" style="margin-top:8px">
      <div class="btns" style="margin-top:8px">
        <a class="btn" id="rPick-m" href="${esc(h.m)}" target="_blank" rel="noopener">Marmiton ↗</a>
        <a class="btn" id="rPick-7" href="${esc(h.g)}" target="_blank" rel="noopener">750g ↗</a>
        <a class="btn" id="rPick-j" href="${esc(h.j)}" target="_blank" rel="noopener">Jow ↗</a>
      </div>
      <p class="muted small" style="margin:8px 0 0">Sur la recette : Partager → Copier le lien. Si ça échoue, collez le texte (titre, ingrédients, étapes).</p>
      <textarea id="rPickLinks" class="input" rows="2" placeholder="https://… ou texte de la recette" style="margin-top:8px;width:100%;box-sizing:border-box"></textarea>
      <div class="btns" style="margin-top:8px"><button type="button" class="btn primary" data-act="rPickImport" data-v="${esc(p.k)}">Importer et placer ici</button></div>
      <p class="muted small" id="rPickImportMsg" style="margin:6px 0 0;min-height:1.2em"></p></details>
    <div class="list" id="rPickList" style="margin-top:10px;min-height:70vh">${rPickList("")}</div>`);
}
async function rPickImport(k) {
  if (!rPick || rPick.k !== k || !CK.ready) { toast("Le Carnet charge encore les recettes…"); return; }
  const links = ($("#rPickLinks") && $("#rPickLinks").value) || "";
  const { role } = rPick;
  const msgEl = $("#rPickImportMsg");
  if (msgEl) msgEl.textContent = "Lecture de la recette…";
  try {
    cev(`curWeek=${JSON.stringify(rWeek)};window.__cmMzImport=null;window.cmImportUrls(${JSON.stringify(links)},${JSON.stringify({ w: rWeek, k, role })}).then(r=>{window.__cmMzImport=r;})`);
    let result = null;
    for (let i = 0; i < 120; i++) {
      try { result = cj(`__cmMzImport`); } catch (_) {}
      if (result) break;
      await new Promise(r => setTimeout(r, 250));
    }
    if (!result) { if (msgEl) msgEl.textContent = "Délai dépassé. Réessayez, ou collez le texte de la recette."; return; }
    if (!result.ok) { if (msgEl) msgEl.textContent = (result.msg || "Import impossible.") + (result.paste ? " Collez le texte ci-dessus." : ""); return; }
    rClearSheetStack();
    closeSheet();
    if (result.id) {
      try {
        if (role === "main") await mzApplyPickedRecipe(k, result.id);
        else if (S.carnetPlan) {
          const wk = (S.carnetPlan.weeks = S.carnetPlan.weeks || {}), w = (wk[rWeek] = wk[rWeek] || {});
          w[k] = Object.assign({}, w[k] || {}, { [role]: result.id, edAt: Date.now() });
        }
      } catch (err) { console.warn("rPickImport", err); }
    }
    carnetSave();
    mzHydrateRecipesFromBook();
    if (role === "main") rRecipeSheet(k); else mealSlotSheet(k);
  } catch (e) {
    if (msgEl) msgEl.textContent = "Le Carnet n'a pas répondu.";
  }
}
/* Recherche de recettes : « poulet curry » trouve « Curry de poulet », « boeuf » trouve « Bœuf ». */
function mzSearchFold(x) {
  return String(x || "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
function mzSearchTerms(q) {
  const words = mzSearchFold(q).split(" ").filter(Boolean);
  const kept = words.filter(w => !["a", "au", "aux", "d", "de", "des", "du", "en", "et", "l", "la", "le", "les"].includes(w));
  return (kept.length ? kept : words).map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w));
}
function rPickList(q) {
  const role = rPick.role;
  const terms = mzSearchTerms(q);
  const all = cj(`(()=>{const T=${JSON.stringify(terms)},role=${JSON.stringify(role)},fold=${mzSearchFold.toString()};
    return Object.entries(recipes).filter(([id,r])=>{if(!r||r.linkOnly)return false;
      if(T.length){const hay=" "+fold(r.name);return T.every(t=>hay.includes(" "+t));}   /* en cherchant : toutes les recettes */
      const c=catsOf(r);return role==="main"?canMain(r):role==="entree"?(c.includes("Entrée")||c.includes("Soupe")):c.includes("Dessert");})
    .sort((a,b)=>(b[1].fav?1:0)-(a[1].fav?1:0)||String(a[1].name).localeCompare(String(b[1].name),"fr"))
    .map(([id,r])=>({id,n:r.name,f:!!r.fav,t:r.time||0,c:r.cat||""}));})()`);
  const list = all.slice(0, 300);
  const rows = list.map(r => `<button class="row" data-act="rPut" data-v="${esc(r.id)}"><span class="main"><span class="t">${r.f ? "★ " : ""}${esc(r.n)}</span><span class="m">${esc(r.c)}${r.t ? " · " + r.t + " min" : ""}</span></span></button>`).join("");
  const more = all.length > list.length ? `<p class="muted small" style="padding:8px 14px">${all.length - list.length} autres : précise la recherche.</p>` : "";
  const hint = !q.trim() ? `<p class="muted small" style="padding:4px 14px">${all.length} recettes proposées pour ce choix. Tape un nom pour chercher dans toutes tes recettes.</p>` : all.length ? `<p class="muted small" style="padding:4px 14px">${all.length} recette(s) trouvée(s) dans tout le carnet.</p>` : "";
  return hint + (rows || `<p class="muted" style="padding:14px">Aucune recette ne correspond.</p>`) + more;
}

// 🥡 Restes : un repas fait avec ce qui reste (plats des jours précédents, ou le frigo). Rien à acheter, jamais changé par « Proposer ma semaine ».
function rLeftRecent(k) {
  const [dn, m] = k.split("|"), day = addDays(rWeek, RDAYS.indexOf(dn)), list = [];
  // les repas des 3 jours précédents (et le midi du même jour pour un soir), du plus récent au plus ancien
  for (let i = 0; i <= 3; i++) {
    const d = addDays(day, -i), w = mondayOf(d), dname = RDAYS[(parse(d).getDay() + 6) % 7];
    for (const mm of ["soir", "midi"]) {
      if (i === 0 && (m === "midi" || mm === "soir")) continue;
      list.push({ w, sk: dname + "|" + mm, d, mm });
    }
  }
  const names = cj(`(()=>{const L=${JSON.stringify(list.map(x => [x.w, x.sk]))};return L.map(([w,k])=>{const s=((menu.weeks||{})[w]||{})[k];return s&&recipes[s.id]?recipes[s.id].name:"";});})()`);
  const seen = new Set();
  return list.map((x, i) => ({ ...x, name: names[i] })).filter(x => x.name && !seen.has(x.name) && seen.add(x.name));
}
function rLeftSheet(k) {
  rBackToMeal(k);
  const [dn, m] = k.split("|"), rec = rLeftRecent(k), day = addDays(rWeek, RDAYS.indexOf(dn));
  const when = x => { const n = diffDays(x.d, day); return (n === 0 ? "ce midi" : n === 1 ? (x.mm === "soir" ? "hier soir" : "hier midi") : `${RDAYS[(parse(x.d).getDay() + 6) % 7].toLowerCase()} ${x.mm}`); };
  openMealSheet(`🥡 Restes · ${dn} ${m}`, `<p class="muted small" style="margin-top:6px">Un repas fait avec ce qui reste : rien ne part aux courses, et « Proposer ma semaine » ne le changera pas.</p>
    ${rec.length ? `<p class="group-h">Les plats des derniers jours</p><div class="list">${rec.map(x => `<button class="row" data-act="rLeftPut" data-v="${esc(k)}" data-t="${esc(x.name)}"><span class="main"><span class="t">${esc(x.name)}</span><span class="m">${esc(when(x))}</span></span></button>`).join("")}</div>` : `<p class="muted small">Pas de plat noté ces 3 derniers jours.</p>`}
    <p class="group-h">Ou autre chose</p>
    <div class="inline"><input class="input" id="rLeftQ" maxlength="80" placeholder="ex. lasagnes de dimanche" autocomplete="off"><button class="btn primary" data-act="rLeftPut" data-v="${esc(k)}">OK</button></div>
    <div class="btns"><button class="btn" data-act="rLeftPut" data-v="${esc(k)}" data-t="du frigo">🥡 Restes du frigo</button></div>
    <div class="sheet-sticky btns"><button class="btn block" data-act="closeSheet">Fermer</button></div>`);
}
function rLeftShow(k, title, x) {
  const stNow = x.stNow || mzHeldStatus(k) || mealState(x.s) || "Gardé";
  openMealSheet(title, `<p style="margin:8px 0 2px"><strong style="font-size:19px">${x.note ? "✏️ " + esc(x.note) : "🥡 Restes"}</strong></p>${x.note ? `<p class="muted small" style="margin:0">Repas noté (sans recette)</p>` : `<p style="margin:0">${esc(x.left)}</p>`}
    <div class="meal-status" role="group" aria-label="État du repas">${MEAL_CHOICES.map(st => `<button type="button" class="meal-status-btn${stNow===st ? " is-on" : ""}" data-act="rState" data-v="${esc(k)}" data-state="${esc(st)}" aria-pressed="${stNow===st}">${esc(mealChoiceLabel(st))}</button>`).join("")}</div>
    ${stNow==="Courses faites" ? `<p class="meal-bought">Marqué acheté.</p>` : ""}
    <p class="muted small meal-status-hint">${MEAL_HINT[stNow] || "Pas de liste d’ingrédients : touchez Acheté si c’est déjà fait."}</p>
    <div class="btns"><button class="btn" data-act="rNote" data-v="${esc(k)}">✏️ Noter autre chose</button><button class="btn" data-act="rLeft" data-v="${esc(k)}">🥡 Restes</button><button class="btn${x.past ? "" : ""}" data-act="rChoose" data-v="${esc(k)}" data-r="main">${x.past ? "🍽️ Associer une recette" : "Choisir une recette"}</button></div>
    ${x.past ? "" : `<div class="btns"><button class="btn block" data-act="rMove" data-v="${esc(k)}">📅 Déplacer ce repas</button></div>`}
    <div class="btns"><button class="btn danger block" data-act="rRemove" data-v="${esc(k)}">Retirer ce repas</button></div>
    <div class="sheet-sticky btns"><button class="btn block" data-act="closeSheet">Fermer</button></div>`);
}

// ✏️ Noter un repas : ce qu'on a mangé (ou va manger) sans créer de recette. Rien à acheter, jamais remplacé.
const R_NOTES = ["Pizza", "Restaurant", "Sandwichs", "Chez des amis", "Croque-monsieur", "Plateau-repas", "Pâtes vite faites", "Omelette", "Raclette", "Fast-food"];
function rNoteSheet(k) {
  rBackToMeal(k);
  const [dn, m] = k.split("|"), past = !!(weekSlots(rWeek)[k] && weekSlots(rWeek)[k].past);
  openMealSheet(`✏️ ${dn} ${m}`, `<p class="muted small" style="margin-top:6px">${past ? "Qu'avez-vous mangé ?" : "Notez simplement le repas."} Aucune recette n'est créée, rien ne part aux courses.</p>
    <p class="group-h">En un geste</p>
    <div class="chips">${R_NOTES.map(t => `<button type="button" class="chip" data-act="rNotePut" data-v="${esc(k)}" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <p class="group-h">Ou écrivez-le</p>
    <div class="inline"><input class="input" id="rNoteQ" maxlength="80" placeholder="ex. crêpes avec les enfants" autocomplete="off"><button class="btn primary" data-act="rNotePut" data-v="${esc(k)}">OK</button></div>
    <div class="btns"><button class="btn" data-act="rLeft" data-v="${esc(k)}">🥡 C'était des restes</button></div>
    <div class="sheet-sticky btns"><button class="btn block" data-act="closeSheet">Fermer</button></div>`);
}

/* ---------- déplacer un repas (même moteur que le Carnet, via l'iframe) ---------- */
let rMove = null;
const cjApplyMove = opts => cj(`applyMealRelocation(${JSON.stringify(opts)})`);
function rMoveDest(sel, meal) {
  try {
    if (typeof planningSlotFromDate === "function") {
      const local = planningSlotFromDate(sel, meal);
      if (local && local.w && local.k) return local;
    }
  } catch (_) {}
  const day = String(sel || "").slice(0, 10);
  const m = meal === "midi" ? "midi" : "soir";
  if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof mondayOf === "function" && typeof parse === "function") {
    const w = mondayOf(day);
    const dn = RDAYS[(parse(day).getDay() + 6) % 7];
    if (w && dn) return { w, k: dn + "|" + m, date: day, dn, m };
  }
  try {
    const remote = cj(`(typeof mealSlotFromDate==="function"?mealSlotFromDate(${JSON.stringify(sel)},${JSON.stringify(meal)}):null)`);
    if (remote && remote.w && remote.k) return remote;
  } catch (_) {}
  return null;
}
function rMoveSheet(k) {
  rBackToMeal(k);
  const x = weekSlots(rWeek)[k];
  const label = (x && (x.name || x.note || (x.left ? "Restes : " + x.left : ""))) || "";
  if (!x || !x.s || !label) { toast("Rien à déplacer sur ce créneau."); return; }
  if (x.past) { toast("Ce repas est passé."); return; }
  if (!CK.ready) { toast("Le Carnet de menus charge encore…"); carnetBoot(true); return; }
  rMove = { fromK: k, fromW: rWeek, week: rWeek, view: "week", month: parse(rWeek), sel: null, meal: k.split("|")[1] || "soir", conflict: null, name: label };
  try { rMoveRender(); } catch (err) { console.error("rMoveRender", err); toast("Ouverture du déplacement impossible."); }
}
function rMoveConflictHtml() {
  if (!rMove || !rMove.conflict) return "";
  const v = rMove.conflict.victimTitle || "autre repas";
  return `<div class="r-move-conflict" role="group" aria-label="Créneau occupé"><p>Ce créneau est pris par <b>${esc(v)}</b>.</p>
      <button type="button" class="btn primary block" data-act="rMoveDo" data-mode="replace">Remplacer</button>
      <button type="button" class="btn block" data-act="rMoveDo" data-mode="swap">Échanger</button>
      <button type="button" class="btn ghost block" data-act="rMoveCancel">Annuler</button></div>`;
}
function rMoveWeekRows() {
  const w = rMove.week, todayKey = today(), out = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(w, i), dn = RDAYS[i];
    let slots = [];
    try { slots = cj(`dayPlanningOn(${JSON.stringify(d)})`) || []; } catch (_) { slots = []; }
    if (!slots.length) {
      const sl = w === rWeek ? (weekSlots(rWeek) || {}) : {};
      slots = ["midi", "soir"].map(m => {
        const k = dn + "|" + m, x = sl[k] || {};
        return { m, lab: m === "midi" ? "Midi" : "Soir", k, w, used: !!(x.name || x.note || x.left), title: x.name || x.note || (x.left ? "Restes" : ""), past: !!x.past };
      });
    }
    for (const s of slots) out.push(Object.assign({ d, dn }, s, { past: s.past || d < todayKey }));
  }
  return out;
}
function rMoveWeekLabel(w) {
  const cur = mondayOf(today());
  if (w === cur) return "Cette semaine";
  if (w === addDays(cur, 7)) return "Semaine prochaine";
  if (w === addDays(cur, -7)) return "Semaine dernière";
  return "Semaine du " + fmtShort(w);
}
function rMoveRenderWeek() {
  const rows = rMoveWeekRows();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const dn = RDAYS[i], d = addDays(rMove.week, i), cells = rows.filter(r => r.dn === dn || r.d === d);
    const body = ["midi", "soir"].map(m => {
      const s = cells.find(c => c.m === m) || { m, k: dn + "|" + m, w: rMove.week, used: false, title: "", past: d < today(), lab: m === "midi" ? "Midi" : "Soir" };
      const same = rMove.fromW === s.w && rMove.fromK === s.k;
      const picked = !!(rMove.sel === d && rMove.meal === m);
      const cls = ["r-move-slot", same ? "origin" : "", s.past ? "past" : "", !same && s.used ? "busy" : "", !same && !s.used ? "free" : "", picked ? "picked" : ""].filter(Boolean).join(" ");
      const hint = same ? "Emplacement actuel" : s.past ? "Passé" : s.used ? esc(s.title || "Occupé") : "Libre";
      const lock = same || s.past ? ' aria-disabled="true"' : "";
      const why = same ? " Même créneau." : s.past ? " Ce créneau est passé." : "";
      return `<button type="button" class="${cls}" data-act="rMovePick" data-d="${d}" data-m="${m}" data-k="${esc(dn + "|" + m)}"${lock}${why ? ` title="${why.trim()}"` : ""}><b>${s.lab || (m === "midi" ? "Midi" : "Soir")}</b><span class="what">${hint}</span></button>`;
    }).join("");
    const pickedDay = !!(rMove.sel && rMove.sel === d);
    days.push(`<section class="r-move-day${d === today() ? " today" : ""}" data-move-day="${d}"><header><h3>${dn}<span>${esc(fmtShort(d))}</span></h3></header>${body}</section>${pickedDay && rMove.conflict ? rMoveConflictHtml() : ""}`);
  }
  openSheet("Déplacer ce repas", `
    <p class="muted small">Déplacer <b>${esc(rMove.name)}</b> · ${esc(rMove.fromK.replace("|", " "))}</p>
    <div class="weeknav" style="margin-top:8px"><button class="icon-btn plain" data-act="rMoveWeek" data-v="-7" aria-label="Semaine précédente">${I.left}</button>
      <strong>${esc(rMoveWeekLabel(rMove.week))}</strong>
      <button class="icon-btn plain" data-act="rMoveWeek" data-v="7" aria-label="Semaine suivante">${I.right}</button></div>
    <div class="r-move-week">${days.join("")}</div>
    <div class="btns" style="margin-top:12px"><button type="button" class="btn block" data-act="rMoveCal">Choisir une autre semaine</button></div>`, { keepScroll: !!rMove.conflict });
  rMoveRevealChoice();
}
function rMoveRenderMonth() {
  const m0 = rMove.month instanceof Date ? rMove.month : new Date(rMove.month), mon = new Date(m0.getFullYear(), m0.getMonth(), 1);
  const cells = [], todayKey = today(), calStart = mondayOf(ymd(mon));
  for (let i = 0; i < 42; i++) {
    const k = addDays(calStart, i), dt = parse(k);
    if (i >= 35 && dt.getMonth() !== mon.getMonth()) break;
    cells.push({ k, dt });
  }
  const sel = rMove.sel;
  const cal = ["L", "M", "M", "J", "V", "S", "D"].map(x => `<span class="wd" style="font-size:11px;color:var(--muted);font-weight:600">${x}</span>`).join("")
    + cells.map(({ k, dt }) => {
      const fut = k >= todayKey;
      return `<button type="button" class="btn ghost" data-act="rMoveDay" data-d="${k}" style="padding:8px 0;${k === sel ? "background:var(--accent);color:var(--accent-ink)" : ""}${!fut ? ";opacity:.35" : ""}" ${!fut ? 'disabled title="Date passée"' : ""}>${dt.getDate()}</button>`;
    }).join("");
  let day = `<p class="muted">Choisissez une date.</p>`;
  if (sel) {
    const slots = cj(`dayPlanningOn(${JSON.stringify(sel)})`);
    day = `<p class="muted small">Déplacer <b>${esc(rMove.name)}</b></p><div class="move-slots" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">${slots.map(s => {
      const same = rMove.fromW === s.w && rMove.fromK === s.k;
      const on = rMove.meal === s.m;
      return `<button type="button" class="btn${on ? " primary" : ""}" data-act="rMoveMeal" data-m="${s.m}" ${same ? "disabled" : ""}>${s.lab}<br><small>${same ? "Origine" : s.used ? esc(s.title) : "Libre"}</small></button>`;
    }).join("")}</div><button type="button" class="btn primary block" data-act="rMoveGo" style="margin-top:12px">Déplacer ici</button>`;
  }
  openSheet("Déplacer ce repas", `
    <p class="muted small">${esc(rMove.name)} · ${esc(rMove.fromK.replace("|", " "))}</p>
    <div class="btns"><button type="button" class="btn ghost block" data-act="rMoveWeekView">← Semaine</button></div>
    <div class="row" style="justify-content:space-between"><button class="icon-btn" data-act="rMoveMonth" data-d="-1">‹</button><strong>${mon.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</strong><button class="icon-btn" data-act="rMoveMonth" data-d="1">›</button></div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;margin-top:8px">${cal}</div>
    ${rMove.conflict ? rMoveConflictHtml() : ""}${day}`, { keepScroll: !!rMove.conflict });
  rMoveRevealChoice();
}
function rMoveRevealChoice() {
  if (!rMove || !rMove.conflict) return;
  requestAnimationFrame(() => {
    const inn = document.querySelector("#sheetIn");
    const el = document.querySelector("#sheet .r-move-conflict") || document.querySelector("#sheet .r-move-slot.picked");
    if (el) el.scrollIntoView({ block: "center", inline: "nearest" });
    if (inn && el && inn.contains(el)) {
      const top = el.offsetTop - Math.max(24, (inn.clientHeight - el.offsetHeight) / 2);
      inn.scrollTop = Math.max(0, top);
    }
  });
}
function rAfterMoveReveal() {
  const k = window.mzRepasRevealK;
  if (!k || (typeof view !== "undefined" && view !== "repas")) return;
  window.mzRepasRevealK = null;
  const go = () => {
    const el = document.querySelector(`main .slot[data-act="rSlot"][data-v="${k}"]`);
    if (!el) return;
    el.classList.add("r-slot-flash");
    el.scrollIntoView({ block: "center", inline: "nearest" });
    setTimeout(() => el.classList.remove("r-slot-flash"), 1600);
  };
  requestAnimationFrame(() => requestAnimationFrame(go));
}
function rMoveRender() {
  if (!rMove) return;
  if (rMove.view === "month") rMoveRenderMonth();
  else rMoveRenderWeek();
}
let rMoveBusy = false;
function rMoveFinishOk(dest, msg) {
  rWeek = dest.w;
  window.mzRepasRevealK = dest.k;
  rMove = null;
  rMoveBusy = false;
  rClearSheetStack();
  const box = document.querySelector("#sheet .r-move-conflict");
  if (box) box.remove();
  if (typeof closeSheet === "function") closeSheet();
  else {
    const d = document.querySelector("#sheet");
    if (d && d.open) d.close();
  }
  /* Toujours repeindre : pendant le persist softRender est ignoré (feuille ouverte),
     et on ne peut pas compter uniquement sur l’événement close du <dialog>. */
  if (typeof render === "function") render();
  else if (typeof softRender === "function") softRender();
  rSpeakPersistOk(msg, "courses");
  if (typeof rAfterMoveReveal === "function") rAfterMoveReveal();
}
async function rMoveRun(mode) {
  if (rMoveBusy) return { ok: false, code: "busy" };
  if (!rMove || !rMove.sel) return { ok: false, code: "sel" };
  const dest = rMoveDest(rMove.sel, rMove.meal);
  if (!dest || !dest.w || !dest.k) {
    toast("Créneau de destination illisible.");
    return { ok: false, code: "dest" };
  }
  if (rMove.fromW === dest.w && rMove.fromK === dest.k) {
    toast("Même créneau.");
    return { ok: false, code: "same" };
  }
  rMoveBusy = true;
  const group = document.querySelector("#sheet .r-move-conflict") || document.querySelector("#sheet");
  if (typeof mzUx !== "undefined") mzUx.setGroupBusy(group, true);
  try {
    const opts = { fromW: rMove.fromW, fromK: rMove.fromK, toW: dest.w, toK: dest.k, toDate: rMove.sel, mode: mode || "move" };
    const res = await rApplyRelocation(opts);
    if (res && res.needChoice) {
      if (mode === "replace" || mode === "swap") {
        toast("Ce créneau n'a pas pu être modifié. Réessayez.");
        return { ok: false, code: "choice" };
      }
      let v = "autre repas";
      try { v = cj(`planningTitle(${JSON.stringify(dest.w)},${JSON.stringify(dest.k)},getMealSlot(${JSON.stringify(dest.w)},${JSON.stringify(dest.k)}))`) || v; } catch (_) {}
      rMove.conflict = { opts, victimTitle: v };
      rMoveRender();
      return res;
    }
    if (!res || !res.ok) {
      if (res && res.message && typeof toast === "function") toast(res.message);
      return res || { ok: false };
    }
    rMoveFinishOk(dest, "Repas déplacé.");
    return res;
  } catch (err) {
    console.warn("rMoveRun", err);
    toast("Le déplacement n'a pas abouti. Réessayez.");
    return { ok: false, code: "error" };
  } finally {
    rMoveBusy = false;
    if (typeof mzUx !== "undefined") {
      try { mzUx.setGroupBusy(document.querySelector("#sheet .r-move-conflict") || document.querySelector("#sheet"), false); } catch (_) {}
    }
  }
}

/* ---------- actions ---------- */
const slotJs = k => `W()[${JSON.stringify(k)}]`;
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b || !String(b.dataset.act).startsWith("r")) return;
  const v = b.dataset.v, act = b.dataset.act;
  if (!["rCarnetRetry", "rPortion", "rPortionCustom", "rRecipeTab", "rRecipeServ", "rRecipeFav", "rEditSteps", "rCorrect", "rVarEdit", "rVarDel", "rFryer", "rStepAdd", "rStepUp", "rStepDown", "rStepDelete", "rCook", "rCookNext", "rCookPrev", "rCookRecipe", "rCookBack", "rCookExit", "rCookMode", "rCookChoose", "rRecipeMode", "rRecipe", "rRecipeOpen", "rVariant", "rFav", "rEditIngredients", "rQuantities", "rPhotoEdit", "rPhotoCancel", "rRename", "rIngAdd", "rIngDelete", "rWeek", "rPropose", "rPrefs", "rGoogleMeals", "rLockAll", "rIng", "rKeep", "rSlot", "rReroll", "rChoose", "rPickImport", "rLock", "rState", "rSendShop", "rGoCourses", "rBought", "rQuickIng", "rServ", "rSide", "rRemove", "rRemoveChoose", "rRemovePart", "rPut", "rNum", "rLeft", "rLeftPut", "rNote", "rNotePut", "rHomeFav", "rHomeCook", "rMove", "rMoveMonth", "rMoveDay", "rMoveMeal", "rMoveGo", "rMoveDo", "rMoveCancel", "rMoveWeek", "rMoveCal", "rMoveWeekView", "rMovePick"].includes(act)) return;
  const cookAct = act === "rCook" || act === "rHomeCook" || act === "rCookNext" || act === "rCookPrev" || act === "rCookRecipe" || act === "rCookBack" || act === "rCookExit" || act === "rCookMode" || act === "rCookChoose";
  const photoAct = act === "rPhotoEdit" || act === "rPhotoCancel" || act === "rPhotoWebBtn" || act === "rPhotoWebSearch" || act === "rPhotoWebPick" || act === "rPhotoWebBack" || act === "rPhotoWebMode" || act === "rPhotoWebUrlOk";
  const localOk = cookAct || photoAct || act === "rSlot" || act === "rWeek" || act === "rCarnetRetry" || act === "rPropose" || act === "rPrefs" || act === "rGoogleMeals" || act === "rNote" || act === "rNotePut" || act === "rLeft" || act === "rLeftPut" || act === "rState" || act === "rSendShop" || act === "rGoCourses";
  if (!CK.ready && !localOk) {
    const replay = { act, v, r: b.dataset.r, state: b.dataset.state, d: b.dataset.d, k: b.dataset.k, t: b.dataset.t, id: b.dataset.id, tab: b.dataset.tab, f: b.dataset.f, mode: b.dataset.mode, m: b.dataset.m };
    rNeedCarnet(() => {
      if (replay.act === "rSlot" && replay.v) { mealSlotSheet(replay.v); return; }
      if (replay.act === "rMovePick" && replay.d) {
        const el = document.querySelector(`#sheet [data-act="rMovePick"][data-d="${replay.d}"][data-m="${replay.m || "soir"}"]`);
        if (el) el.click();
        return;
      }
      const sel = `[data-act="${replay.act}"]` + (replay.v != null && replay.v !== "" ? `[data-v="${replay.v.replace(/"/g, '\\"')}"]` : "");
      const el = document.querySelector("#sheet " + sel) || document.querySelector(sel);
      if (el) el.click();
    });
    return;
  }
  try {
  if (act !== "rWeek" && act !== "rCarnetRetry" && CK.ready) {
    try { cev(`curWeek=${JSON.stringify(rWeek)}`); } catch (_) { CK.ready = false; }
  }
  switch (act) {
    case "rCarnetRetry": carnetBoot(true); render(); break;
    case "rPortion": case "rPortionCustom": {
      let f=Number(b.dataset.f);
      if(act==="rPortionCustom"){const old=cj(`(()=>{const s=${slotJs(v)};return mealPortionFactor(s);})()`);const input=prompt("Coefficient de portion pour ce repas (0,25 à 4)",String(old).replace('.',','));if(input===null)break;f=Number(input.replace(',','.'));}
      if(!Number.isFinite(f)||f<0.25||f>4){alert("Coefficient entre 0,25 et 4 requis");break;}
      const announced = mzAnnounceLockedShop(v, () => { cev(`(()=>{const s=${slotJs(v)};if(s)s.portionMultiplier=${f};})()`); });
      carnetSave(); mzRefreshCoursesPaint(); mealSlotSheet(v);
      if (announced && announced.msg) toast(announced.msg, null, null, $("#sheet .meal-shop-sent") || b, "courses");
      break;
    }
    case "rWeek": rWeek = addDays(rWeek, +v); render(); break;
    case "rPropose": rNeedCarnet(rProposeSheet); break;
    case "rPrefs": rNeedCarnet(rPrefsSheet); break;
    case "rGoogleMeals": rPushGoogleMeals(true).catch(() => {}); break;
    case "rSlot": rClearSheetStack(); mealSlotSheet(v); break;
    case "rMove": rMoveSheet(v); break;
    case "rMoveWeek": if (rMove) { rMove.week = addDays(rMove.week, Number(v) || 0); rMove.view = "week"; rMove.conflict = null; rMoveRender(); } break;
    case "rMoveCal": if (rMove) { rMove.view = "month"; rMove.month = parse(rMove.week); rMove.conflict = null; rMoveRender(); } break;
    case "rMoveWeekView": if (rMove) { rMove.view = "week"; if (rMove.sel) rMove.week = mondayOf(rMove.sel); rMove.conflict = null; rMoveRender(); } break;
    case "rMovePick": if (rMove) {
      if (rMoveBusy) break;
      if (b.getAttribute("aria-disabled") === "true" || b.classList.contains("origin") || b.classList.contains("past")) {
        toast(b.classList.contains("origin") ? "Même créneau." : "Ce créneau est passé.");
        break;
      }
      const dest = rMoveDest(b.dataset.d, b.dataset.m || "soir");
      const toK = (b.dataset.k || (dest && dest.k) || "");
      if (rMove.fromW === (dest && dest.w) && rMove.fromK === toK) { toast("Même créneau."); break; }
      rMove.sel = b.dataset.d; rMove.meal = b.dataset.m || "soir"; rMove.conflict = null;
      await rMoveRun("move");
    } break;
    case "rMoveMonth": if (rMove) { const m = rMove.month; rMove.month = new Date(m.getFullYear(), m.getMonth() + Number(b.dataset.d), 1); rMove.conflict = null; rMoveRender(); } break;
    case "rMoveDay": if (rMove) { rMove.sel = b.dataset.d; rMove.conflict = null; rMoveRender(); } break;
    case "rMoveMeal": if (rMove) { rMove.meal = b.dataset.m; rMove.conflict = null; rMoveRender(); } break;
    case "rMoveGo": if (!rMoveBusy) await rMoveRun("move"); break;
    case "rMoveDo": if (!rMoveBusy) await rMoveRun(b.dataset.mode); break;
    case "rMoveCancel": {
      if (rMoveBusy) break;
      if (rMove) rMove.conflict = null;
      const box = document.querySelector("#sheet .r-move-conflict");
      if (box) box.remove();
      if (rMove) rMoveRender();
    } break;
    case "rRecipe": rRecipeSheet(v); break;
    case "rRecipeTab": rRecipeSheet(v,b.dataset.tab); break;
    case "rEditSteps": rEditStepsSheet(v); break;
    case "rCorrect": {
      const f = b.closest("#rIngEditForm");
      const typed = f && (f.querySelectorAll("#rIngEditRows .field").length !== Number(f.dataset.n) ||
        [...f.querySelectorAll("#rIngEditRows input")].some(i => i.value !== i.defaultValue));
      if (typed && !confirm("Ce que vous venez de taper n’est pas enregistré et ne sera pas repris dans la recette. Continuer ?")) break;
      mzOpenCorrection(v, b.dataset.tab || "ing"); break;
    }
    case "rVarEdit": rVarSheet(v, b.dataset.m || ""); break;
    case "rVarDel": rVarDelete(v, b.dataset.m || ""); break;
    case "rFryer": rFryerSheet(); break;
    case "rStepAdd": {const box=document.querySelector("#rStepsRows");if(box)box.insertAdjacentHTML("beforeend",rStepRow());break;}
    case "rStepDelete": b.closest(".r-step-edit")?.remove();break;
    case "rStepUp": {const row=b.closest(".r-step-edit");if(row?.previousElementSibling)row.parentElement.insertBefore(row,row.previousElementSibling);break;}
    case "rStepDown": {const row=b.closest(".r-step-edit");if(row?.nextElementSibling)row.parentElement.insertBefore(row.nextElementSibling,row);break;}
    case "rRecipeServ": {
      const legacy=cev(`(()=>{const s=${slotJs(v)};return !!(s&&Array.isArray(s.ingCustom)&&s.ingCustom.length&&!Number(s.ingCustomPeople));})()`);
      if(legacy){const raw=prompt("Cette recette contient des quantités personnalisées anciennes. Pour combien de personnes ces quantités ont-elles été saisies ? (Ex. 7 pour les 14 tranches de pain)");if(raw===null)break;const base=Number(raw.trim());if(!Number.isInteger(base)||base<1||base>100){alert("Indique un nombre entier de personnes entre 1 et 100.");break;}cev(`(()=>{const s=${slotJs(v)};if(s)s.ingCustomPeople=${base};})()`);}
      const delta=Number(b.dataset.d)||0;
      const n=cev(`(()=>{const s=${slotJs(v)};if(!s)return null;s.n=Math.max(1,Math.min(30,(s.n||menu.people||4)+${delta}));return s.n;})()`);
      if(n!==null){carnetSave();rRecipeSheet(v);}break;
    }
    case "rRecipeFav": {
      const x=cev(`(()=>{const s=${slotJs(v)},r=s&&recipes[s.id];if(!r)return null;return {id:s.id,recipe:{...r,fav:!r.fav}};})()`);
      if(x){await cev(`saveRecipe(${JSON.stringify(x.id)},${JSON.stringify(x.recipe)})`);rRecipeSheet(v);}break;
    }

    case "rCook": await rCookStart(v); break;
    case "rHomeCook": await rCookStart("", v); break;
    case "rHomeFav": {
      const changed = cev(`(()=>{const id=${JSON.stringify(v)},r=recipes[id];if(!r)return null;r.fav=!r.fav;return {id,fav:r.fav};})()`);
      if (changed) {
        try { await cev(`saveRecipe(${JSON.stringify(changed.id)},recipes[${JSON.stringify(changed.id)}])`); } catch (err) { console.warn("Favori", err); }
        homeRecipeSheet(homeRecipeFromCarnet(changed.id));
      }
      break;
    }
    case "rCookNext": rCookMove(1); break;
    case "rCookPrev": rCookMove(-1); break;
    case "rCookRecipe": rCookShowRecipe(); break;
    case "rCookBack": rCookRestore(); break;
    case "rCookExit": rCookExit(); break;
    case "rCookMode": await rCookPick(v); break;
    case "rRecipeMode": rRecipeMode(v, b.dataset.m); break;
    case "rCookChoose": rCookChoose(); break;
    case "rFav": {
      const changed=cev(`(()=>{const s=${slotJs(v)};const r=s&&recipes[s.id];if(!r)return null;r.fav=!r.fav;return {id:s.id,recipe:r,fav:r.fav};})()`);
      if(changed){
        // Persist recipe favourites through the Carnet's recipe store, not only menu state.
        try { await cev(`saveRecipe(${JSON.stringify(changed.id)},recipes[${JSON.stringify(changed.id)}])`); } catch(err) { console.warn("Favori",err); }
        carnetSave(changed.fav?"Recette ajoutée aux favoris.":"Recette retirée des favoris."); mealSlotSheet(v);
      }
      break;
    }
    case "rEditIngredients": rEditIngredientsSheet(v); break;
    case "rQuantities": rQuantitiesSheet(v); break;
    case "rPhotoEdit": {
      if (typeof mzPhotoPickOpen === "function") mzPhotoPickOpen(v);
      else toast("Changement de photo indisponible.");
      break;
    }
    case "rRename": {
      const data=cj(`(()=>{const s=${slotJs(v)},r=s&&recipes[s.id];return r?{id:s.id,name:r.name}:null})()`);
      if(!data)break;
      const name=prompt("Nouveau nom de la recette :",data.name);
      if(name===null||!name.trim()||name.trim()===data.name)break;
      const updated=cev(`(()=>{const r=recipes[${JSON.stringify(data.id)}];if(!r)return null;return {...r,name:${JSON.stringify(name.trim())}}})()`);
      if(updated)try{
        await cev(`(async()=>{
          const id=${JSON.stringify(data.id)},wanted=${JSON.stringify(name.trim())};
          saveRecipe(id,{...recipes[id],name:wanted});
          if(!cloudOn())throw Error("Connexion au carnet commun indisponible");
          // Attendre une éventuelle synchronisation déjà en cours.
          for(let i=0;i<40&&cloud.busy;i++)await new Promise(r=>setTimeout(r,250));
          if(cloud.busy)throw Error("Synchronisation déjà en cours : réessayez");
          await cloudPush();
          if((cloud.lastErr||[]).length)throw Error(cloud.lastErr.join(" ; "));
          const {data:remote,error}=await cloud.sb.from("recipes").select("name").eq("legacy_id",id).maybeSingle();
          if(error)throw error;
          if(!remote||remote.name!==wanted)throw Error("Le nouveau nom n’est pas confirmé dans Supabase");
        })()`);
        carnetSave("Recette renommée et synchronisée");mealSlotSheet(v);
      }catch(err){console.error(err);alert("Renommage non confirmé dans le carnet commun : "+(err.message||err));}
      break;
    }
    case "rIngAdd": {
      const rows=document.querySelector("#rIngEditRows");if(!rows)break;
      const row=document.createElement("div");row.className="field";row.style.cssText="display:flex;gap:8px;align-items:center;margin:8px 0";
      row.innerHTML='<input class="input" aria-label="Ingrédient" placeholder="Ingrédient" style="flex:2;min-width:0"><input class="input" aria-label="Quantité" placeholder="Quantité (ex. 200 g)" style="flex:1;min-width:0"><button type="button" class="btn" data-act="rIngDelete" aria-label="Supprimer">×</button>';
      rows.appendChild(row);break;
    }
    case "rIngDelete": b.closest(".field")?.remove();break;
    case "rVariant": {
      const x=weekSlots(rWeek)[v]; if(!x || !x.s || !x.s.id) break;
      const url=CARNET_URL+"?variante="+encodeURIComponent(x.s.id)+"&repasSemaine="+encodeURIComponent(rWeek)+"&repasCase="+encodeURIComponent(v);
      window.location.assign(url); break;
    }
    case "rRecipeOpen":
      if (rCookSession) { rCookShowRecipe(); break; }
      rRecipeOpen(v, b.dataset.id); return;
    case "rLockAll": {
      const n = cev(`(()=>{let n=0;for(const k of SLOT_ORDER){const s=W()[k];if(s&&recipes[s.id]&&!s.lock&&!isPast(k)&&s.mealState!=="Courses faites"&&s.mealState!=="Terminé"){s.lock=true;s.keep=true;s.mealState="En courses";n++;}}return n;})()`);
      shopIncludeWeek();
      carnetSave(`${n} repas validé${n > 1 ? "s" : ""} : les ingrédients partent dans les courses.`, "courses"); break;
    }
    case "rReroll": {
      const out = cj(`(()=>{const k=${JSON.stringify(v)},s=W()[k];const r=typeof nextIdea==="function"?nextIdea(k):{id:bestFor(k,s&&s.id?[s.id]:[])||"",cycled:false};if(!r.id)return r;W()[k]=Object.assign({},s||{},{id:r.id,n:s&&s.n?s.n:menu.people,edAt:Date.now()});delete W()[k].__removed;delete W()[k].rmAt;if(W()[k].left||W()[k].note){delete W()[k].left;delete W()[k].note;delete W()[k].keep;}return r;})()`);
      if (!out || !out.id) { toast("Pas d'autre recette possible avec ces réglages."); break; }
      const applied = mzApplyPickedRecipe(v, out.id);
      rClearSheetStack(); closeSheet(); mealSlotSheet(v);
      try { await applied; } catch (err) { console.warn("rReroll", err); }
      carnetSave(); mzFlushSharedMenu(); mzRefreshCoursesPaint();
      if (out.cycled) toast("Toutes les recettes compatibles ont été proposées : nouveau cycle.");
      break;
    }
    case "rChoose": rPick = { k: v, role: b.dataset.r, q: "" }; rPickSheet(); break;
    case "rPickImport": await rPickImport(v); break;
    case "rPut": {
      const { k, role } = rPick;
      const announced = mzAnnounceLockedShop(k, () => {
        if (role === "main") cev(`(()=>{const k=${JSON.stringify(k)},s=W()[k];W()[k]=Object.assign({},s||{},{id:${JSON.stringify(v)},n:s&&s.n?s.n:menu.people,edAt:Date.now()});delete W()[k].__removed;delete W()[k].rmAt;if(W()[k].left||W()[k].note){delete W()[k].left;delete W()[k].note;delete W()[k].keep;}})()`);
        else cev(`(()=>{const s=W()[${JSON.stringify(k)}];if(s)s[${JSON.stringify(role)}]=${JSON.stringify(v)};})()`);
      });
      if (role === "main") { try { await mzApplyPickedRecipe(k, v); } catch (err) { console.warn("rPut", err); } }
      carnetSave(); mzFlushSharedMenu(); mzRefreshCoursesPaint(); mealSlotSheet(k);
      if (announced && announced.msg) toast(announced.msg, null, null, $("#sheet .meal-shop-sent") || b, "courses");
      break;
    }
    case "rGoCourses": {
      view = "courses";
      try { cxInList = false; } catch (_) {}
      try { LS.set("mz_view", "courses"); LS.set("mz_cx_inlist", false); } catch (_) {}
      if (typeof closeSheet === "function") closeSheet();
      render();
      break;
    }
    case "rSendShop":
    case "rState":
    case "rBought": {
      const st = act === "rBought" ? "Courses faites" : act === "rSendShop" ? "En courses" : b.dataset.state;
      const msg = await writeMealStatus(v, st);
      mzPaintSlotBadge(v, st);
      if (msg) carnetSave();
      try { if (typeof render === "function") render(); } catch (_) {}
      mealSlotSheet(v);
      if (msg) toast(msg, null, null, $("#sheet .meal-send-shop") || $("#sheet .meal-shop-sent") || $("#sheet .meal-status") || b, "courses");
      break;
    }
    case "rQuickIng": {
      const box = b.closest(".meal-quick-add");
      const name = (box && box.querySelector("[name=qn]") ? box.querySelector("[name=qn]").value : "").trim();
      const qt = (box && box.querySelector("[name=qq]") ? box.querySelector("[name=qq]").value : "").trim();
      if (!name) { toast("Écrivez l'ingrédient.", null, null, box || b); break; }
      const items = slotIngredients(v).map(i => ({ n: i.n, qt: i.qt || "", key: i.key }));
      items.push({ n: name, qt, key: "" });
      const onCourses = MEAL_LOCK_STATES.includes(mealState((weekSlots(rWeek)[v] || {}).s));
      cev(`(()=>{const s=${slotJs(v)};if(!s)return;
        const arr=${JSON.stringify(items)};
        s.ingCustomPeople=Number(s.n)||Number(menu.people)||4;
        s.ingCustom=arr.map((i,j)=>{
          if(i.key)return {n:i.n,qt:i.qt||"",key:i.key};
          const m=String(i.qt||"").match(/^([\\d.,\\/ ]+)\\s*(.*)$/);
          const u=m?m[2].trim():"";
          return {n:i.n,qt:i.qt||"",key:norm(i.n)+"|"+u.toLowerCase()+"#"+j};
        });
      })()`);
      carnetSave(onCourses ? "Ajouté à ce repas et à la liste de courses." : "Ajouté à ce repas.", "courses");
      mealSlotSheet(v); break;
    }
    case "rLock": {
      const cur = mealState(cj(`${slotJs(v)}`));
      const msg = await writeMealStatus(v, MEAL_LOCK_STATES.includes(cur) ? "Gardé" : "En courses");
      if (!msg) break;
      carnetSave();
      mealSlotSheet(v);
      toast(msg, null, null, $("#sheet .meal-status"), "courses");
      break;
    }
    case "rKeep": {
      const cur = mealState(cj(`${slotJs(v)}`));
      const msg = await writeMealStatus(v, cur === "Gardé" ? "Proposé" : "Gardé");
      if (!msg) break;
      carnetSave();
      if (b.closest("#sheet")) mealSlotSheet(v);
      toast(msg, null, null, $("#sheet .meal-status") || b, "courses");
      break;
    }
    case "rIng":
      cev(`(()=>{const s=${slotJs(v)};if(!s||!window.MzIngEvt)return;window.MzIngEvt.toggleSlot(s,${JSON.stringify(b.dataset.k)});})()`);
      /* La ligne change sur place, sans attendre le serveur et sans rouvrir la fiche (qui remonterait en haut). */
      rPaintIngTick(b);
      await rSaveIngTicks();
      break;
    case "rServ": {
      const legacy=cev(`(()=>{const s=${slotJs(v)};return !!(s&&Array.isArray(s.ingCustom)&&s.ingCustom.length&&!Number(s.ingCustomPeople));})()`);
      if(legacy){const raw=prompt("Pour combien de personnes les quantités personnalisées ont-elles été saisies ? (Ex. 7 pour le croque-monsieur)");if(raw===null)break;const base=Number(raw.trim());if(!Number.isInteger(base)||base<1||base>100){alert("Indique un nombre entier entre 1 et 100.");break;}cev(`(()=>{const s=${slotJs(v)};if(s)s.ingCustomPeople=${base};})()`);}
      const announced = mzAnnounceLockedShop(v, () => { cev(`(()=>{const s=${slotJs(v)};if(s)s.n=Math.max(1,Math.min(20,(s.n||menu.people||4)+(${+b.dataset.d})));})()`); });
      carnetSave(); mzRefreshCoursesPaint(); mealSlotSheet(v);
      if (announced && announced.msg) toast(announced.msg, null, null, $("#sheet .meal-shop-sent") || b, "courses");
      break;
    }
    case "rSide": cev(`(()=>{const s=${slotJs(v)};if(s)delete s[${JSON.stringify(b.dataset.r)}];})()`); carnetSave(); mealSlotSheet(v); break;
    case "rRemoveChoose": rRemoveChooseSheet(v); break;
    case "rRemovePart": {
      const part=b.dataset.r;
      if(!["main","entree","dessert","all"].includes(part))break;
      const x=weekSlots(rWeek)[v];if(!x||!x.s)break;
      if(part==="all"){
        const locked = !!(x.s && x.s.lock);
        const lines = locked ? slotIngredients(v) : [];
        cev(`(()=>{const s=${slotJs(v)};if(s){s.lock=false;}})()`);
        if (locked) holdCartLines(v, lines);
        cev(`(()=>{const w=W();if(typeof stampRemovedSlot==="function")stampRemovedSlot(w,${JSON.stringify(v)});else w[${JSON.stringify(v)}]={__removed:true};})()`);
        rForgetLocalSlot(v);
        shopIncludeWeek();
        rRemoveContext=null;
        {
          const msg = locked ? "Repas retiré. Les ingrédients pas encore achetés sortent de la liste. Ce qui est déjà coché, ou partagé, reste." : "Repas retiré.";
          const ok = await carnetPersistSlot(msg, "courses", { quiet: true });
          if (!ok) { toast(mzFlushErrorToast(window.mzFlushLastErr)); break; }
          rClearSheetStack();
          closeSheet();
          rSpeakPersistOk(msg, "courses");
        }
        break;
      }else if(part==="main"){
        const locked = !!(x.s && x.s.lock);
        const lines = locked ? slotIngredients(v) : [];
        cev(`(()=>{const s=${slotJs(v)};if(!s)return;delete s.id;delete s.ingCustom;delete s.ingCustomPeople;delete s.noIng;delete s.lock;delete s.mealState;})()`);
        if (locked) holdCartLines(v, lines);
        shopIncludeWeek();
        carnetPersistSlot();
      }else{
        cev(`(()=>{const s=${slotJs(v)};if(s)delete s[${JSON.stringify(part)}];})()`);
        carnetPersistSlot();
      }
      const left=weekSlots(rWeek)[v];
      const still=left&&left.s&&(left.name||left.s.entree||left.s.dessert);
      if(!still){
        rRemoveContext=null;
        const ok = await carnetPersistSlot("Repas retiré.", "courses", { quiet: true });
        if (!ok) { toast(mzFlushErrorToast(window.mzFlushLastErr)); break; }
        rClearSheetStack();
        closeSheet();
        rSpeakPersistOk("Repas retiré.", "courses");
      }
      else rRemoveChooseSheet(v);
      break;
    }
    case "rRemove": {
      const prev = cev(`(()=>{const s=W()[${JSON.stringify(v)}];return s?JSON.parse(JSON.stringify(s)):null;})()`);
      const planPrev = S.carnetPlan && S.carnetPlan.weeks && S.carnetPlan.weeks[rWeek] ? JSON.parse(JSON.stringify(S.carnetPlan.weeks[rWeek][v] || null)) : null;
      cev(`(()=>{const w=W();if(typeof stampRemovedSlot==="function")stampRemovedSlot(w,${JSON.stringify(v)});else w[${JSON.stringify(v)}]={__removed:true,rmAt:Date.now()};})()`);
      rForgetLocalSlot(v);
      const ok = await carnetPersistSlot("Repas retiré.", "courses", { quiet: true });
      if (!ok) {
        cev(`(()=>{const w=W();if(${JSON.stringify(prev)}==null)delete w[${JSON.stringify(v)}];else w[${JSON.stringify(v)}]=${JSON.stringify(prev)};})()`);
        if (S.carnetPlan && S.carnetPlan.weeks) {
          S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
          if (planPrev) S.carnetPlan.weeks[rWeek][v] = planPrev;
          else delete S.carnetPlan.weeks[rWeek][v];
        }
        if (typeof saveLocal === "function") try { saveLocal(); } catch (_) {}
        toast(mzFlushErrorToast(window.mzFlushLastErr));
        break;
      }
      rClearSheetStack();
      closeSheet();
      rSpeakPersistOk("Repas retiré.", "courses");
    } break;
    case "rLeft":
      if (!CK.ready) { rNeedCarnet(() => rLeftSheet(v)); break; }
      try { rLeftSheet(v); } catch (err) { console.warn(err); rNeedCarnet(() => rLeftSheet(v)); }
      break;
    case "rNote": rNoteSheet(v); break;
    case "rNotePut": {
      const inp = $("#rNoteQ"), t = String(b.dataset.t != null ? b.dataset.t : (inp && inp.value.trim()) || "").slice(0, 80);
      if (!t) { toast("Écrivez ce que vous avez mangé, ou touchez un choix."); break; }
      const noteJs = `(()=>{const k=${JSON.stringify(v)},s=W()[k]||{},was=!!s.lock;W()[k]=Object.assign({},s,{note:${JSON.stringify(t)},keep:true,mealState:s.mealState&&s.mealState!=="Proposé"?s.mealState:"Gardé",n:s.n||menu.people,edAt:Date.now()});["id","lock","noIng","left","label","entree","dessert","__removed","rmAt"].forEach(f=>delete W()[k][f]);return was;})()`;
      let was = false;
      if (CK.ready) was = cev(noteJs);
      if (S.carnetPlan) {
        S.carnetPlan.weeks = S.carnetPlan.weeks || {};
        S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
        const s = Object.assign({}, S.carnetPlan.weeks[rWeek][v] || {}, { note: t, keep: true, n: 4, edAt: Date.now() });
        if (!s.mealState || s.mealState === "Proposé") s.mealState = "Gardé";
        ["id", "lock", "noIng", "left", "label", "entree", "dessert", "__removed", "rmAt"].forEach(f => delete s[f]);
        S.carnetPlan.weeks[rWeek][v] = s;
      }
      if (!CK.ready) rNeedCarnet(() => { try { cev(noteJs); carnetSave(); } catch (_) {} }, { toast: false });
      if (was) shopIncludeWeek();
      rClearSheetStack();
      closeSheet();
      await mzWriteHandMeal(v, { note: t, keep: true, n: 4, mealState: "Gardé", edAt: Date.now() });
      carnetSave(`✏️ ${t} : noté.`);
      break;
    }
    case "rLeftPut": {
      const f = b.closest("#sheet"), inp = f && f.querySelector("#rLeftQ");
      const t = String(b.dataset.t != null ? b.dataset.t : (inp && inp.value.trim()) || "du frigo").slice(0, 80);
      const leftJs = `(()=>{const k=${JSON.stringify(v)},s=W()[k]||{},was=!!s.lock;W()[k]=Object.assign({},s,{left:${JSON.stringify(t)},keep:true,n:s.n||menu.people,edAt:Date.now()});delete W()[k].id;delete W()[k].lock;delete W()[k].noIng;delete W()[k].note;delete W()[k].label;delete W()[k].entree;delete W()[k].dessert;delete W()[k].__removed;delete W()[k].rmAt;return was;})()`;
      let was = false;
      if (CK.ready) was = cev(leftJs);
      if (S.carnetPlan) {
        S.carnetPlan.weeks = S.carnetPlan.weeks || {};
        S.carnetPlan.weeks[rWeek] = S.carnetPlan.weeks[rWeek] || {};
        const s = Object.assign({}, S.carnetPlan.weeks[rWeek][v] || {}, { left: t, keep: true, n: 4, edAt: Date.now() });
        delete s.id; delete s.lock; delete s.noIng; delete s.note; delete s.label; delete s.entree; delete s.dessert; delete s.__removed; delete s.rmAt;
        S.carnetPlan.weeks[rWeek][v] = s;
      }
      if (!CK.ready) rNeedCarnet(() => { try { cev(leftJs); carnetSave(); } catch (_) {} }, { toast: false });
      if (was) shopIncludeWeek();
      rClearSheetStack();
      closeSheet();
      await mzWriteHandMeal(v, { left: t, keep: true, n: 4, edAt: Date.now() });
      carnetSave(`🥡 Restes (${t}) : rien à acheter pour ce repas.`, "courses");
      break;
    }
    case "rNum": {
      const [k, d] = v.split(":"), el = $("#rp-" + k); if (!el || !sheetCtx) break;
      sheetCtx[k] = Math.max(0, Math.min(14, (sheetCtx[k] || 0) + +d)); el.textContent = sheetCtx[k]; break;
    }
  }
  } catch (err) {
    console.warn("action repas", act, err);
    toast("Cette action n’a pas abouti. Réessayez.");
  }
});
document.addEventListener("submit",async e => {
  const f=e.target.closest("#rIngEditForm");if(!f||!CK.ready)return;
  e.preventDefault();
  if (typeof mzUx !== "undefined" && !mzUx.guardForm(f)) return;
  try {
  const k=f.dataset.k,items=[];
  for(const row of f.querySelectorAll("#rIngEditRows .field")){
    const inputs=row.querySelectorAll("input"),n=(inputs[0]?.value||"").trim(),qt=(inputs[1]?.value||"").trim();
    if(n)items.push({n,qt});
  }
  if(!items.length){alert("Ajoutez au moins un ingrédient.");return;}
  const mode=f.querySelector('input[name="saveMode"]:checked')?.value||"meal";
  const info=cj(`(()=>{const s=${slotJs(k)},r=s&&recipes[s.id];return s&&r?{id:s.id,people:Number(s.n)||Number(menu.people)||4,recipe:r}:null;})()`);
  if(!info)return;
  let newName="";
  if(mode==="variant"){
    newName=prompt("Nom de la nouvelle variante :",info.recipe.name+" (variante)");
    if(newName===null)return;newName=newName.trim();if(!newName){alert("Indiquez un nom.");return;}
  }
  if(mode==="original"&&rBlockCorrected(info.id))return;
  if(mode==="original"&&!confirm("Modifier définitivement la recette existante pour tous ses futurs usages ?"))return;
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  try{
    if(mode==="meal"){
      const ok=cev(`(()=>{const s=${slotJs(k)};if(!s)return false;const arr=${JSON.stringify(items)};
        s.ingCustomPeople=Number(s.n)||Number(menu.people)||4;
        s.ingCustom=arr.map((i,j)=>{const m=i.qt.match(/^([\\d.,\\/ ]+)\\s*(.*)$/),u=m?m[2].trim():"";return {n:i.n,qt:i.qt,key:norm(i.n)+"|"+u.toLowerCase()+"#"+j};});
        s.noIng=[];delete s.ingEvt;delete s.ingClk;return true;})()`);
      if(!ok)throw Error("Repas introuvable");
    }else{
      const newId=mode==="variant"?"variante-"+Math.random().toString(36).slice(2,11):info.id;
      const result=cev(`(()=>{const r=recipes[${JSON.stringify(info.id)}];if(!r)return null;
        const arr=${JSON.stringify(items)},n=JSON.parse(JSON.stringify(r));
        const old=n.ing||[];
        n.ing=arr.map(i=>{const m=i.qt.match(/^\\s*(\\d+(?:[.,]\\d+)?|\\d+\\s*\\/\\s*\\d+)\\s*(.*)$/);
          const q=m?(m[1].includes("/")?m[1].split("/").map(Number).reduce((a,b)=>a/b):Number(m[1].replace(",","."))):0;
          const u=m?m[2].trim():"";
          const previous=old.find(x=>norm(x.n)===norm(i.n));return {...(previous||{}),n:i.n,q,u};});
        n.serves=${info.people};
        if(${JSON.stringify(mode)}==="variant"){n.name=${JSON.stringify(newName)};n.variantOf=${JSON.stringify(info.id)};delete n.shared;delete n.sharedBy;delete n.cloudAuthor;}
        return n;})()`);
      if(!result)throw Error("Recette introuvable");
      await cev(`saveRecipe(${JSON.stringify(newId)},${JSON.stringify(result)})`);
      cev(`(()=>{const s=${slotJs(k)};if(!s)return;${mode==="variant"?`s.id=${JSON.stringify(newId)};`:""}delete s.ingCustom;delete s.ingCustomPeople;delete s.noIng;delete s.ingEvt;delete s.ingClk;})()`);
    }
    carnetSave(mode==="meal"?"Ingrédients de ce repas enregistrés.":mode==="variant"?"Nouvelle variante enregistrée.":"Recette mise à jour.");
    rRecipeSheet(k,"ing");
  }catch(err){console.error(err);alert("Enregistrement non confirmé : "+(err.message||err));}
  } finally { if (typeof mzUx !== "undefined") mzUx.unguardForm(f); }
});

function rPickShowResults() {
  const head = $("#rPickHead");
  if (head) head.scrollIntoView({ block: "start" });
}
document.addEventListener("focusin", e => { if (e.target.id === "rPickF") setTimeout(rPickShowResults, 250); });
document.addEventListener("input", e => {
  if (e.target.id === "rPickF" && rPick) { $("#rPickList").innerHTML = rPickList(e.target.value); rPickShowResults(); }
  if (e.target.id === "rPickQ" && rPick) {
    $("#rPickList").innerHTML = rPickList(e.target.value);
    rPickWebLinks();
  }
});
document.addEventListener("submit", async e => {
  const f = e.target.closest("form[data-form]"); if (!f || !["rPropose", "rPrefs"].includes(f.dataset.form)) return;
  e.preventDefault();
  if (typeof mzUx !== "undefined" && !mzUx.guardForm(f)) return;
  try {
    if (!CK.ready) { toast("Le Carnet de menus charge encore…"); return; }
    cev(`curWeek=${JSON.stringify(rWeek)}`);
    if (f.dataset.form === "rPropose") {
      const all = chipVal(f, "rfill") === "all", lock = chipVal(f, "rmode") === "lock";
      const before = cev(`SLOT_ORDER.filter(k=>W()[k]&&recipes[W()[k].id]).length`);
      cev(`planWeek(${all})`);
      let n = cev(`SLOT_ORDER.filter(k=>W()[k]&&recipes[W()[k].id]&&!isPast(k)&&!W()[k].lock).length`);
      if (lock) { cev(`(()=>{for(const k of SLOT_ORDER){const s=W()[k];if(s&&recipes[s.id]&&!isPast(k)&&s.mealState!=="Courses faites"&&s.mealState!=="Terminé"){s.lock=true;s.keep=true;s.mealState="En courses";}}})()`); shopIncludeWeek(); }
      const after = cev(`SLOT_ORDER.filter(k=>W()[k]&&recipes[W()[k].id]).length`);
      const held = cev(`SLOT_ORDER.filter(k=>W()[k]&&recipes[W()[k].id]&&!isPast(k)&&(W()[k].lock||W()[k].keep)).length`);
      const kept = all && held && !lock ? ` (${held} repas gardés ou déjà dans les courses n'ont pas été changés)` : "";
      const msg = after === before && !all ? "Rien à remplir : toutes les cases sont prises." : lock ? `Semaine proposée : tous les repas sont dans les courses 🛒.` : `${n} repas proposés${kept}. Touchez un repas pour le garder ou l'ajouter aux courses.`;
      if (typeof repasDemoMode === "function" && repasDemoMode()) {
        toast(msg);
        rClearSheetStack();
        closeSheet();
        return;
      }
      rSyncPlanFromCarnet();
      await rPersistAndClose(msg, "courses");
    } else {
      const fd = Object.fromEntries(new FormData(f).entries()), days = {};
      for (const d of RDAYS) if (fd["st-" + d]) days[d] = fd["st-" + d];
      const p = { veg: sheetCtx.veg, fish: sheetCtx.fish, lightEve: !!fd.lightEve, varyMeat: !!fd.varyMeat, skip: chipVals(f, "rskip"), avoid: (fd.avoid || "").trim(), days };
      cev(`Object.assign(menu.prefs, ${JSON.stringify(p)})`);
      if (typeof repasDemoMode === "function" && repasDemoMode()) {
        toast("Réglages enregistrés.");
        rClearSheetStack();
        closeSheet();
        return;
      }
      await rPersistAndClose("Réglages enregistrés.");
    }
  } catch (err) {
    console.warn("feuille repas", err);
    toast("L'enregistrement n'a pas abouti. Vos choix sont conservés, réessayez.");
  } finally {
    if (typeof mzUx !== "undefined") mzUx.unguardForm(f);
  }
});
/* Reprise d’app : app.js (visibility + mzScheduleCarnetRemoteSync) — pas de carnetRefresh en doublon ici. */
// start loading the carnet early, so Repas opens quickly
// Démarrage du Carnet caché après le premier affichage (deux images), pas pendant le chargement des scripts de Maisonnée.
function mzCarnetBootSoon() {
  const go = () => { try { if (mzCarnetEmbedAllowed()) carnetBoot(); else setTimeout(() => { if (mzCarnetEmbedAllowed()) carnetBoot(); }, 400); } catch (_) {} };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go, 60)));
  else setTimeout(go, 150);
}
window.mzCarnetBootSoon = mzCarnetBootSoon;
mzCarnetBootSoon();
if (view === "repas") render();

// Sélecteur compact des portions : même donnée et même calcul que les anciens boutons.
document.addEventListener("change", e => {
  const el=e.target.closest("select[data-meal-portion]"); if(!el || !CK.ready) return;
  const k=el.dataset.mealPortion;
  let f=Number(el.value);
  if(el.value==="custom") {
    const old=cj(`(()=>{const s=${slotJs(k)};return mealPortionFactor(s);})()`);
    const input=prompt("Coefficient de portion pour ce repas (0,25 à 4)",String(old).replace('.',','));
    if(input===null){mealSlotSheet(k);return;}
    f=Number(input.replace(',','.'));
  }
  if(!Number.isFinite(f)||f<0.25||f>4){alert("Coefficient entre 0,25 et 4 requis");mealSlotSheet(k);return;}
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  const announced = mzAnnounceLockedShop(k, () => { cev(`(()=>{const s=${slotJs(k)};if(s)s.portionMultiplier=${f};})()`); });
  carnetSave(); mzRefreshCoursesPaint(); mealSlotSheet(k);
  if (announced && announced.msg) toast(announced.msg, null, null, $("#sheet .meal-shop-sent") || el, "courses");
});

// États explicites conservés dans le carnet commun et synchronisés par le pont existant.
document.addEventListener("change", e => {
  const el=e.target.closest("select[data-meal-state]"); if(!el || !CK.ready) return;
  const k=el.dataset.mealState, state=el.value;
  if(!MEAL_STATES.includes(state)) return;
  cev(`curWeek=${JSON.stringify(rWeek)}`);
  writeMealStatus(k, state).then(msg => { if (msg) carnetSave(); mealSlotSheet(k); if (msg) toast(msg, null, null, $("#sheet .meal-status"), "courses"); else mealSlotSheet(k); });
});

// Mode cuisine local à Maisonnée : aucun changement de page ni de données Carnet.
let rCookSession = null;
let rCookRecipeVisible = false;
// A native <dialog> occupies the browser top layer: close it before showing cooking mode.
document.querySelector("#sheet").addEventListener("close", () => {
  if (rCookSession && rCookRecipeVisible) {
    rCookRecipeVisible = false;
    rCookDraw();
  }
});
function rCookNormSteps(raw) {
  if (typeof normalizeCookSteps === "function") return normalizeCookSteps(raw);
  if (raw == null || raw === "") return [];
  if (typeof raw === "string") {
    const t = raw.trim();
    if ((t.startsWith("[") || t.startsWith("{")) && t.length > 2) {
      try { return rCookNormSteps(JSON.parse(t)); } catch (e) {}
    }
    let s = t.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|h[1-6])>/gi, "\n").replace(/<[^>]+>/g, " ");
    return s.split(/\n+/).map(x => x.replace(/^\s*\d+[\.)\-]\s*/, "").replace(/^\s*[•\-–]\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  }
  if (Array.isArray(raw)) {
    const out = [];
    for (const x of raw) {
      const part = typeof x === "string" || typeof x === "number" ? rCookNormSteps(String(x)) : x && typeof x === "object" ? rCookNormSteps(x.t || x.text || x.title || x.step || x.html || x.body || "") : [];
      for (const p of part) if (p && !out.includes(p)) out.push(p);
    }
    return out;
  }
  return [];
}
function rCookFromBook(id, name) {
  if (!id && !name) return null;
  const rec = id ? homeRecipeFromBook(id) : null;
  if (rec && rec.steps && rec.steps.length) {
    return { name: rec.name, photo: rec.ph || "", steps: rCookNormSteps(rec.steps), id: rec.id || id, ing: rec.ing || [] };
  }
  const list = S.recipes || [];
  const r = mzRx(list.find(x => x && (x.legacy_id === id || x.id === id || ("c-" + x.id) === id || (name && x.name === name))));
  if (!r) return rec ? { name: rec.name, photo: rec.ph || "", steps: [], id: rec.id || id, ing: rec.ing || [] } : null;
  const ing = (r.ing || []).filter(i => i && i.n).map(i => ({ n: String(i.n).trim(), qt: homeQty(i.q, i.u) }));
  return { name: r.name || name || "Recette", photo: mzRecipePhoto(r) || "", steps: rCookNormSteps(r.steps), id: r.legacy_id || r.id, ing };
}
function rCookSlotId(k) {
  if (CK.ready && k) {
    try { const id = cj(`(()=>{const s=${slotJs(k)};return (s&&s.id)||"";})()`); if (id) return id; } catch (_) {}
  }
  const plan = (weekSlotsFromPlan(rWeek) || {})[k] || {};
  if (plan.s && plan.s.id) return plan.s.id;
  const meals = (weekSlotsFromMeals(rWeek) || {})[k] || {};
  return (meals.s && (meals.s.id || meals.s.recipe_id)) || "";
}
function rCookSlotName(k) {
  const x = (weekSlots(rWeek) || {})[k] || (weekSlotsFromPlan(rWeek) || {})[k] || {};
  return x.name || x.note || x.left || "";
}
let mzDetailP = null, mzDetail = null;
function mzLoadDetail() {
  if (mzDetailP) return mzDetailP;
  const base = typeof CARNET_URL === "string" ? CARNET_URL : "../";
  mzDetailP = fetch(base + "etapes-detaillees.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).then(d => { mzDetail = d; return d; }).catch(() => null);
  return mzDetailP;
}
function mzStepsFromDetail(id, name) {
  const pack = mzDetail && mzDetail.recipes;
  if (!pack) return [];
  const rec = (id && (pack[id] || pack[String(id).replace(/^sh-.*?-(r\d*-)/, "$1")])) || null;
  if (rec && rec.steps) return rCookNormSteps(rec.steps);
  if (!name) return [];
  const want = String(name).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const v of Object.values(pack)) {
    if (!v || !v.name) continue;
    const n = String(v.name).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (n === want) return rCookNormSteps(v.steps);
  }
  return [];
}
async function rCookPayload(k, recipeId) {
  const id = recipeId || rCookSlotId(k);
  const name = recipeId ? "" : rCookSlotName(k);
  if (CK.ready) {
    try {
      let data = cj(`typeof cookStepsOf==="function"?cookStepsOf(${JSON.stringify(id || name)}):null`);
      if (data && data.steps && data.steps.length) {
        if (!(data.ing && data.ing.length)) {
          const book = rCookFromBook(id, data.name || name);
          if (book && book.ing) data.ing = book.ing;
        }
        return data;
      }
      await cev(`(async()=>{if(window.cmDetailReady)await Promise.race([window.cmDetailReady,new Promise(r=>setTimeout(r,2500))]);})()`);
      data = cj(`typeof cookStepsOf==="function"?cookStepsOf(${JSON.stringify(id || name)}):null`);
      if (data && data.steps && data.steps.length) {
        if (!(data.ing && data.ing.length)) {
          const book = rCookFromBook(id, data.name || name);
          if (book && book.ing) data.ing = book.ing;
        }
        return data;
      }
    } catch (_) {}
  }
  if (typeof loadRecipes === "function") { try { await loadRecipes(); } catch (_) {} }
  await mzLoadDetail();
  let data = rCookFromBook(id, name);
  const extra = mzStepsFromDetail(id, (data && data.name) || name);
  if (extra.length) {
    if (!data) data = { name: name || "Recette", photo: "", steps: extra, id };
    else data.steps = extra;
  }
  return data;
}
async function rCookStart(k, recipeId) {
  carnetBoot();
  rClearSheetStack();
  if (typeof closeSheet === "function") closeSheet();
  rCookRecipeVisible = false;
  rCookSession = {
    k: k || "",
    id: recipeId || "",
    data: { name: "Préparation", photo: "", steps: ["Chargement des étapes…"] },
    i: 0,
    loading: true
  };
  rCookDraw();
  let data = await rCookPayload(k, recipeId);
  if (!data || !data.steps || !data.steps.length) {
    if (!CK.ready) {
      toast("Chargement des étapes…");
      rNeedCarnet(() => { rCookStart(k, recipeId); }, { toast: false });
      return;
    }
    rCookExit(true);
    toast("Pas d'étapes notées pour cette recette.");
    return;
  }
  data = rCookPourRepas(k, { ...data, steps: rCookWithPrep(data) });
  rCookSession = { k: k || "", id: data.id || recipeId || "", data, i: 0 };
  // « Comment le cuire ? » : si la recette existe en plusieurs modes (four, air fryer, autocuiseur…), on le demande avant les étapes.
  const info = rCookModes(rCookSession.id);
  if (info.modes.length > 1) {
    rCookSession.modes = info.modes;
    rCookSession.mode = info.modes.some(m => m.k === info.pick) ? info.pick : info.modes[0].k;
    rCookSession.choose = true;
  }
  rCookDraw();
}
/** Le repas a une variante air fryer ? (même réponse que le Carnet : modesOf). Mémorisé par recette une fois le Carnet prêt. */
const rAfMemo = new Map();
function rHasAirfryer(id) {
  if (!id || !CK.ready) return false;
  if (!rAfMemo.has(id)) { try { rAfMemo.set(id, rCookModes(id).modes.some(m => m.k === "airfryer")); } catch (_) { return false; } }
  return rAfMemo.get(id);
}
const rAfTag = id => (rHasAirfryer(id) ? ` <span class="mz-af" title="Faisable à l’air fryer">🌀</span>` : "");
/** Boutons « Comment le cuire ? » d'une fiche recette (le mode choisi change les étapes affichées, comme dans le Carnet). */
function rModeChips(k, id) {
  const cm = rCookModes(id);
  if (cm.modes.length < 2) return "";
  const cur = cm.modes.some(m => m.k === cm.pick) ? cm.pick : cm.modes[0].k;
  return `<div class="mz-modes"><p class="group-h" style="margin:14px 0 6px">Comment le cuire ?</p><div class="chips">${cm.modes.map(m => `<button type="button" class="chip" data-act="rRecipeMode" data-v="${esc(k)}" data-m="${esc(m.k)}" aria-pressed="${m.k === cur}">${RCOOK_ICON[m.k] || "🍽️"} ${esc(m.label)}${m.time ? ` · ${m.time} min` : ""}</button>`).join("")}</div></div>`;
}
function rRecipeMode(k, m) {
  let id = ""; try { id = cj(`(()=>{const s=${slotJs(k)};return s&&s.id||"";})()`); } catch (_) {}
  if (!id) return;
  try { cev(`(()=>{const id=${JSON.stringify(id)};cookModePick[id]=${JSON.stringify(m)};LS.set("cm_cookmode",cookModePick);if(typeof stepPick==="object"&&stepPick)stepPick[id]="det";})()`); } catch (_) {}
  rRecipeSheet(k, "steps");
}
const RCOOK_ICON = { four: "♨️", airfryer: "🌀", autocuiseur: "🥘", poele: "🍳", casserole: "🍲", cocotte: "🍲", cocottefour: "🍲", micro: "📡", vapeur: "💨" };
/** Les façons de cuire cette recette (Carnet : modesOf) et le mode déjà choisi (cookModePick). */
function rCookModes(id) {
  try {
    return cj(`(()=>{const id=${JSON.stringify(id)};const L=typeof modesOf==="function"?modesOf(id):[];return {modes:L.map(m=>({k:m.k,label:m.label,time:m.time||0})),pick:(typeof cookModePick==="object"&&cookModePick&&cookModePick[id])||""};})()`);
  } catch (_) { return { modes: [], pick: "" }; }
}
/** Un mode est choisi : on le mémorise dans le Carnet (comme sa fiche recette) puis on recharge les étapes de CE mode. */
async function rCookPick(k) {
  const s = rCookSession; if (!s || !s.modes) return;
  // Le mode ne change les étapes que dans la version détaillée : on la sélectionne pour cette recette (comme l'onglet « Étapes détaillées » du Carnet).
  try { cev(`(()=>{const id=${JSON.stringify(s.id)};cookModePick[id]=${JSON.stringify(k)};LS.set("cm_cookmode",cookModePick);if(typeof stepPick==="object"&&stepPick)stepPick[id]="det";})()`); } catch (_) {}
  let data = null;
  try { data = cj(`cookStepsOf(${JSON.stringify(s.id)})`); } catch (_) {}
  if (data && data.steps && data.steps.length) s.data = { ...s.data, steps: rCookPourRepas(s.k, { steps: rCookWithPrep(data) }).steps, prep: data.prep || "", photo: data.photo || s.data.photo };
  s.mode = k; s.choose = false; s.i = 0;
  rCookDraw();
}
/** Pas à pas d'un repas : étapes et ingrédients suivent le nombre de personnes et la portion prévus. */
function rCookPourRepas(k, data) {
  if (!k || !CK.ready) return data;
  try {
    const x = cj(`(()=>{const s=${slotJs(k)},r=s&&(typeof rx==="function"?rx(s.id):recipes[s.id]);if(!r)return null;
      const f=(s.n||menu.people||4)*mealPortionFactor(s)/(r.serves||4);
      const ing=Array.isArray(s.ingCustom)?null:(r.ing||[]).filter(i=>i&&i.n).map(i=>{const[q,u]=toBase(i.q,i.u);return{n:i.n.trim(),qt:q?fmt(q*ingMult(r,i,f*(r.serves||4)),u)||"":""};});
      return{ratio:f,ing,steps:${JSON.stringify(data.steps || [])}.map(t=>CarnetEtapes.scaleStepText(t,f))};})()`);
    if (!x) return data;
    return { ...data, steps: x.steps, ...(x.ing && x.ing.length ? { ing: x.ing } : {}) };
  } catch (_) { return data; }
}
function rCookChoose() { if (!rCookSession || !rCookSession.modes) return; rCookSession.choose = true; rCookRecipeVisible = false; rCookDraw(); }
/** Étapes affichées : la « préparation » du Carnet (sortir le matériel, couper…) passe en première étape, comme dans le Carnet. */
function rCookWithPrep(data) {
  const steps = Array.isArray(data && data.steps) ? data.steps.slice() : [];
  const prep = String((data && data.prep) || "").trim();
  return prep && steps.length && !String(steps[0]).startsWith("Avant de commencer") ? ["Avant de commencer : " + prep, ...steps] : steps;
}
/** Réglage air fryer lu dans les étapes : première température « 180 °C » et plus longue durée « 45 à 50 min ». */
/** Phases de cuisson lues dans les étapes air fryer : clause par clause, avec la dernière température vue (le préchauffage la donne souvent). */
function rAirfryerPhases(steps) {
  let cur = null; const out = [];
  for (const st of steps || []) for (const sent of String(st).split(/(?<=[.!?])\s+/)) for (const cl of sent.split(/[;,]|\bpuis\b/)) {
    const t = cl.match(/(\d{2,3})\s?°\s?C/); if (t) cur = Number(t[1]);
    const d = cl.match(/(?:cuis|cuire|rôti|enfourn|grill|gratin)\w*[^.]*?(\d{1,3})(?:\s?(?:à|-|–)\s?(\d{1,3}))?\s?min/i);
    if (d && cur) { const mn = Number(d[1]), mx = Number(d[2] || d[1]), last = out[out.length - 1]; if (last && last.temp === cur) { last.min += mn; last.max += mx; } else out.push({ temp: cur, min: mn, max: mx }); }
  }
  return out;
}
function rCookAirfryerHint(steps) {
  const ph = rAirfryerPhases(steps);
  if (ph.length) return ph.map(p => `${p.temp} °C ${p.min === p.max ? p.min : p.min + " à " + p.max} min`).join(" puis ");
  const all = (steps || []).join(" "), t = all.match(/(\d{2,3})\s?°\s?C/);
  let best = null;
  for (const m of all.matchAll(/(\d{1,3})(?:\s?(?:à|-|–)\s?(\d{1,3}))?\s?min/gi)) { const hi = Number(m[2] || m[1]); if (!best || hi > best.hi) best = { hi, raw: m[2] ? m[1] + " à " + m[2] : m[1] }; }
  if (!t && !best) return "";
  return (t ? t[1] + " °C" : "") + (t && best ? " · " : "") + (best ? best.raw + " min" : "");
}
function rCookEl() {
  let el = document.querySelector("#mzCookOverlay");
  if (el && el.tagName === "DIALOG") {
    try { if (el.open) el.close(); } catch (_) {}
    el.remove();
    el = null;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "mzCookOverlay";
    el.className = "mz-cook-overlay";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Cuisiner pas à pas");
    document.body.appendChild(el);
  }
  return el;
}
function rCookDraw(){
  if(!rCookSession)return;
  const {data,i}=rCookSession,steps=data.steps||[],n=steps.length;
  const el=rCookEl();
  if(rCookRecipeVisible){
    const ing=Array.isArray(data.ing)?data.ing.filter(x=>x&&x.n):[];
    el.innerHTML=`<div class="mz-cook-shell">
      <header class="mz-cook-header"><h2>📖 Fiche recette</h2><strong>${esc(data.name||"Recette")}</strong><div class="mz-cook-buttons"><button class="btn primary" data-act="rCookBack">← Revenir à la préparation</button><button class="btn" data-act="rCookExit">← Retour au repas</button></div></header>
      <div class="mz-cook-layout"><main class="mz-cook-main mz-cook-fiche">
        ${data.photo?`<img src="${esc(data.photo)}" alt="">`:""}
        ${ing.length?`<h3>Ingrédients</h3><ul class="mz-cook-ings">${ing.map(x=>`<li>${esc(x.n)}${x.qt?` · ${esc(x.qt)}`:""}</li>`).join("")}</ul>`:""}
        <h3>Étapes</h3>${n?`<ol class="mz-cook-all-steps">${steps.map(st=>`<li>${esc(st)}</li>`).join("")}</ol>`:`<p class="muted">Aucune étape notée.</p>`}
      </main></div>
    </div>`;
  } else if(rCookSession.choose){
    const ms=rCookSession.modes||[];
    el.innerHTML=`<div class="mz-cook-shell">
      <header class="mz-cook-header"><h2>👨‍🍳 Cuisiner pas à pas</h2><strong>${esc(data.name)}</strong><div class="mz-cook-buttons"><button class="btn" data-act="rCookRecipe">📖 Fiche recette</button><button class="btn" data-act="rCookExit">← Retour au repas</button></div></header>
      <main class="mz-cook-main"><div class="mz-cook-choose"><h3>Comment le cuire ?</h3>
        <div class="mz-cook-modes">${ms.map(m=>`<button type="button" class="mz-cook-mode${m.k===rCookSession.mode?' on':''}" data-act="rCookMode" data-v="${esc(m.k)}"><span class="mzc-ic">${RCOOK_ICON[m.k]||"🍽️"}</span><span class="mzc-lb">${esc(m.label)}</span><span class="mzc-tm">${m.time?"⏱ "+m.time+" min":""}</span></button>`).join("")}</div>
        <p class="muted small">Les étapes, les températures et les temps s'adaptent au mode choisi.</p></div></main></div>`;
  } else {
    const mObj=(rCookSession.modes||[]).find(m=>m.k===rCookSession.mode)||null, hint=mObj&&mObj.k==="airfryer"?(rCookAirfryerHint(steps)||(()=>{const f=rFryerSettings();return f?`${f.temp} °C ${f.min} min`:"";})()):"";
    el.innerHTML=`<div class="mz-cook-shell">
      <header class="mz-cook-header"><h2>👨‍🍳 Cuisiner pas à pas</h2><strong>${esc(data.name)}${mObj?` · <span class="mz-cook-modetag">${RCOOK_ICON[mObj.k]||""} ${esc(mObj.label)}</span>`:""}</strong>${rCookSession.modes?`<button class="btn mz-cook-change" data-act="rCookChoose">Changer de mode</button>`:""}<div class="mz-cook-buttons"><button class="btn" data-act="rCookRecipe">📖 Fiche recette</button><button class="btn" data-act="rCookExit">← Retour au repas</button></div></header>
      ${hint?`<p class="mz-cook-hint">🌀 Réglage air fryer : <b>${esc(hint)}</b> <button class="btn mz-cook-fry" data-act="rFryer">📡 Envoyer à la friteuse</button></p>`:""}
      <div class="mz-cook-layout"><nav class="mz-cook-list" aria-label="Étapes de préparation"><h3>Étapes (${i+1}/${n||1})</h3>${steps.map((st,j)=>`<div class="mz-cook-step ${j===i?'active':''}"><b>${j+1}</b><span>${esc(st).slice(0,85)}</span></div>`).join('')}</nav>
      <main class="mz-cook-main"><div class="mz-cook-progress"><strong>Étape ${i+1} sur ${n||1}</strong><progress value="${i+1}" max="${n||1}"></progress></div><div class="mz-cook-content">${data.photo?`<img src="${esc(data.photo)}" alt="Photo de la recette">`:''}<p>${esc(steps[i]||"")}</p></div><footer><button class="btn" data-act="rCookPrev" ${i===0?'disabled':''}>← Précédent</button><button class="btn primary" data-act="rCookNext" ${!n||i===n-1?'disabled':''}>Suivant →</button></footer></main></div>
    </div>`;
  }
  el.hidden = false;
  el.style.display = "block";
}
function rCookMove(d){if(!rCookSession||rCookRecipeVisible)return;rCookSession.i=Math.max(0,Math.min((rCookSession.data.steps||[]).length-1,rCookSession.i+d));rCookDraw();}
function rCookShowRecipe(){if(!rCookSession)return;rCookRecipeVisible=true;rCookDraw();}
function rCookRestore(){if(!rCookSession)return;rCookRecipeVisible=false;if(typeof closeSheet==="function")closeSheet();rCookDraw();}
function rCookExit(silent){if(!rCookSession)return;const k=rCookSession.k,id=rCookSession.id;const el=document.querySelector('#mzCookOverlay');if(el){el.hidden=true;el.style.display='none';}rCookRecipeVisible=false;rCookSession=null;if(silent)return;if(k)mealSlotSheet(k);else if(id)homeRecipeSheet(homeRecipeFromCarnet(id)||homeRecipeFromBook(id));}

try { const _st = document.getElementById("mzCloudStatus"); if (_st) _st.remove(); } catch (e) {}
window.addEventListener("message", e => {
  if (e.data && e.data.type === "cm-recipe-imported") {
    const d = e.data;
    try {
      const rec = d.id && cj(`(()=>{const r=recipes[${JSON.stringify(d.id)}];if(!r)return null;return{legacy_id:${JSON.stringify(d.id)},name:r.name||"",cat:r.cat||"Plat",time:r.time||0,serves:r.serves||4,ing:r.ing||[],steps:String(r.steps||""),image:r.image||null};})()`);
      if (rec) {
        S.recipes = S.recipes || [];
        const i = S.recipes.findIndex(r => r && r.legacy_id === rec.legacy_id);
        if (i >= 0) S.recipes[i] = Object.assign({}, S.recipes[i], rec);
        else S.recipes.push(rec);
      }
    } catch (_) {}
    mzHydrateRecipesFromBook();
    if (d.slot && view === "repas") rRecipeSheet(d.slot);
    else if (view === "repas" || view === "home") softRender();
    return;
  }
  if (e.data && e.data.type === "cm-cloud-status") {
    window.mzCloudDirty = !!e.data.dirty;
    const s = document.getElementById("mzCloudStatus");
    if (s) s.remove();
    return;
  }
  if (!e.data || e.data.type !== "cm-copy-warn") return;
  let b = document.getElementById("mzCopyWarn");
  if (!b) {
    b = document.createElement("div");
    b.id = "mzCopyWarn";
    b.hidden = true;
    b.style.cssText = "position:sticky;top:0;z-index:40;background:#7a4a12;color:#fff;text-align:center;padding:8px 12px;font-size:14px";
    b.textContent = "Le Carnet de menus est aussi ouvert dans un autre onglet. Fermez-le pour ne pas écraser les repas.";
    document.body.insertBefore(b, document.body.firstChild);
  }
  b.hidden = !e.data.on;
});

/* ---------- Ajouter une recette à un repas ----------
   C'est la fenêtre « + Menu » du Carnet : ses règles et son dessin viennent du Carnet caché,
   Maisonnée l'affiche, enregistre, puis propose d'envoyer les ingrédients en courses. */
let mzAdd = null;
function mzAddAvailable() { return isLinked() && (mzIsCloud() || repasDemoMode()); }
function mzAddOpen(recipeUuid) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) { mzCloudFirst.refuse(); return; }
  const r = recipeOf(recipeUuid); if (!r) return;
  const id = r.legacy_id || "c-" + r.id;
  const ctx = mzAdd = { id, uuid: r.id, name: r.name };
  openSheet("Ajouter à un repas", `<p class="muted" style="margin-top:10px">Ouverture de votre semaine…</p>`, { mzAdd: id, snapTop: true });
  const still = () => mzAdd === ctx && sheetCtx && sheetCtx.mzAdd === id && $("#sheet").open;
  const fail = msg => { if (still()) openSheet("Ajouter à un repas", `<p class="muted" style="margin-top:10px">${esc(msg)}</p><div class="btns"><button class="btn primary" type="button" data-act="mzAddOpen" data-v="${esc(r.id)}">Réessayer</button></div>`, { mzAdd: id }); };
  const t0 = Date.now();
  const wait = () => {
    if (!still()) return;
    if (CK.err) return fail(CK.err);
    if (CK.ready && (CK.shopSynced || repasDemoMode())) {
      try {
        try { mzHydrateRecipesFromBook(); } catch (_) {}
        if (!cev(`!!recipes[${JSON.stringify(id)}]`)) {
          if (Date.now() - t0 < 8000) return void setTimeout(wait, 300);
          return fail("Cette recette n'est pas encore arrivée dans le Carnet. Réessayez dans un instant.");
        }
        cev(`curWeek=ymd(mondayOf(new Date()));openAdd(${JSON.stringify(id)});$("#addSheet").hidden=true`);
        openSheet("Ajouter à un repas", `<div class="mz-add"><p class="mz-add-name">${esc(r.name)}</p><div class="pref-row" id="mzAddPeople"></div><span class="label">Quand ? Touchez un ou plusieurs repas</span><div class="chips" id="mzAddWeeks"></div><div class="agrid" id="mzAddGrid"></div></div><div class="sheet-sticky btns"><p class="mz-add-note" id="mzAddNote" role="alert" hidden></p><button class="btn primary block" type="button" id="mzAddOk" data-addact="addOk">Ajouter</button></div>`, { mzAdd: id, snapTop: true });
        mzAddPaint();
      } catch (e) { console.warn("mzAddOpen", e); fail("Le Carnet n'a pas répondu."); }
      return;
    }
    if (Date.now() - t0 > 25000) return fail(CK.shopSyncErr || "Le Carnet n'est pas prêt. Vérifiez le réseau.");
    setTimeout(wait, 300);
  };
  carnetBoot();
  wait();
}
function mzAddNote(text) {
  const n = $("#mzAddNote"); if (!n) return;
  n.textContent = text || ""; n.hidden = !text;
}
function mzAddPaint() {
  mzAddNote("");
  const v = cj(`({people:$("#addPeople").innerHTML,weeks:$("#addWeeks").innerHTML,grid:$("#addGrid").innerHTML,ok:$("#addOk").textContent,off:$("#addOk").disabled})`);
  const own = h => h.split(" data-" + "act=").join(" data-addact="); // les boutons du Carnet ne doivent pas répondre aux actions de Maisonnée
  $("#mzAddPeople").innerHTML = own(v.people);
  $("#mzAddWeeks").innerHTML = own(v.weeks);
  $("#mzAddGrid").innerHTML = own(v.grid);
  $("#mzAddOk").textContent = v.ok;
  $("#mzAddOk").disabled = v.off;
}
async function mzAddConfirm() {
  const ctx = mzAdd; if (!ctx || ctx.busy) return;
  ctx.busy = true;
  $("#mzAddOk").disabled = true;
  $("#mzAddOk").textContent = "Enregistrement…";
  try {
    /* les repas où la recette arrive : ce sont eux qu'on pourra envoyer en courses */
    const added = cj(`[...addSel].filter(([k,role])=>addInit.get(k)!==role).map(([k,role])=>{const[w,s]=k.split("#");return{w,k:s,role}})`);
    cev(`applyAdd()`);
    const ok = await carnetPersistSlot("", null, { quiet: true });
    if (mzAdd !== ctx) return;
    if (!ok) {
      openSheet("Ajouter à un repas", `<p style="margin-top:10px">${esc(mzFlushErrorToast(window.mzFlushLastErr))}</p>`, { mzAdd: ctx.id });
      return;
    }
    ctx.added = added;
    /* l'accueil lit les lignes « repas » : on les aligne sans attendre le serveur */
    for (const x of added.filter(x => x.role === "main")) {
      const [dn, m] = x.k.split("|"), day = addDays(x.w, RDAYS.indexOf(dn));
      const i = Array.isArray(S.meals) ? S.meals.findIndex(v => v && v.day === day && v.slot === m) : -1;
      if (i >= 0) S.meals[i] = Object.assign({}, S.meals[i], { recipe_id: ctx.uuid, label: "", meal_state: null });
    }
    const when = x => { const [dn, m] = x.k.split("|"); return `${dn} ${fmtShort(addDays(x.w, RDAYS.indexOf(dn)))}, ${m}`; };
    const sendable = added.filter(x => x.role === "main" || cj(`!!(((menu.weeks||{})[${JSON.stringify(x.w)}]||{})[${JSON.stringify(x.k)}]||{}).id`));
    ctx.sendable = sendable;
    openSheet(added.length ? "Ajouté au menu" : "Menu mis à jour", `
      ${added.length ? `<p class="mz-add-name">${esc(ctx.name)}</p><ul class="mz-add-done">${added.map(x => `<li>${esc(when(x))}</li>`).join("")}</ul>` : ""}
      <div class="sheet-sticky btns">${sendable.length ? `<button class="btn primary block" type="button" data-addact="send">🛒 Envoyer les ingrédients en courses</button>` : ""}<button class="btn block" type="button" data-addact="week">Voir ma semaine</button><button class="btn ghost block" type="button" data-act="closeSheet">Fermer</button></div>`, { mzAdd: ctx.id });
    softRender();
  } catch (e) {
    console.warn("mzAddConfirm", e);
    toast("Le repas n'a pas été enregistré. Réessayez.");
  } finally { ctx.busy = false; }
}
async function mzAddSend(btn) {
  const ctx = mzAdd; if (!ctx || ctx.busy || !ctx.sendable) return;
  ctx.busy = true; btn.disabled = true; btn.textContent = "Envoi en courses…";
  const shown = rWeek;
  let msg = "";
  try {
    for (const x of ctx.sendable) { rWeek = x.w; msg = await writeMealStatus(x.k, "En courses") || msg; }
    carnetSave();
    btn.textContent = "✓ Dans les courses";
    if (msg) toast(msg, null, null, btn, "courses");
  } catch (e) {
    console.warn("mzAddSend", e);
    btn.disabled = false; btn.textContent = "🛒 Envoyer les ingrédients en courses";
    toast("L'envoi en courses a échoué. Réessayez.");
  } finally { rWeek = shown; ctx.busy = false; softRender(); }
}
document.addEventListener("click", e => {
  const open = e.target.closest('[data-act="mzAddOpen"]');
  if (open) { mzAddOpen(open.dataset.v); return; }
  const b = e.target.closest("[data-addact]"); if (!b || b.disabled || !mzAdd) return;
  const a = b.dataset.addact, d = b.dataset;
  if (a === "addOk") return void mzAddConfirm();
  if (a === "send") return void mzAddSend(b);
  if (a === "week") {
    rWeek = (mzAdd.added && mzAdd.added[0] && mzAdd.added[0].w) || rWeek;
    closeSheet(); view = "repas"; LS.set("mz_view", "repas"); render(); return;
  }
  try {
    if (a === "addWeekSel") cev(`addWeek=${JSON.stringify(d.w)};addAsk=null;renderAdd()`);
    else if (a === "addCell" && cev(`addLocked(${JSON.stringify(d.key)})`)) return void mzAddNote(cev("ADD_LOCKED_MSG"));
    else if (a === "addCell") cev(`addCellTap(${JSON.stringify(d.key)})`);
    else if (a === "addNum") cev(`addN=Math.max(1,Math.min(50,addN+${Number(d.d) || 0}));renderAdd()`);
    else if (a === "addAs") cev(`if(addAsk){addSel.set(addAsk,${JSON.stringify(d.role)});addAsk=null;renderAdd()}`);
    else if (a === "addAskNo") cev(`addAsk=null;renderAdd()`);
    else return;
    mzAddPaint();
  } catch (err) { console.warn("mzAdd", err); toast("Le Carnet n'a pas répondu."); }
});

/* ---------- Mesures de temps (appui long sur « Notre maison » / le titre, ou ?diag=1) ---------- */
(function mzDiagInit() {
  const T = (window.mzDiagT = window.mzDiagT || {});
  const t0 = performance.now();
  const iv = setInterval(() => {
    const now = Math.round(performance.now());
    if (!T.carnetPretMs && typeof CK !== "undefined" && CK.ready) T.carnetPretMs = now;
    if (!T.coursesSynchroMs && typeof CK !== "undefined" && CK.shopSynced) T.coursesSynchroMs = now;
    if (T.carnetPretMs && T.coursesSynchroMs && T.domotiqueMs !== undefined) clearInterval(iv);
    if (now > 120000) clearInterval(iv);
  }, 200);
  function texte() {
    const nav = performance.getEntriesByType("navigation")[0] || {};
    const c = navigator.connection || {};
    const o = {
      version: window.MZ_BUILD, ouvertureMs: Math.round(nav.domContentLoadedEventEnd || 0), chargeMs: Math.round(nav.loadEventEnd || 0),
      reseau: (c.effectiveType || "?") + " " + (c.downlink || "?") + " Mb/s " + (c.rtt || "?") + " ms",
      carnetPretApresMs: T.carnetPretMs || "pas encore", coursesSynchroApresMs: T.coursesSynchroMs || "pas encore",
      domotiqueMs: T.domotiqueMs === undefined ? "pas encore" : T.domotiqueMs,
      etapesCarnetMs: (typeof CK !== "undefined" && CK.bootMs) ? CK.bootMs : null,
      dansLeCarnet: (() => { try { return JSON.parse(cev("JSON.stringify({user:!!(cloud&&cloud.user),cloudOn:typeof cloudOn==='function'&&cloudOn(),profil:cloud&&cloud.profile&&cloud.profile.status,syncErr:cloud&&cloud.syncErr,initErr:cloud&&cloud.initErr,busy:cloud&&cloud.busy,sale:LS.get('cm_cloud_dirty',false),dernierSyncIlYaS:Math.round((Date.now()-Number(LS.get('cm_cloud_at',0)))/1000),boutiqueEnAttente:typeof cmHasShopPending==='function'&&cmHasShopPending(),menuEnAttente:typeof cmHasMenuPending==='function'&&cmHasMenuPending()})")); } catch (e) { return "illisible : " + e.message; } })(),
      etatCarnet: (typeof CK !== "undefined") ? { ready: CK.ready, synced: CK.shopSynced, err: CK.err || "", phase: CK.shopCloudPhase || "" } : null,
    };
    return JSON.stringify(o, null, 1);
  }
  function montrer() {
    let d = document.getElementById("mzDiag"); if (d) d.remove();
    d = document.createElement("div"); d.id = "mzDiag";
    d.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:2147483000;background:#041126;color:#cfe8ff;border:1px solid #4ba8e9;border-radius:12px;padding:10px;font:12px/1.35 ui-monospace,monospace;max-height:80vh;overflow:auto;white-space:pre-wrap";
    const pre = document.createElement("div"); pre.textContent = texte();
    const b1 = document.createElement("button"), b2 = document.createElement("button");
    b1.textContent = "Copier"; b2.textContent = "Fermer";
    for (const b of [b1, b2]) b.style.cssText = "margin:8px 8px 0 0;padding:8px 14px;border-radius:8px;border:1px solid #4ba8e9;background:#0b2a55;color:#fff";
    b1.onclick = () => { try { navigator.clipboard.writeText(pre.textContent); b1.textContent = "Copié"; } catch (_) {} };
    b2.onclick = () => d.remove();
    d.append(pre, b1, b2); document.body.appendChild(d);
  }
  window.mzDiagShow = montrer;
  let timer = null;
  document.addEventListener("touchstart", e => {
    const t = e.target.closest && e.target.closest(".hh-name, .mn-house h2, header.top h1, header.top .title");
    if (!t) return;
    clearTimeout(timer); timer = setTimeout(montrer, 900);
  }, { passive: true });
  ["touchend", "touchmove", "touchcancel"].forEach(ev => document.addEventListener(ev, () => clearTimeout(timer), { passive: true }));
  try { if (new URLSearchParams(location.search).get("diag") === "1") setTimeout(montrer, 4000); } catch (_) {}
})();
