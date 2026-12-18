"use strict";
/* Maisonnée : tâches, agenda, repas et courses d'un foyer, partagés entre ses membres.
   Deux modes : « démo » (tout reste sur ce téléphone) et « foyer » (Supabase, mêmes comptes que le Carnet de menus). */

const SB_URL = "https://cluqleqbbidozpioekog.supabase.co";
const SB_KEY = "sb_publishable_aqFMnHwdC6XpnuR3kQJqZQ_AJfMwJyS";
const CARNET_URL = "../";

/* Boot plus réactif (iframe plus tôt + aperçu courses) — ne change pas la sync courses/repas.
   Retour arrière : localStorage mz_fast_boot = "0" puis recharger, ou ?fastBoot=0, ou MZ_FAST_BOOT=false. */
function mzFastBootOn() {
  try {
    const q = new URLSearchParams(location.search).get("fastBoot");
    if (q === "0" || q === "off" || q === "false") return false;
    if (q === "1" || q === "on" || q === "true") return true;
  } catch (_) {}
  try {
    const ls = localStorage.getItem("mz_fast_boot");
    if (ls === "0" || ls === "off" || ls === "false") return false;
    if (ls === "1" || ls === "on" || ls === "true") return true;
  } catch (_) {}
  return window.MZ_FAST_BOOT !== false;
}
window.mzFastBootOn = mzFastBootOn;

/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));

const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
function addDays(s, n) { return MaisonCal.addDays(s, n); }
const today = () => ymd(new Date());
function isoDay(s) { return MaisonCal.isoDay(s); } // 1 = lundi … 7 = dimanche
const mondayOf = s => addDays(s, 1 - isoDay(s));
function diffDays(a, b) { return MaisonCal.diffDays(a, b); }
const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const DAYS_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtLong = s => cap(parse(s).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }));
const fmtShort = s => parse(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
function dayLabel(s) {
  const n = diffDays(today(), s);
  if (n === 0) return "Aujourd'hui";
  if (n === 1) return "Demain";
  if (n === -1) return "Hier";
  return cap(parse(s).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" }));
}
const hm = t => t ? String(t).slice(0, 5).replace(":", " h ").replace(/ h 00$/, " h") : "";

const COLORS = ["#E0533D", "#2F8FA6", "#E8A33B", "#7A4E9C", "#3FA27A", "#D46A92", "#5B6B7F", "#A0662F"];
const ROOMS = ["Cuisine", "Ménage", "Linge", "Salle de bain", "Courses", "Extérieur", "Animaux", "Papiers", "Divers"];
const AISLES = [...(window.MAISON_SHOP_AISLES || ["Fruits & légumes", "Boulangerie", "Boucherie & poisson", "Crémerie", "Épicerie", "Surgelés", "Boissons", "Hygiène & maison", "Divers"])];
const EFFORT = [[1, "Rapide"], [2, "Moyen"], [3, "Long"]];
const FREQS = [["once", "Une fois"], ["daily", "Chaque jour"], ["weekly", "Chaque semaine"], ["every", "Tous les … jours"], ["monthly", "Chaque mois"]];
const REPEATS = [["none", "Non"], ["weekly", "Chaque semaine"], ["monthly", "Chaque mois"], ["yearly", "Chaque année"], ["custom", "Personnaliser"]];
const TASK_IDEAS = [
  { title: "Sortir les poubelles", room: "Cuisine", freq: "weekly", weekdays: [1, 4], effort: 1 },
  { title: "Passer l'aspirateur", room: "Ménage", freq: "weekly", weekdays: [6], effort: 2 },
  { title: "Faire une lessive", room: "Linge", freq: "every", every_n: 3, effort: 1 },
  { title: "Changer les draps", room: "Linge", freq: "every", every_n: 14, effort: 2 },
  { title: "Nettoyer la salle de bain", room: "Salle de bain", freq: "weekly", weekdays: [6], effort: 3 },
  { title: "Vider le lave-vaisselle", room: "Cuisine", freq: "daily", effort: 1, rotate: true },
  { title: "Arroser les plantes", room: "Extérieur", freq: "every", every_n: 3, effort: 1 },
  { title: "Faire les courses", room: "Courses", freq: "weekly", weekdays: [5], effort: 2 }
];


/* Notifications Maisonnée : abonnement Web Push par utilisateur (iOS PWA inclus).
   La clé VAPID publique est renseignée dans maison/push-config.js après configuration. */
const pushSupported = () => ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
function vapidBytes(base64) {
  const padding = "=".repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
function pushStatusText() {
  if (mode !== "cloud" || !user) return "Connectez-vous à votre foyer pour recevoir des rappels.";
  if (!pushSupported()) return "Les notifications push ne sont pas disponibles dans ce navigateur. Sur iPhone, ouvrez Maisonnée depuis l'écran d'accueil.";
  if (!window.MAISON_PUSH_VAPID_PUBLIC) return "Configuration serveur requise : renseignez la clé VAPID publique dans push-config.js.";
  return Notification.permission === "granted" ? "Notifications autorisées sur cet appareil." :
    Notification.permission === "denied" ? "Notifications refusées : autorisez Maisonnée dans les réglages de l'iPhone." :
    "Activez les notifications pour recevoir les rappels lorsque Maisonnée est fermée.";
}
async function showPushSettings() {
  const status = pushStatusText();
  let current = null;
  if (pushSupported()) {
    // never wait forever: if the app's background worker is not ready yet, open the settings anyway
    try { const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, ko) => setTimeout(ko, 1500))]); current = await reg.pushManager.getSubscription(); } catch (_) {}
  }
  // what this person wants to receive (shared by all their devices, read by the server)
  let pr = mzNoticeDefaults(), prOk = false;
  if (mode === "cloud" && user && sb) { try { const { data, error } = await sb.from("maison_push_prefs").select("prefs").eq("user_id", user.id).maybeSingle(); if (!error) { prOk = true; pr = { ...mzNoticeDefaults(), ...((data && data.prefs) || {}) }; mzNoticeSaveLocal(pr); } } catch (_) {} }
  const sw = (k, t, d, on) => `<label class="switch" style="margin:0"><span><strong>${t}</strong><br><span class="muted small">${d}</span></span><input type="checkbox" data-pref="${k}" ${pr[k] !== false && pr[k] !== "false" ? "checked" : ""} ${on ? "" : "disabled"}></label>`;
  openSheet("Notifications", `<div style="display:grid;gap:14px">
    <p>${esc(status)}</p>
    <p class="muted small">Chaque téléphone doit activer les notifications séparément. Ces choix valent pour tous vos appareils.</p>
    <div class="card" style="display:grid;gap:14px">
      <p style="margin:0"><strong>Ce qui m'arrive</strong></p>
      ${sw("shopping", "Ajouts aux courses", "un article ajouté par un autre membre. Écran allumé : tout de suite. iPhone verrouillé : dans la minute, si les notifications sont activées sur cet appareil.", prOk)}
      ${sw("agenda", "Agenda du foyer", "un événement ajouté, modifié ou retiré par un autre membre. Écran allumé : tout de suite. iPhone verrouillé : les nouveaux événements, dans la minute.", prOk)}
      ${sw("reminders", "Rappels de rendez-vous", "rendez-vous Maisonnée, même répétés (ceux de Google sont rappelés par Google Agenda)", prOk)}
      ${sw("digest", "Résumé du matin", "tâches du jour, agenda, repas du soir, anniversaires, documents qui expirent", prOk)}
      <label class="field inline" style="margin:0;gap:10px;justify-content:space-between"><span class="small">Heure du résumé</span><select class="input" data-pref="digest_at" style="max-width:140px" ${prOk ? "" : "disabled"}>${["06:30", "07:00", "07:30", "08:00", "08:30", "09:00"].map(h => `<option value="${h}" ${pr.digest_at === h ? "selected" : ""}>${h.replace(":", " h ").replace(/ h 00$/, " h")}</option>`).join("")}</select></label>
      ${sw("birthdays", "Anniversaires", "la veille à 19 h, et le jour même dans le résumé", prOk)}
      ${sw("animaux", "Mes animaux", "consultation de médaille, signalement « retrouvé », position GPS ou message. Une simple consultation n’est jamais présentée comme des retrouvailles.", prOk)}
      <p style="margin:6px 0 0"><strong>Après mes actions</strong></p>
      <p class="muted small" style="margin:0">La fenêtre qui confirme ce que vous venez de faire. L'enregistrement a lieu dans tous les cas. Un échec s'affiche toujours.</p>
      ${sw("confirm_agenda", "Agenda", "événement ajouté, modifié ou retiré, y compris dans Google Agenda", true)}
      ${sw("confirm_courses", "Courses et repas", "liste de courses, ingrédients achetés, repas retiré des courses", true)}
      ${sw("confirm_tasks", "Tâches", "tâche ajoutée, faite ou supprimée", true)}
      ${sw("confirm_domotique", "Domotique", "commande envoyée à un appareil Shelly", true)}
      ${prOk ? "" : `<p class="muted small" style="margin:0">Les alertes qui arrivent se règlent une fois le compte relié. Les confirmations de vos actions se règlent déjà sur cet appareil.</p>`}
    </div>
    <button class="btn primary block" type="button" data-act="pushEnable" ${mode !== "cloud" || !pushSupported() || !window.MAISON_PUSH_VAPID_PUBLIC ? "disabled" : ""}>${current ? "Réactiver cet appareil" : "Activer sur cet iPhone"}</button>
    ${current ? '<button class="btn block" type="button" data-act="pushDisable">Désactiver sur cet appareil</button>' : ""}
    <p class="muted small">L'autorisation doit être demandée après un appui sur le bouton. Les notifications sont envoyées par le serveur, pas par l'application fermée.</p>
  </div>`);
}
async function enablePush() {
  try {
    if (mode !== "cloud" || !user || !sb) throw Error("Connectez-vous au foyer.");
    if (!pushSupported() || !window.MAISON_PUSH_VAPID_PUBLIC) throw Error(pushStatusText());
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw Error("Autorisation refusée sur cet appareil.");
    const reg = await navigator.serviceWorker.ready;
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: vapidBytes(window.MAISON_PUSH_VAPID_PUBLIC)
    });
    const { error } = await sb.from("maison_push_subscriptions").upsert({
      user_id: user.id, endpoint: subscription.endpoint, subscription: subscription.toJSON(),
      updated_at: new Date().toISOString()
    }, {onConflict:"endpoint"});
    if (error) throw error;
    closeSheet(); toast("Notifications activées sur cet appareil.");
  } catch (err) { console.error("Activation push", err); alert("Notifications : " + (err.message || err)); }
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      if (sb && user) {
        const { error } = await sb.from("maison_push_subscriptions").delete().eq("endpoint", sub.endpoint).eq("user_id", user.id);
        if (error) throw error;
      }
      await sub.unsubscribe();
    }
    closeSheet(); toast("Notifications désactivées sur cet appareil.");
  } catch (err) { alert("Désactivation impossible : " + (err.message || err)); }
}

/* ---------- state ---------- */
let mode = LS.get("mz_mode", null);          // "demo" | "cloud" | null
/** Mode lu par repas.js / courses.js (scripts séparés : le `let mode` ci-dessus n’est pas global). */
function mzMode() { return mode; }
/** Foyer cloud réellement actif (session + foyer), pas seulement mz_mode en cache. */
function mzCloudActive() {
  return mode === "cloud" && !!user && !!(typeof S !== "undefined" && S.hh);
}
window.mzMode = mzMode;
window.mzCloudActive = mzCloudActive;
let sb = null, user = null, rt = null, rtMsg = null;
let sbLoading = null, mzAuthNeedsLogin = false, mzAuthResumeRunning = null, mzAuthHooked = false, mzEnterCloudRunning = null;
let screen = "loading";                       // loading | welcome | auth | setup | app
let authMode = "login", authErr = "", setupErr = "", joinPreview = null;
let view = LS.get("mz_view", "home");
if (view === "today") view = "home";
if (typeof mzModuleEnabled === "function" && !mzModuleEnabled(view)) { view = "home"; LS.set("mz_view", "home"); }
let who = null;                               // member filter on Today and Tâches
let weekA = mondayOf(today()), weekR = mondayOf(today());
let repasTab = "menu";
let S = blank();
/* Corrections du foyer (même cache que le Carnet). mzRx(r) = la recette à AFFICHER ; S.recipes garde les originaux (ils sont recopiés vers le Carnet). */
const mzCorr = window.CarnetCorrections ? window.CarnetCorrections.createStore({
  get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } },
  set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
}) : null;
function mzRx(r) {
  if (!r || !mzCorr) return r;
  mzCorr.reread(); // le Carnet en arrière-plan a pu rafraîchir le cache
  return mzCorr.effective(r, mzCorr.entry(r.legacy_id) ? r.legacy_id : r.id);
}
async function mzCorrectionsRefresh() {
  if (!mzCorr || mode !== "cloud" || !sb || !user) return false;
  mzCorr.reread();
  return (await mzCorr.refresh(sb, user.id)).changed;
}
function blank() { return { hh: null, me: null, members: [], tasks: [], log: [], events: [], meals: [], shop: [], msgs: [], locs: [], v2: true, bdays: [], exp: [], docs: [], sched: [], v3: true, photos: [], v4: true, recipes: null, carnetPlan: null, shelly: [], vShelly: false }; }
const TABLES = { members: "household_members", tasks: "tasks", log: "task_log", events: "events", meals: "meals", shop: "shopping_items", msgs: "messages", locs: "member_locations" };
const V2 = ["msgs", "locs"]; // tables added by supabase/migrations/0002_messages_positions.sql

const member = id => S.members.find(m => m.id === id) || null;
const members = () => [...S.members].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
const meM = () => member(S.me);
const initial = n => (String(n || "?").trim()[0] || "?");
const av = (m, cls = "") => m ? `<span class="av ${cls}" style="--c:${esc(m.color)}" aria-hidden="true">${esc(initial(m.name))}</span>` : `<span class="av any ${cls}" aria-hidden="true">?</span>`;

/* ---------- persistence ---------- */
const MZ_SHOP_RESET_ID = "20261130-blank";
let mzShopResetError = "";
function mzCoursesResetDone() {
  try { return localStorage.getItem("mz_shop_reset_id") === MZ_SHOP_RESET_ID && localStorage.getItem("mz_shop_reset_ok") === "1"; } catch (e) { return false; }
}
function mzNeutralizeShopCopies() {
  ["cm_menu", "cm_menu_backup"].forEach(k => {
    const raw = localStorage.getItem(k);
    if (!raw) return;
    const v = JSON.parse(raw);
    const menu = v && v.menu && typeof v.menu === "object" ? v.menu : (v && typeof v === "object" && v.weeks ? v : null);
    if (!menu) return;
    menu.extras = [];
    menu.trips = [];
    menu.shopHold = true;
    localStorage.setItem(k, JSON.stringify(v));
  });
}
function mzShopGenerationHeld() {
  try {
    if (typeof CK !== "undefined" && CK && CK.ready && typeof cj === "function") {
      const cloudHold = cj("!!(menu&&menu.shopHold)");
      if (!cloudHold) {
        try { localStorage.removeItem("mz_shop_hold"); } catch (e2) {}
        return false;
      }
    }
  } catch (e) {}
  try { return localStorage.getItem("mz_shop_hold") === "1"; } catch (e) { return false; }
}
function mzApplyCoursesReset() {
  if (mode === "demo" || (typeof repasDemoMode === "function" && repasDemoMode())) {
    mzShopResetError = "";
    return false;
  }
  if (mzCoursesResetDone()) { mzShopResetError = ""; return false; }
  if (typeof cmForgetShopLocal !== "function") {
    mzShopResetError = "Le nettoyage des courses de cet appareil n'a pas pu démarrer.";
    return false;
  }
  try {
    cmForgetShopLocal();
    mzShopCached = [];
    mzShopHydrated = false;
    mzShopSnapAt = 0;
    if (typeof S !== "undefined" && S) {
      S.shop = [];
      S._shopServer = [];
      if (S.carnetPlan) S.carnetPlan.trips = [];
    }
    localStorage.setItem("mz_shop_hold", "1");
    mzNeutralizeShopCopies();
    const cache = LS.get("mz_cache", null);
    if (cache && typeof cache === "object") { cache.shop = []; LS.set("mz_cache", cache); }
    const rawCore = localStorage.getItem("mz_core");
    if (rawCore) {
      const core = JSON.parse(rawCore);
      if (core && typeof core === "object") { core.shop = []; localStorage.setItem("mz_core", JSON.stringify(core)); }
    }
    localStorage.setItem("mz_shop_reset_id", MZ_SHOP_RESET_ID);
    localStorage.setItem("mz_shop_reset_ok", "1");
    mzShopResetError = "";
    if (typeof mzTransmitShopPendingAfterReset === "function") {
      void mzTransmitShopPendingAfterReset();
    }
    return true;
  } catch (e) {
    mzShopResetError = "Le nettoyage des courses de cet appareil a échoué. Les repas restent en place. Réessaie.";
    return false;
  }
}
async function mzTransmitShopPendingAfterReset() {
  if (mode === "demo" || (typeof repasDemoMode === "function" && repasDemoMode())) return { skipped: true };
  if (!navigator.onLine) return { skipped: true, offline: true };
  if (typeof cmShopTransmitReady !== "function" || !cmShopTransmitReady()) return { skipped: true };
  if (typeof cmHasShopPending !== "function" || !cmHasShopPending()) return { empty: true };
  if (typeof cmCommitShop !== "function") return { ok: false, message: "Registre indisponible" };
  if (!sb && typeof loadSb === "function") {
    try { await loadSb(); } catch (_) {}
  }
  const hid = typeof S !== "undefined" && S.hh && S.hh.id;
  if (!sb || !hid) return { skipped: true, message: "Foyer non chargé" };
  if (typeof mzResumeShopGeneration === "function") {
    try { mzResumeShopGeneration(); } catch (_) {}
  }
  const res = await cmCommitShop(sb, hid);
  if (res && res.ok && res.rows && typeof cmReconcilePendingShopWithServer === "function") {
    cmReconcilePendingShopWithServer(res.rows);
  }
  if (res && res.ok && typeof mzApplyShopCommit === "function") mzApplyShopCommit(res);
  if (res && res.ok && typeof cmHasShopPending === "function" && !cmHasShopPending()) {
    mzShopResetError = "";
    return res;
  }
  if (res && res.ok === false && typeof cmHasShopPending === "function" && cmHasShopPending()) {
    mzShopResetError = (res && res.message) || "Des articles en attente n'ont pas pu être envoyés. Réessayez.";
    return res;
  }
  if (typeof cmHasShopPending === "function" && cmHasShopPending()) {
    return res && res.ok === false ? res : { ok: false, message: mzShopResetError || "Articles en attente non envoyés.", retry: true };
  }
  if (screen === "app" && view === "courses" && typeof render === "function") render();
  return res;
}
function mzResumeShopGeneration() {
  try { localStorage.removeItem("mz_shop_hold"); } catch (e) {}
  try {
    if (typeof cev === "function") cev("menu.shopHold=false;if(typeof saveMenu==='function')saveMenu();");
  } catch (e) {}
}
let mzShopHydrated = false;
let mzTasksHydrated = false;
let mzShopCached = [];
let mzShopApplySeq = 0;
let mzLoadCloudSeq = 0;
/** Vues à reconstruire quand une table Realtime change (les autres : données S + badges seulement). */
const MZ_RT_VIEWS = {
  shop: ["courses", "home"],
  meals: ["repas", "home"],
  tasks: ["tasks", "home"],
  log: ["tasks", "home"],
  events: ["agenda", "home"],
  members: ["foyer", "home", "explore"],
  locs: ["carte", "home"],
  msgs: ["messages", "home"],
  hh: ["home", "foyer", "domotique", "courses", "repas", "tasks", "agenda", "explore", "carte", "messages"],
  load: ["home", "courses", "repas", "tasks", "agenda", "foyer", "domotique", "carte", "messages", "explore", "galerie", "docs", "budget", "edt", "anniv"]
};
let mzCarnetRemoteCoalesce = false;
let mzCarnetRemotePendingRender = false;
function mzRtBump(tableKey) {
  if (screen !== "app") return;
  if (tableKey === "shop" && view === "courses" && typeof window.cxApplyRemoteShopPaint === "function") {
    try {
      if (window.cxApplyRemoteShopPaint()) {
        if (typeof updateBadge === "function") try { updateBadge(); } catch (_) {}
        try { renderBellOnly(); } catch (_) {}
        if (typeof window.mzShopPerf === "object") {
          window.mzShopPerf.rtShopPaint = (window.mzShopPerf.rtShopPaint || 0) + 1;
          window.mzShopPerf.lastRtShopAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        }
        return;
      }
    } catch (_) {}
  }
  if (tableKey === "shop" && mzShopBurstPainting()) {
    if (typeof updateBadge === "function") try { updateBadge(); } catch (_) {}
    try { renderBellOnly(); } catch (_) {}
    return;
  }
  const views = MZ_RT_VIEWS[tableKey];
  if (views && !views.includes(view)) {
    if (typeof updateBadge === "function") try { updateBadge(); } catch (_) {}
    try { renderBellOnly(); } catch (_) {}
    return;
  }
  if (mzCarnetRemoteCoalesce) { mzCarnetRemotePendingRender = true; return; }
  softRender();
}
window.mzRtBump = mzRtBump;
let mzShopSeenRev = null;
let mzShopSnapAt = 0;
mzApplyCoursesReset();
function mzShopRowsStamp(rows) {
  let m = 0;
  for (const r of rows || []) {
    const t = Date.parse((r && (r.updated_at || r.added_at)) || "") || 0;
    if (t > m) m = t;
  }
  return m;
}
const mzShopDoneTouch = new Map();
const mzShopHaveTouch = new Map();
function mzMarkShopDone(id) {
  if (id != null) mzShopDoneTouch.set(String(id), Date.now());
}
function mzShopDoneLocalGuard(id) {
  if (id == null) return false;
  const t = mzShopDoneTouch.get(String(id)) || 0;
  return !!(t && Date.now() - t < 45000);
}
if (typeof window !== "undefined") window.mzShopDoneLocalGuard = mzShopDoneLocalGuard;
function mzShopDoneOnlyPatch(p) {
  if (!p || typeof p !== "object") return false;
  const ks = Object.keys(p);
  return ks.length === 1 && ks[0] === "done";
}
function mzSkipShopPatchRender(p) {
  return mzShopDoneOnlyPatch(p) && screen === "app" && view === "courses";
}
function mzShopBurstPainting() {
  if (screen !== "app" || view !== "courses") return false;
  const now = Date.now();
  for (const t of mzShopDoneTouch.values()) if (now - t < 5000) return true;
  for (const t of mzShopHaveTouch.values()) if (now - t < 5000) return true;
  return false;
}
function mzMarkShopHaveUntil(id) {
  if (id != null) mzShopHaveTouch.set(String(id), Date.now());
}
function mzShopHaveUntilCanon(v) {
  if (v == null || v === "") return null;
  const s = String(v).trim();
  return s || null;
}
/** Fin de journée UTC pour une date menu YYYY-MM-DD (aligné usage « J'ai déjà »). */
function mzShopHaveUntilIsoFromMenuDate(ymd) {
  if (!ymd) return null;
  const d = String(ymd).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return d + "T23:59:59.000Z";
}
/* Le serveur répond « +00:00 », l'application écrit « .000Z » : on compare le jour. */
function mzShopHaveDay(v) { const s = mzShopHaveUntilCanon(v); return s ? s.slice(0, 10) : null; }
function mzShopHaveActive(row) {
  if (!row) return false;
  const u = mzShopHaveUntilCanon(row.have_until);
  if (!u) return false;
  const t = Date.parse(u);
  return !Number.isNaN(t) && t >= Date.now();
}
function mzShopKeepNewerFields(prev, incoming, seen) {
  const byId = new Map();
  for (const r of prev || []) if (r && r.id) byId.set(r.id, r);
  /* Un geste récent se compare à ce que l'écran montre, pas à l'ancienne copie du serveur :
     sinon la réponse qui confirme « J'ai déjà » était remplacée par la valeur d'avant. */
  const shownById = new Map();
  for (const r of seen || []) if (r && r.id) shownById.set(r.id, r);
  return (incoming || []).map(row => {
    if (!row || !row.id) return row;
    const old = byId.get(row.id);
    if (!old) return row;
    const a = Date.parse(old.updated_at || old.added_at || "") || 0;
    const b = Date.parse(row.updated_at || row.added_at || "") || 0;
    const touched = mzShopDoneTouch.get(String(row.id)) || 0;
    const haveTouched = mzShopHaveTouch.get(String(row.id)) || 0;
    const recent = (t) => t && Date.now() - t < 45000;
    const shown = shownById.get(row.id) || old;
    if (recent(touched) && !!shown.done !== !!row.done) {
      return Object.assign({}, row, { done: !!shown.done });
    }
    if (recent(haveTouched) && mzShopHaveDay(shown.have_until) !== mzShopHaveDay(row.have_until)) {
      return Object.assign({}, row, { have_until: shown.have_until == null ? null : shown.have_until });
    }
    if (a && b && a > b) return old;
    return row;
  });
}
function mzShopRtMergeRow(base, row) {
  if (!row || !row.id) return base;
  const list = Array.isArray(base) ? base.slice() : [];
  const i = list.findIndex(x => x && x.id === row.id);
  const key = typeof cmShopKey === "function" ? cmShopKey(row) : "";
  const open = key && typeof cmShopOpen === "function" && cmShopOpen(key);
  if (i < 0) { list.push(row); return list; }
  if (open || (typeof cmHasShopPending === "function" && cmHasShopPending())) {
    list[i] = mzShopKeepNewerFields([list[i]], [row])[0];
  } else {
    list[i] = row;
  }
  return list;
}
function mzShopRowsForPaint(server, cached, online, hydrated, overlay, hasPending) {
  overlay = overlay || (typeof cmOverlayShopRows === "function" ? cmOverlayShopRows : function (x) { return (x || []).slice(); });
  if (hydrated && Array.isArray(server)) return overlay(server);
  return overlay(cached || []);
}
function mzApplyShopPaint() {
  S.shop = mzShopRowsForPaint(S._shopServer, mzShopCached, navigator.onLine, mzShopHydrated);
  return S.shop;
}
function mzAdoptCachedShop(cache) {
  mzShopHydrated = false;
  const held = mzShopGenerationHeld();
  mzShopCached = held ? [] : (Array.isArray(cache && cache.shop) ? cache.shop.slice() : []);
  S._shopServer = undefined;
  mzApplyShopPaint();
}
function mzCoreSnapshot() {
  return {
    hh: S.hh, me: S.me, members: S.members || [], shelly: S.shelly || [],
    vShelly: !!S.vShelly,
    shop: mzShopHydrated || (Array.isArray(S.shop) && S.shop.length) ? (S.shop || []) : mzShopCached,
    tasks: S.tasks || [],
    events: S.events || [], meals: S.meals || [], msgReadAt: S.msgReadAt || 0, at: Date.now()
  };
}
function mzReadLocalFoyer() {
  const cache = LS.get("mz_cache", null);
  const core = LS.get("mz_core", null);
  if (cache && core && core.msgReadAt && !cache.msgReadAt) cache.msgReadAt = core.msgReadAt;
  return cache || core;
}
function saveLocal() {
  if (mode === "demo") { LS.set("mz_demo", S); return; }
  if (mode !== "cloud" || !S.hh) return;
  const core = mzCoreSnapshot();
  try { localStorage.setItem("mz_core", JSON.stringify(core)); } catch (e) {}
  // Ne jamais coller les photos (jusqu’à 2000) dans localStorage : sur iPhone
  // ça sature le quota, la session Auth n’est plus écrite, et au prochain
  // lancement le foyer / la famille / la domotique disparaissent.
  try {
    const slim = {
      ...core, log: (S.log || []).slice(-80), msgs: (S.msgs || []).slice(-40),
      locs: S.locs || [], bdays: S.bdays || [], exp: S.exp || [], docs: [],
      sched: S.sched || [], photos: [], recipes: null, carnetPlan: S.carnetPlan || null,
      v2: S.v2, v3: S.v3, v4: S.v4, favs: S.favs || null, msgReadAt: S.msgReadAt || core.msgReadAt || 0
    };
    localStorage.setItem("mz_cache", JSON.stringify(slim));
  } catch (e) {
    try { localStorage.setItem("mz_cache", JSON.stringify(core)); } catch (_) {}
  }
}

function mzShopLine(row, removed) {
  const source = row && row.source || "x";
  const line = {
    name: (row && row.name) || "", qty: (row && row.qty) || "", unit: (row && row.unit) || "",
    done: !!(row && row.done), aisle: (row && row.aisle) || "", source, removed: !!removed
  };
  if (row && Object.prototype.hasOwnProperty.call(row, "have_until")) {
    line.have_until = row.have_until == null ? null : mzShopHaveUntilCanon(row.have_until);
  }
  if (row && row.id) line.id = row.id;
  return line;
}
let mzShopCommitTimer = null, mzShopCommitInflight = null;
const mzShopRowGen = new Map();
const mzShopDeferPending = new Map();
function mzShopDeferTrack(rowId, beforeRow, afterRow) {
  if (!rowId || !beforeRow) return;
  const gen = (mzShopRowGen.get(rowId) || 0) + 1;
  mzShopRowGen.set(rowId, gen);
  mzShopDeferPending.set(rowId, {
    gen,
    beforeDone: !!beforeRow.done,
    source: String((afterRow && afterRow.source) || beforeRow.source || "")
  });
}
function mzShopDeferClearAll() {
  mzShopDeferPending.clear();
  mzShopRowGen.clear();
}
function mzShopDeferPlanRollbacks(res) {
  const failed = !res || res.ok === false;
  if (!failed) return { mode: "ok", rollbacks: [] };
  if (res && Array.isArray(res.rows) && res.rows.length) return { mode: "server", rows: res.rows, shopRev: res.shopRev };
  const rollbacks = [];
  for (const [id, p] of mzShopDeferPending) {
    if (mzShopRowGen.get(id) !== p.gen) continue;
    rollbacks.push({ id, done: p.beforeDone, source: p.source });
    mzShopDeferPending.delete(id);
  }
  return { mode: "local", rollbacks };
}
function mzShopApplyDeferredRollback(plan, res) {
  if (!plan || plan.mode === "ok") {
    if (plan && plan.mode === "ok") mzShopDeferClearAll();
    return false;
  }
  if (plan.mode === "server" && typeof mzServerShopRows === "function") {
    mzServerShopRows(plan.rows, plan.shopRev);
    mzShopDeferClearAll();
    if (typeof window.mzCoursesShopFlushRollback === "function") {
      try {
        window.mzCoursesShopFlushRollback((S.shop || []).map(r => ({
          id: r.id, done: !!r.done, source: r.source || ""
        })), { fromServer: true });
      } catch (_) {}
    }
    saveLocal();
    if (typeof softRender === "function") softRender();
    else render();
    mzShopRefuse(res || { message: "Liste synchronisée depuis le serveur." });
    return true;
  }
  if (plan.mode === "local" && plan.rollbacks && plan.rollbacks.length) {
    for (const rb of plan.rollbacks) {
      const r = (S.shop || []).find(x => x && x.id === rb.id);
      if (r) r.done = !!rb.done;
    }
    saveLocal();
    if (typeof window.mzCoursesShopFlushRollback === "function") {
      try { window.mzCoursesShopFlushRollback(plan.rollbacks, { fromServer: false }); } catch (_) {}
    }
    if (typeof softRender === "function") softRender();
    else render();
    mzShopRefuse(res);
    return true;
  }
  return false;
}
async function mzFlushShopCommit() {
  if (mode === "demo" || !sb || !(S.hh && S.hh.id) || typeof cmCommitShop !== "function") {
    return { ok: true, empty: true, applied: false };
  }
  if (mzShopCommitInflight) return mzShopCommitInflight;
  mzShopCommitInflight = (async () => {
    try {
      /* Un changement fait pendant l'envoi n'était pas dans le lot : on repart tant qu'il en reste (5 fois au plus). */
      let res = null;
      for (let tour = 0; tour < 5; tour++) {
        res = await cmCommitShop(sb, S.hh.id);
        if (res && res.ok && res.rows && typeof cmReconcilePendingShopWithServer === "function") {
          cmReconcilePendingShopWithServer(res.rows);
        }
        if (!res || !res.ok || res.empty || res.pending || res.stale || (res.conflicts || []).length) break;
        if (!(typeof cmHasShopUnsent === "function" && cmHasShopUnsent())) break;
      }
      const plan = mzShopDeferPlanRollbacks(res);
      const rolled = mzShopApplyDeferredRollback(plan, res);
      if (!rolled && typeof mzApplyShopCommit === "function") mzApplyShopCommit(res);
      if (res && res.ok && res.applied !== false && !res.empty) mzShopDeferClearAll();
      return res;
    } finally { mzShopCommitInflight = null; }
  })();
  return mzShopCommitInflight;
}
function mzScheduleShopCommit(delayMs) {
  clearTimeout(mzShopCommitTimer);
  mzShopCommitTimer = setTimeout(() => { void mzFlushShopCommit(); }, delayMs == null ? 450 : delayMs);
}
function mzShopCarnetIngredientKey(k) {
  const s = String(k || "");
  return s.startsWith("carnet:") ? s : "carnet:" + s;
}
function mzShopFindRowByKey(key) {
  const list = Array.isArray(S._shopServer) ? S._shopServer : (Array.isArray(S.shop) ? S.shop : []);
  return list.find(r => r && typeof cmShopKey === "function" && cmShopKey(r) === key) || null;
}
function mzShopOverlayRows() {
  const raw = Array.isArray(S._shopServer) ? S._shopServer : (Array.isArray(S.shop) ? S.shop : []);
  return typeof cmOverlayShopRows === "function" ? cmOverlayShopRows(raw) : raw.slice();
}
function mzShopRowForCarnetIngKey(ingKey) {
  const key = mzShopCarnetIngredientKey(ingKey);
  return mzShopOverlayRows().find(r => r && typeof cmShopKey === "function" && cmShopKey(r) === key) || null;
}
/** true/false si ligne cloud connue ; null → pas de ligne (fallback menu.have côté Carnet). */
function mzShopHaveForCarnetKey(ingKey) {
  const row = mzShopRowForCarnetIngKey(ingKey);
  if (!row) return null;
  return mzShopHaveActive(row);
}
window.mzShopHaveUntilIsoFromMenuDate = mzShopHaveUntilIsoFromMenuDate;
/**
 * RPC « J'ai déjà » : shopping_items.have_until = source de vérité.
 * menu.have n'est pas écrit ici (miroir compat optionnel côté courses.js si CK prête).
 */
async function mzShopSetHaveUntil(carnetKey, menuHaveYmd) {
  if (mode === "demo" || (typeof repasDemoMode === "function" && repasDemoMode())) {
    return { ok: true, demo: true };
  }
  const key = mzShopCarnetIngredientKey(carnetKey);
  let row = mzShopFindRowByKey(key);
  if (!row) return { ok: false, reason: "no_row", key };
  const iso = menuHaveYmd ? mzShopHaveUntilIsoFromMenuDate(menuHaveYmd) : null;
  const next = Object.assign({}, row, { have_until: iso });
  if (row.id) mzMarkShopHaveUntil(row.id);
  const res = await mzCommitShopChange(row, next, ["have_until"]);
  if (res && res.ok && typeof mzApplyShopCommit === "function") mzApplyShopCommit(res);
  /* Intent ledger accepté même si flush réseau différé → pending/queued. */
  if (res && res.ok === false && res.retry) {
    return Object.assign({}, res, { pending: true });
  }
  return res;
}
window.mzShopSetHaveUntil = mzShopSetHaveUntil;
window.mzShopHaveActive = mzShopHaveActive;
window.mzShopHaveForCarnetKey = mzShopHaveForCarnetKey;
async function mzCommitShopChange(before, after, fields, opts) {
  if (mode === "demo" || (typeof repasDemoMode === "function" && repasDemoMode())) {
    return { ok: true, applied: true, demo: true, empty: false };
  }
  if (typeof cmNoteShop !== "function" || typeof cmCommitShop !== "function") {
    return { ok: false, code: "PGRST202", message: "Registre de synchronisation indisponible", retry: false };
  }
  const key = cmShopKey(after || before);
  const flds = fields && fields.length ? fields : [];
  const rowId = (after && after.id) || (before && before.id);
  if (flds.indexOf("have_until") >= 0 && rowId) mzMarkShopHaveUntil(rowId);
  if (flds.indexOf("done") >= 0 && rowId) mzMarkShopDone(rowId);
  const noted = cmNoteShop(key, before ? mzShopLine(before, false) : null, after ? mzShopLine(after, false) : mzShopLine(before, true), fields);
  if (noted && typeof mzRefreshShopOverlay === "function") {
    mzRefreshShopOverlay();
    mzShopCached = (S.shop || []).slice();
    if (typeof mzRtBump === "function") mzRtBump("shop");
  }
  if (noted !== true && !before && after && !after.removed) {
    return { ok: false, empty: true, message: "L'article n'a pas été enregistré.", retry: false };
  }
  if (opts && opts.immediate) {
    const res = await mzFlushShopCommit();
    if (res && res.pending && res.offline && noted === true) return Object.assign({}, res, { ok: true });
    if (res && res.empty && !res.applied && !before && after && !after.removed) {
      return Object.assign({}, res, { ok: false, message: "L'article n'a pas été enregistré." });
    }
    if (noted !== true && (!res || res.empty)) {
      return { ok: false, empty: true, message: "L'article n'a pas été enregistré.", retry: false };
    }
    return res;
  }
  mzScheduleShopCommit();
  return { ok: true, applied: false, empty: false, pending: true, deferred: true };
}
function mzShopRefuse(res) {
  if (res && res.retry) return;
  toast((res && res.message) || "Synchronisation des courses refusée");
}
const MZ_FINISH_TOKEN_LS = "cx_finish_server_token";
async function mzShopFinishBegin(menuSnap) {
  if (mode === "demo") return { ok: true, skipped: true, reason: "demo" };
  if (!sb || !(typeof S !== "undefined" && S.hh && S.hh.id)) {
    return { ok: false, reason: "no_cloud" };
  }
  try {
    const { data, error } = await sb.rpc("shopping_finish_begin", {
      p_household: S.hh.id,
      p_menu: menuSnap && typeof menuSnap === "object" ? menuSnap : {}
    });
    if (error || !data || !data.ok) {
      return {
        ok: false,
        error: (error && error.message) || (data && data.error) || "begin_failed"
      };
    }
    mzShopFinishStoreLocalToken(data);
    return data;
  } catch (e) {
    return { ok: false, error: (e && e.message) || "begin_failed" };
  }
}
function mzShopFinishReadLocalToken() {
  try {
    const raw = localStorage.getItem(MZ_FINISH_TOKEN_LS);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !o.token || !o.hh || !S.hh || String(o.hh) !== String(S.hh.id)) return null;
    const exp = o.expires_at ? Date.parse(o.expires_at) : 0;
    if (exp && !Number.isNaN(exp) && exp < Date.now()) {
      try { localStorage.removeItem(MZ_FINISH_TOKEN_LS); } catch (e) {}
      return null;
    }
    return o;
  } catch (e) { return null; }
}
function mzShopFinishStoreLocalToken(data) {
  if (!data || !data.finish_token || !S.hh) return;
  try {
    localStorage.setItem(MZ_FINISH_TOKEN_LS, JSON.stringify({
      token: data.finish_token,
      hh: S.hh.id,
      at: Date.now(),
      expires_at: data.expires_at,
      created_at: data.created_at || null
    }));
  } catch (e) {}
}
async function mzShopFinishResolveToken(opts) {
  const o = opts || {};
  if (o.token) return { ok: true, token: o.token, source: "forced" };
  if (mode === "demo" || !sb || !S.hh) return { ok: false, reason: "no_cloud" };
  let active = null;
  let netErr = null;
  try {
    const { data, error } = await sb.rpc("shopping_finish_active", { p_household: S.hh.id });
    if (error) netErr = error.message || "active_failed";
    else if (data) active = data;
  } catch (e) {
    netErr = (e && e.message) || "active_failed";
  }
  if (active && active.empty) active = null;
  const local = mzShopFinishReadLocalToken();
  if (active && active.finish_token) {
    if (local && local.token && local.token !== active.finish_token && !o.useLocalToken) {
      return {
        ok: false,
        reason: "ambiguous_token",
        needsConfirm: true,
        activeToken: active.finish_token,
        localToken: local.token,
        activeCreatedAt: active.created_at,
        localAt: local.at
      };
    }
    mzShopFinishStoreLocalToken(active);
    return {
      ok: true,
      token: active.finish_token,
      source: "active",
      activeCreatedAt: active.created_at,
      expires_at: active.expires_at
    };
  }
  if (local && local.token) {
    return { ok: true, token: local.token, source: "local", localAt: local.at, expires_at: local.expires_at };
  }
  if (netErr) return { ok: false, reason: "network", error: netErr };
  return { ok: false, reason: "no_token" };
}
async function mzShopFinishUndo(tokenOrOpts) {
  if (mode === "demo" || !sb || !S.hh) return { ok: false, reason: "demo" };
  const opts = typeof tokenOrOpts === "object" && tokenOrOpts ? tokenOrOpts : {};
  let tok = typeof tokenOrOpts === "string" ? tokenOrOpts : opts.token;
  let resolved = null;
  if (!tok) {
    resolved = await mzShopFinishResolveToken(opts);
    if (resolved.needsConfirm) return Object.assign({ ok: false }, resolved);
    if (!resolved.ok || !resolved.token) return Object.assign({ ok: false }, resolved);
    tok = resolved.token;
  }
  try {
    const { data, error } = await sb.rpc("shopping_finish_undo", {
      p_household: S.hh.id,
      p_finish_token: tok
    });
    if (error || !data) return { ok: false, error: (error && error.message) || "undo_failed", token: tok, resolve: resolved };
    if (data.ok && data.rows && typeof cmAdoptShopSnapshot === "function") {
      const rev = data.shop_rev != null ? data.shop_rev : S.hh.shopping_rev;
      cmAdoptShopSnapshot(rev, data.rows);
      if (typeof mzApplyShopCommit === "function") {
        mzApplyShopCommit({ ok: true, rows: data.rows, shopRev: rev });
      }
    }
    if (data.ok && !data.idempotent) {
      try { localStorage.removeItem(MZ_FINISH_TOKEN_LS); } catch (e) {}
    }
    return Object.assign({ token: tok, resolve: resolved }, data);
  } catch (e) {
    return { ok: false, error: (e && e.message) || "undo_failed", token: tok, resolve: resolved };
  }
}
function mzShopRowsFromCommit(rows) {
  if (rows == null) return null;
  const mapRow = (r) => {
    if (!r || typeof r !== "object") return r;
    const o = Object.assign({}, r);
    if (o.have_until != null) o.have_until = mzShopHaveUntilCanon(o.have_until);
    return o;
  };
  if (Array.isArray(rows)) return rows.map(mapRow);
  return Object.keys(rows).map(k => mapRow(rows[k])).filter(Boolean);
}
function mzShopRowsMap(rows) {
  if (rows == null) return null;
  if (!Array.isArray(rows) && typeof rows === "object") return rows;
  const map = {};
  for (const r of rows || []) {
    if (!r) continue;
    const k = typeof cmShopKey === "function" ? cmShopKey(r) : "";
    if (k) map[k] = r;
  }
  return map;
}
function mzShopRowOnServer(res, key) {
  if (!res || !res.ok || !key) return null;
  const map = mzShopRowsMap(res.rows);
  if (!map) return null;
  const row = map[key];
  if (!row || row.removed) return null;
  return row;
}
function mzShopInsertFailed(res, key) {
  if (!key) return true;
  if (!res || !res.ok) return true;
  if (res.blocked || res.code === "shop_reset" || res.code === "shop_held") return true;
  if (res.empty && !res.applied) return true;
  if (Array.isArray(res.conflicts) && res.conflicts.some(c => c && c.key === key)) return true;
  if (mzShopRowOnServer(res, key)) return false;
  if (res.stale || (res.idempotent && res.applied === false)) return true;
  return true;
}
function mzApplyShopCommit(res) {
  const list = res && res.ok ? mzShopRowsFromCommit(res.rows) : null;
  if (list) return mzServerShopRows(list, res.shopRev);
  if (typeof cmShopServerList === "function") {
    const held = cmShopServerList();
    if (held && mzShopHydrated) {
      S.shop = typeof cmOverlayShopRows === "function" ? cmOverlayShopRows(S._shopServer || held) : (S._shopServer || held).slice();
      mzShopCached = S.shop.slice();
      return S.shop;
    }
  }
  return mzRefreshShopOverlay();
}
/** Reprise des intentions shop (dont have_until) après coupure réseau. */
async function mzFlushShopPending() {
  if (typeof mzFlushShopCommit === "function") {
    const res = await mzFlushShopCommit();
    return res || { ok: true, applied: false };
  }
  return { ok: true, applied: false, skipped: true, replay: false };
}
function mzFilterDeniedShopRows(rows) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (typeof cmShopTombstoned !== "function" || typeof cmShopKey !== "function") return list;
  if (typeof cmShopNoteServerRows === "function") cmShopNoteServerRows(list);
  return list.filter(r => {
    if (!r) return false;
    const k = cmShopKey(r);
    return !k || !cmShopTombstoned(k);
  });
}
function mzServerShopRows(rows, rev) {
  const incoming0 = mzFilterDeniedShopRows(rows);
  const r = rev != null ? rev : (S.hh && S.hh.shopping_rev);
  const n = Number(r);
  const finite = Number.isFinite(n);
  if (!finite && mzShopHydrated) return mzRefreshShopOverlay();
  const stamp = mzShopRowsStamp(incoming0);
  const revNewer = finite && mzShopSeenRev != null && n >= mzShopSeenRev;
  const revStale = finite && mzShopSeenRev != null && n < mzShopSeenRev;
  if (revStale) return mzRefreshShopOverlay();
  if (mzShopHydrated && !revNewer && stamp && mzShopSnapAt && stamp < mzShopSnapAt) return mzRefreshShopOverlay();
  const incoming = mzShopHydrated ? mzShopKeepNewerFields(S._shopServer, incoming0, S.shop) : incoming0;
  if (typeof cmAdoptShopSnapshot === "function" && cmAdoptShopSnapshot(r, incoming) === false) {
    return mzRefreshShopOverlay();
  }
  if (finite) mzShopSeenRev = mzShopSeenRev == null ? n : Math.max(mzShopSeenRev, n);
  if (stamp) mzShopSnapAt = Math.max(mzShopSnapAt, stamp);
  mzShopApplySeq++;
  mzShopHydrated = true;
  S._shopServer = incoming;
  S.shop = typeof cmOverlayShopRows === "function" ? cmOverlayShopRows(S._shopServer) : S._shopServer.slice();
  mzShopCached = S.shop.slice();
  if (screen === "app" && view === "home" && typeof window.maisonneeHomePaint === "function") {
    try { window.maisonneeHomePaint(); } catch (_) {}
  }
  return S.shop;
}
function mzRefreshShopOverlay() {
  const base = Array.isArray(S._shopServer) ? S._shopServer : (S.shop || []);
  S.shop = typeof cmOverlayShopRows === "function" ? cmOverlayShopRows(base) : base.slice();
  mzShopCached = S.shop.slice();
  return S.shop;
}
const mzOwnShopNames = new Map();
function mzShopNameKey(s) {
  return String(s || "").trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "'");
}
function mzMarkOwnShopName(name) {
  const k = mzShopNameKey(name);
  if (!k) return;
  mzOwnShopNames.set(k, Date.now());
}
function mzIsOwnShopName(name) {
  const k = mzShopNameKey(name);
  const at = mzOwnShopNames.get(k) || 0;
  return !!k && Date.now() - at < 20000;
}
async function add(key, row) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    mzCloudFirst.refuse();
    return null;
  }
  row = { id: uuid(), household_id: S.hh.id, ...row };
  if (key === "events") mzMarkOwnWrite(row.id);
  if (key === "shop") mzMarkOwnShopName(row.name);
  if (!(mode === "cloud" && key === "shop")) {
    S[key].push(row); saveLocal(); render();
  }
  if (mode === "cloud" && key === "shop") {
    if (!row.source) row.source = "x";
    const shopKey = typeof cmShopKey === "function" ? cmShopKey(row) : "";
    /* Envoi tout de suite : on ne juge du résultat qu'après la réponse du serveur. */
    let res = await mzCommitShopChange(null, row, ["name", "qty", "unit", "done", "aisle", "source"], { immediate: true });
    const onServer = () => typeof cmShopServerList === "function" && (cmShopServerList() || []).some(r => r && cmShopKey(r) === shopKey);
    if (res && res.ok && !res.pending && mzShopInsertFailed(res, shopKey) && !onServer()) {
      res = Object.assign({}, res, {
        ok: false,
        code: res.code || "not_persisted",
        message: res.message || "L'article n'a pas été enregistré sur le serveur."
      });
    }
    mzApplyShopCommit(res);
    saveLocal(); softRender();
    if (!res || res.ok === false || (res.empty && !res.applied && !onServer())) {
      /* L'écran qui a demandé l'ajout annonce l'échec (une seule fois). */
      row.ok = false;
      row.message = (res && res.message) || row.message;
      return row;
    }
    row.ok = true;
    return row;
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).insert(row);
    if (error) { S[key] = S[key].filter(x => x.id !== row.id); saveLocal(); render(); fail(error); return null; }
  }
  row.ok = true;
  return row;
}
async function upsert(key, row) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    mzCloudFirst.refuse();
    return false;
  }
  row = { household_id: S.hh.id, ...row };
  const i = S[key].findIndex(x => x.id === row.id), before = i >= 0 ? S[key][i] : null;
  if (i >= 0) S[key][i] = { ...before, ...row }; else S[key].push(row);
  saveLocal(); softRender();
  if (mode === "cloud" && key === "shop") {
    const res = await mzCommitShopChange(before, S[key].find(x => x.id === row.id) || row, ["name", "qty", "unit", "done", "aisle", "source"]);
    mzApplyShopCommit(res);
    if (!res || !res.ok) mzShopRefuse(res);
    return !!(res && res.ok);
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).upsert(row);
    if (error) { if (before) S[key][i] = before; else S[key] = S[key].filter(x => x.id !== row.id); saveLocal(); softRender(); fail(error); return false; }
  }
  return true;
}
async function patch(key, id, p) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    mzCloudFirst.refuse();
    return false;
  }
  if (key === "events") mzMarkOwnWrite(id);
  const r = S[key].find(x => x.id === id); if (!r) return false;
  const before = { ...r }; Object.assign(r, p);
  if (key === "shop" && Object.prototype.hasOwnProperty.call(p, "done")) mzMarkShopDone(id);
  saveLocal();
  if (!mzSkipShopPatchRender(p)) {
    if (key === "shop" && typeof softRender === "function") softRender();
    else render();
  }
  if (mode === "cloud" && key === "shop") {
    const fields = Object.keys(p).filter(f => ["name", "qty", "unit", "done", "aisle", "source"].includes(f));
    const imm = mzShopDoneOnlyPatch(p) && screen === "app" && view === "courses";
    const tCommit0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    const res = await mzCommitShopChange(before, r, fields.length ? fields : ["done"], imm ? { immediate: true } : undefined);
    if (typeof window.mzShopPerfMarkShopCommit === "function") {
      window.mzShopPerfMarkShopCommit(id, tCommit0, res, { immediate: !!imm, patch: p });
    }
    if (!res || !res.ok) {
      Object.assign(r, before);
      saveLocal();
      if (!mzSkipShopPatchRender(p)) {
        if (typeof softRender === "function") softRender();
        else render();
      }
      mzShopRefuse(res);
      if (typeof window.mzShopPerfMarkShopRollback === "function") window.mzShopPerfMarkShopRollback(id, "patch_reject");
      return false;
    }
    if (res.pending || res.deferred) mzShopDeferTrack(id, before, r);
    else mzShopDeferPending.delete(id);
    if (key === "shop" && Object.prototype.hasOwnProperty.call(p, "done") && typeof window.mzShopPerfMarkShopEmit === "function") {
      window.mzShopPerfMarkShopEmit(id, { done: !!r.done });
    }
    return true;
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).update(p).eq("id", id);
    if (error) {
      Object.assign(r, before); saveLocal();
      if (!(key === "shop" && mzSkipShopPatchRender(p))) {
        if (key === "shop" && typeof softRender === "function") softRender();
        else render();
      }
      fail(error); return false;
    }
  }
  return true;
}
async function remove(key, id) {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
    mzCloudFirst.refuse();
    return;
  }
  if (key === "events") mzMarkOwnWrite(id);
  const r = S[key].find(x => x.id === id); if (!r) return;
  S[key] = S[key].filter(x => x.id !== id); saveLocal(); render();
  if (mode === "cloud" && key === "shop") {
    const res = await mzCommitShopChange(r, null, ["removed"], { immediate: true });
    if (!res || !res.ok) mzShopRefuse(res);
    return;
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).delete().eq("id", id);
    if (error) { S[key].push(r); saveLocal(); render(); fail(error); }
  }
}
async function removeMany(key, ids) {
  if (!ids.length) return;
  const gone = S[key].filter(x => ids.includes(x.id));
  S[key] = S[key].filter(x => !ids.includes(x.id)); saveLocal(); render();
  if (mode === "cloud" && key === "shop") {
    if (typeof cmNoteShop === "function") gone.forEach(r => cmNoteShop(cmShopKey(r), mzShopLine(r, false), mzShopLine(r, true), ["removed"]));
    const res = typeof cmCommitShop === "function" ? await cmCommitShop(sb, S.hh && S.hh.id) : { ok: false, message: "Registre indisponible" };
    mzApplyShopCommit(res);
    if (!res || !res.ok) mzShopRefuse(res);
    return;
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).delete().in("id", ids);
    if (error) { S[key].push(...gone); saveLocal(); render(); fail(error); }
  }
}
async function addMany(key, rows) {
  if (!rows.length) return;
  rows = rows.map(r => ({ id: uuid(), household_id: S.hh.id, ...r }));
  S[key].push(...rows); saveLocal(); render();
  if (mode === "cloud" && key === "shop") {
    if (typeof cmNoteShop === "function") rows.forEach(r => cmNoteShop(cmShopKey(r), null, mzShopLine(r, false), ["name", "qty", "unit", "done", "aisle", "source"]));
    const res = typeof cmCommitShop === "function" ? await cmCommitShop(sb, S.hh && S.hh.id) : { ok: false, message: "Registre indisponible" };
    mzApplyShopCommit(res);
    if (!res || !res.ok) mzShopRefuse(res);
    return;
  }
  if (mode === "cloud") {
    const { error } = await sb.from(TABLES[key]).insert(rows);
    if (error) { const ids = rows.map(r => r.id); S[key] = S[key].filter(x => !ids.includes(x.id)); saveLocal(); render(); fail(error); }
  }
}
function mzNetMsg(e) {
  const m = String((e && e.message) || e || "");
  if (/load failed|failed to fetch|networkerror|chargement supabase|bibliothèque supabase/i.test(m))
    return "Réseau : le serveur n'a pas répondu. Réessaie dans un instant.";
  return m;
}
window.mzNetMsg = mzNetMsg;
function mzHumanError(raw, layer) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  const low = s.toLowerCase();
  const googleish = layer === "google" || /quota|ratelimit|queries per minute|meals-sync|agenda google|agenda repas|internal error|bad_gateway/i.test(s);
  if (googleish) {
    if (/quota|ratelimit|queries per minute/i.test(s)) {
      return "L’agenda Google « Repas » est saturé pour le moment. Le Carnet est enregistré. Réessayez plus tard.";
    }
    if (/500|502|internal error|bad_gateway/i.test(s)) {
      return "L’agenda Google « Repas » n’a pas pu être mis à jour. Le Carnet est enregistré.";
    }
    if (/lecture seule|readonly|forbidden/i.test(s)) {
      return "L’agenda Google « Repas » est en lecture seule. Dans Google Agenda, donnez le droit de modifier les événements.";
    }
    if (/reconnect|not_connected|connectez google/i.test(s)) {
      return "Connectez Google Agenda dans Ma famille pour y copier les repas.";
    }
    return "L’agenda Google « Repas » n’a pas pu être mis à jour. Le Carnet est enregistré.";
  }
  if (layer === "auth" || /jwt expired|invalid jwt|pgrst301/i.test(s) || /^unauthorized$|^not authorized$/i.test(s)) {
    return "Cette action n’est pas autorisée pour votre compte, ou la session a expiré. Reconnectez-vous puis réessayez.";
  }
  if (/user_state_direct_write_refused|direct_write_refused/i.test(s) || (layer === "carnet" && (low === "42501" || /permission denied/i.test(s)))) {
    return "L’enregistrement du Carnet a été refusé par le serveur. Réessayez.";
  }
  if (/pas de connexion|failed to fetch|networkerror|load failed|offline|network request failed/i.test(s)) {
    return "Pas de connexion : la modification n’a pas été enregistrée. Réessayez.";
  }
  if (/rev_mismatch/i.test(s)) return "Enregistrement refusé : le planning a changé sur l’autre téléphone. Réessayez.";
  if (/schema_pending|pgrst202|does not exist|schema cache/i.test(s)) return "Enregistrement indisponible pour le moment.";
  if (layer === "projection") return "Le Carnet est enregistré. L’accueil n’a pas pu être aligné. Réessayez.";
  if (/^forbidden$|^42501$|^403$/i.test(s) && layer !== "google") {
    return "L’enregistrement a été refusé par le serveur. Réessayez.";
  }
  return s;
}
window.mzHumanError = mzHumanError;
function stateUid() {
  if (typeof S !== "undefined" && S && S.hh && S.hh.carnet_user) return S.hh.carnet_user;
  if (typeof user !== "undefined" && user && user.id) return user.id;
  return null;
}
function fail(e) {
  console.warn(e);
  const raw = e && (e.message || e.code);
  toast(navigator.onLine === false
    ? "Pas de connexion : la modification n'a pas été enregistrée."
    : (mzHumanError(raw) || "La modification n'a pas été enregistrée. Réessayez dans un instant."));
}

/* ---------- Supabase ---------- */
const MZ_AUTH_KEY = "cm_sb_auth";
const mzAuthMem = Object.create(null);
function mzAuthIdb() {
  return new Promise((ok, ko) => {
    const req = indexedDB.open("mz-auth-idb-v1", 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv"); };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => ko(req.error);
  });
}
async function mzAuthIdbGet(key) {
  try {
    const db = await mzAuthIdb();
    return await new Promise((ok, ko) => {
      const q = db.transaction("kv").objectStore("kv").get(key);
      q.onsuccess = () => ok(q.result || null);
      q.onerror = () => ko(q.error);
    });
  } catch (e) { return null; }
}
function mzAuthIdbPut(key, val) {
  mzAuthIdb().then(db => {
    const tx = db.transaction("kv", "readwrite").objectStore("kv");
    if (val == null) tx.delete(key); else tx.put(val, key);
  }).catch(() => {});
}
async function mzAuthStorage() {
  try {
    const idbVal = await mzAuthIdbGet(MZ_AUTH_KEY);
    if (idbVal) mzAuthMem[MZ_AUTH_KEY] = idbVal;
  } catch (e) {}
  try {
    const lsVal = localStorage.getItem(MZ_AUTH_KEY);
    if (lsVal) mzAuthMem[MZ_AUTH_KEY] = lsVal;
  } catch (e) {}
  return {
    /* Le Carnet et l'Agenda partagent cette session et peuvent avoir renouvelé le jeton : la valeur enregistrée passe avant la mémoire. */
    getItem: k => {
      try { const v = localStorage.getItem(k); if (v) { mzAuthMem[k] = v; return v; } } catch (e) {}
      return k in mzAuthMem ? mzAuthMem[k] : null;
    },
    setItem: (k, v) => {
      mzAuthMem[k] = v;
      try { localStorage.setItem(k, v); } catch (e) {}
      mzAuthIdbPut(k, v);
    },
    removeItem: k => {
      delete mzAuthMem[k];
      try { localStorage.removeItem(k); } catch (e) {}
      mzAuthIdbPut(k, null);
    }
  };
}
function loadSb() {
  if (sb) return Promise.resolve(sb);
  // Un seul chargement CDN et un seul client Supabase, même si les cartes
  // familiales et l'initialisation de Maisonnée démarrent en même temps.
  if (sbLoading) return sbLoading;
  sbLoading = (async () => {
    const storage = await mzAuthStorage();
    await new Promise((ok, ko) => {
      if (window.supabase) return ok();
      const s = document.createElement("script");
      let done = false;
      const finish = error => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (error) { s.remove(); ko(error); }
        else ok();
      };
      const timer = setTimeout(() => finish(new Error("Chargement Supabase trop long")), 12000);
      s.src = "vendor/supabase.min.js";
      s.onload = () => finish(null);
      s.onerror = () => {
        s.remove();
        const cdn = document.createElement("script");
        cdn.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"; cdn.integrity = "sha256-lid+wA4Z30dtc5aoolhrQe0QM9z2gPWqebDFVgWXkrg="; cdn.crossOrigin = "anonymous";
        cdn.onload = () => finish(null);
        cdn.onerror = () => finish(new Error("Bibliothèque Supabase indisponible"));
        document.head.appendChild(cdn);
      };
      document.head.appendChild(s);
    });
    sb = window.supabase.createClient(SB_URL, SB_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: MZ_AUTH_KEY,
        storage,
        detectSessionInUrl: false
      }
    });
    mzHookAuth(sb);
    return sb;
  })().catch(e => { sbLoading = null; throw e; });
  return sbLoading;
}

function mzRememberAuth(session) {
  const access = session?.access_token, refresh = session?.refresh_token;
  if (!access || !refresh) return;
  const raw = JSON.stringify({ access_token: access, refresh_token: refresh, at: Date.now() });
  try { localStorage.setItem("mz_auth_tokens", raw); } catch (e) {}
  mzAuthIdbPut("mz_auth_tokens", raw);
}
function mzForgetAuth() {
  try { localStorage.removeItem("mz_auth_tokens"); } catch (e) {}
  mzAuthIdbPut("mz_auth_tokens", null);
  mzAuthIdbPut(MZ_AUTH_KEY, null);
}
function mzHookAuth(client) {
  if (mzAuthHooked || !client?.auth?.onAuthStateChange) return;
  mzAuthHooked = true;
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") return;
    if (!session?.user) return;
    mzRememberAuth(session);
    if (mode !== "cloud" && !LS.get("mz_hh", null) && !LS.get("mz_mode", null)) return;
    user = session.user;
    mzAuthNeedsLogin = false;
    if (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") {
      if (!rt) enterCloud().catch(e => console.warn("Foyer après session", e));
      if (typeof gStart === "function" && event !== "TOKEN_REFRESHED") try { gStart(true); } catch (_) {}
    }
  });
}

async function mzRestoreAuthTokens() {
  const t = LS.get("mz_auth_tokens", null);
  if (!t?.refresh_token || !sb) return null;
  try {
    if (t.access_token) {
      const put = await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
      if (!put.error && put.data?.session?.user) {
        mzRememberAuth(put.data.session);
        return put.data.session;
      }
    }
    const ref = await sb.auth.refreshSession({ refresh_token: t.refresh_token });
    if (!ref.error && ref.data?.session?.user) {
      mzRememberAuth(ref.data.session);
      return ref.data.session;
    }
  } catch (e) {
    console.warn("Session : jeton local inutilisable", e);
  }
  return null;
}

async function mzReadSession(tries) {
  await loadSb();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  if (data?.session?.user) { mzRememberAuth(data.session); return data.session; }
  const restored = await mzRestoreAuthTokens();
  if (restored?.user) return restored;
  const n = Math.max(1, (tries || 2) - 1);
  for (let i = 0; i < n; i++) {
    await new Promise(ok => setTimeout(ok, 250 * (i + 1)));
    const again = await sb.auth.getSession();
    if (again.error) throw again.error;
    if (again.data?.session?.user) { mzRememberAuth(again.data.session); return again.data.session; }
  }
  return null;
}

function mzWakeDomotique() {
  try {
    if (typeof window.domWakeAfterAuth === "function") {
      const t0 = performance.now(); window.mzDiagT = window.mzDiagT || {};
      const r = window.domWakeAfterAuth();
      if (r && typeof r.then === "function") r.then(() => { window.mzDiagT.domotiqueMs = Math.round(performance.now() - t0); }, () => { window.mzDiagT.domotiqueMs = -1; });
    }
  } catch (e) {}
}

/* Pont dédié au portefeuille familial. Les identifiants sont vérifiés côté
   Supabase avant toute lecture ou écriture ; aucun service_role côté iPhone. */
window.maisonneeLoyaltyCloudSession = async function () {
  if (navigator.onLine === false || (typeof mzStoreLocalPreferred === "function" && mzStoreLocalPreferred())) return { offline: true };
  const client = await loadSb();
  const auth = await client.auth.getUser();
  // Une panne de réseau ne signifie pas que la session a disparu.
  if (auth.error) throw auth.error;
  if (!auth.data?.user) return { login: true };
  const account = auth.data.user;
  const membership = await client.from("household_members").select("household_id")
    .eq("user_id", account.id);
  if (membership.error) throw membership.error;
  const ids = (membership.data || []).map(row => row.household_id);
  if (!ids.length) return { noHousehold: true };
  const preferred = mode === "cloud" && S.hh && ids.includes(S.hh.id) ? S.hh.id :
    ids.includes(LS.get("mz_hh", "")) ? LS.get("mz_hh") : ids[0];
  const info = await client.from("households").select("name").eq("id", preferred).maybeSingle();
  return { client, householdId: preferred, householdName: info.data?.name || "Mon foyer",
    userId: account.id };
};

/* Agenda Google « Repas » : on n'efface jamais un événement existant.
   Une copie iPhone incomplète a déjà vidé samedi/dimanche en recréant l'agenda à partir d'une semaine locale trop courte. */
const MZ_GMEAL_COOL_KEY = "mz_gmeal_cool";
const MZ_GMEAL_COOL_MS = 8 * 60e3;
function mzGMealCoolActive() {
  let t = Number(typeof mzPushGoogleMeals !== "undefined" && mzPushGoogleMeals.coolUntil) || 0;
  if (!t && typeof LS !== "undefined" && LS.get) t = Number(LS.get(MZ_GMEAL_COOL_KEY, 0)) || 0;
  if (t && t <= Date.now()) {
    t = 0;
    try { if (typeof LS !== "undefined" && LS.del) LS.del(MZ_GMEAL_COOL_KEY); } catch (_) {}
  }
  if (typeof mzPushGoogleMeals !== "undefined") mzPushGoogleMeals.coolUntil = t;
  return t > Date.now();
}
function mzGMealCoolSet(until) {
  const t = Number(until) || 0;
  mzPushGoogleMeals.coolUntil = t;
  try {
    if (typeof LS === "undefined") return;
    if (t > Date.now()) LS.set(MZ_GMEAL_COOL_KEY, t);
    else if (LS.del) LS.del(MZ_GMEAL_COOL_KEY);
  } catch (_) {}
}
function mzGMealCoolArm() { mzGMealCoolSet(Date.now() + MZ_GMEAL_COOL_MS); }
function mzGMealCoolClear() { mzGMealCoolSet(0); }
mzPushGoogleMeals.coolUntil = 0;
try { mzGMealCoolActive(); } catch (_) {}
async function mzPushGoogleMeals(verbose) {
  if (mzPushGoogleMeals.busy) return { ok: false, skipped: "busy" };
  if (mzGMealCoolActive()) {
    if (verbose && typeof toast === "function") {
      toast("L’agenda Google « Repas » est en pause. Réessayez dans quelques minutes. Le Carnet est enregistré.", null, null, null, "agenda");
    }
    return { ok: false, skipped: "cooldown", code: "google_quota" };
  }
  if (typeof gServer !== "function") return { ok: false, skipped: "nogoogle" };
  const plan = (S.carnetPlan && S.carnetPlan.weeks) || {};
  const names = (S.carnetPlan && S.carnetPlan.names) || {};
  const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const times = { midi: ["12:00", "13:30"], soir: ["19:30", "21:00"] };
  const desired = {};
  for (const [wk, slots] of Object.entries(plan)) {
    for (const [k, sl] of Object.entries(slots || {})) {
      if (!sl || sl.__removed) continue;
      const [dn, meal] = String(k).split("|");
      if (meal !== "midi" && meal !== "soir") continue;
      const i = days.indexOf(dn);
      if (i < 0) continue;
      const date = addDays(wk, i);
      // Le serveur ne relit dans Google que [aujourd'hui − 2 j ; + 28 j] : tout envoi hors de cette fenêtre
      // paraît « nouveau » à chaque fois, se réécrit en boucle et fait sauter le quota Google (synchronisation partielle).
      if (date < addDays(today(), -1) || date > addDays(today(), 26)) continue;
      const title = (sl.note && String(sl.note).trim())
        || (sl.left ? "Restes : " + String(sl.left).trim() : "")
        || (names[sl.id] || "")
        || (sl.label && sl.label !== sl.id ? String(sl.label).trim() : "");
      if (!title) continue;
      const t = times[meal];
      desired["carnet" + date.replace(/-/g, "") + meal] = {
        summary: (meal === "midi" ? "Midi : " : "Soir : ") + title,
        start: { dateTime: date + "T" + t[0] + ":00", timeZone: "Europe/Paris" },
        end: { dateTime: date + "T" + t[1] + ":00", timeZone: "Europe/Paris" },
        transparency: "transparent",
        description: "Ajouté par le Carnet de menus",
        status: "confirmed"
      };
    }
  }
  if (!Object.keys(desired).length) return { ok: true, n: 0 };
  mzPushGoogleMeals.busy = true;
  try {
    const weeks = Object.keys(plan);
    const body = await gServer("meals-sync", "POST", { events: desired, weeks });
    if (body && body.skipped === "busy") {
      if (typeof rGMealStatus !== "undefined") rGMealStatus = { ok: false, skipped: "busy", skipped_scope: body.skipped_scope || "", at: Date.now() };
      if (verbose && typeof toast === "function") {
        toast("Une mise à jour de l’agenda Google est déjà en cours. Réessayez dans un instant. Le Carnet est enregistré.", null, null, null, "agenda");
      }
      return { ok: false, skipped: "busy" };
    }
    if (body && body.skipped === "cooldown") {
      mzGMealCoolArm();
      if (typeof rGMealStatus !== "undefined") rGMealStatus = { ok: false, skipped: "cooldown", skipped_scope: body.skipped_scope || "", partial: true, at: Date.now() };
      if (verbose && typeof toast === "function") {
        toast("L’agenda Google « Repas » est en pause. Réessayez dans quelques minutes. Le Carnet est enregistré.", null, null, null, "agenda");
      }
      return { ok: false, skipped: "cooldown", partial: true };
    }
    const partial = !!body.partial;
    if (partial) mzGMealCoolArm();
    else mzGMealCoolClear();
    if (typeof rGMealStatus !== "undefined") {
      rGMealStatus = partial
        ? { ok: false, partial: true, cal: body.calendar || "Repas", n: Number(body.changed) || 0, at: Date.now() }
        : { ok: true, partial: false, cal: body.calendar || "Repas", n: Number(body.changed) || 0, at: Date.now() };
    }
    if (verbose && typeof toast === "function") {
      const note = partial
        ? "Agenda Google « " + (body.calendar || "Repas") + " » : synchronisation partielle. Certains repas restent à envoyer. Réessayez plus tard."
        : (body.changed
          ? "Agenda Google « " + (body.calendar || "Repas") + " » mis à jour (" + body.changed + ")."
          : "Agenda Google « " + (body.calendar || "Repas") + " » déjà à jour.");
      toast(note, null, null, null, "agenda");
    }
    return { ok: !partial, n: Number(body.changed) || 0, partial };
  } catch (e) {
    console.warn("mzPushGoogleMeals", e && e.message);
    mzGMealCoolArm();
    if (typeof rGMealStatus !== "undefined") rGMealStatus = { ok: false, error: "google_sync", at: Date.now() };
    if (verbose && typeof toast === "function") {
      toast(mzHumanError((e && e.message) || "", "google"), null, null, null, "agenda");
    }
    return { ok: false, code: "google_sync" };
  } finally {
    mzPushGoogleMeals.busy = false;
  }
}

/** Sync Carnet distant (user_state) : un seul debounce pour plan + iframe, évite les triples Realtime. */
let mzCarnetRemoteT = null;
let mzCarnetRemoteBusy = false;
let mzCarnetRemoteAgain = false;
let mzLastCarnetRemoteAt = 0;
function mzScheduleCarnetRemoteSync() {
  clearTimeout(mzCarnetRemoteT);
  mzCarnetRemoteT = setTimeout(async () => {
    mzCarnetRemoteT = null;
    if (mzCarnetRemoteBusy) { mzCarnetRemoteAgain = true; return; }
    mzCarnetRemoteBusy = true;
    mzCarnetRemoteCoalesce = true;
    try {
      if (typeof refreshCarnetPlan === "function") await refreshCarnetPlan();
      if (screen === "app" && (view === "repas" || view === "courses") && typeof carnetRefresh === "function") {
        await carnetRefresh();
      }
    } finally {
      mzCarnetRemoteCoalesce = false;
      mzCarnetRemoteBusy = false;
      mzLastCarnetRemoteAt = Date.now();
      window.mzLastCarnetRemoteAt = mzLastCarnetRemoteAt;
      if (screen === "app" && view === "courses" && typeof window.cxApplyRemoteHavePaint === "function") {
        try {
          if (window.cxApplyRemoteHavePaint() && typeof window.mzShopPerfMarkRt === "function") {
            window.mzShopPerfMarkRt("menu_have_paint");
          }
        } catch (_) {}
      }
      if (mzCarnetRemotePendingRender) {
        mzCarnetRemotePendingRender = false;
        softRender();
      }
      if (mzCarnetRemoteAgain) { mzCarnetRemoteAgain = false; mzScheduleCarnetRemoteSync(); }
    }
  }, screen === "app" && view === "courses" ? 160 : 360);
}
window.mzScheduleCarnetRemoteSync = mzScheduleCarnetRemoteSync;
window.mzLastCarnetRemoteAt = 0;
window.mzCarnetRemoteSyncBusy = () => mzCarnetRemoteBusy;

let mzLastLoadCloudAt = 0;
window.mzLastLoadCloudAt = 0;
const MZ_VIS_LOAD_COOLDOWN_MS = 12000;
async function mzReloadMealsSlice(hid) {
  if (!sb || !hid) return;
  const ml = await sb.from("meals").select("*").eq("household_id", hid).gte("day", addDays(today(), -14));
  if (!ml.error) {
    S.meals = ml.data || [];
    saveLocal();
  }
}
window.mzReloadMealsSlice = mzReloadMealsSlice;

/* Lecture de l'aperçu des repas dans le Carnet commun : même source que la page Repas.
   L'ancien tableau meals reste intact pour le pont et ses actions existantes. */
async function refreshCarnetPlan() {
  const owner = S.hh && S.hh.carnet_user;
  if (mode !== "cloud" || !sb || !owner) return;
  try {
    // Sondage léger : si le serveur n'a rien changé depuis la dernière fois (cas de presque tous les sondages),
    // inutile de retélécharger les ~76 Ko du menu ni de refusionner dans le Carnet.
    try {
      const peek = await sb.from("user_state").select("updated_at").eq("user_id", owner).maybeSingle();
      const pu = peek && peek.data && peek.data.updated_at;
      const win = window.CK && window.CK.frame && window.CK.frame.contentWindow;
      if (pu && pu === window.mzPlanSeen && S.carnetPlan && S.carnetPlan.weeks && Array.isArray(S.carnetPlan.trips) && S.carnetPlan.trips.length
          && window.mzPlanPushedAt === pu && window.mzPlanPushedWin === win) {
        mzRtBump("meals");
        return;
      }
    } catch (_) {}
    const { data, error } = await sb.from("user_state").select("menu,updated_at").eq("user_id", owner).maybeSingle();
    if (error) throw error;
    const seen = data && data.updated_at;
    if (seen && seen === window.mzPlanSeen && S.carnetPlan && S.carnetPlan.weeks) {
      const remoteWeeks = data && data.menu && data.menu.menu && data.menu.menu.weeks;
      if (remoteWeeks && typeof remoteWeeks === "object" && typeof MzMeals !== "undefined" && MzMeals.mergePlanWeeks) {
        S.carnetPlan.weeks = MzMeals.mergePlanWeeks(S.carnetPlan.weeks, remoteWeeks);
      }
      if (!Array.isArray(S.carnetPlan.trips) || !S.carnetPlan.trips.length) {
        const inner0 = data.menu && data.menu.menu || {};
        if (Array.isArray(inner0.trips) && inner0.trips.length) S.carnetPlan.trips = inner0.trips;
      }
      if (typeof mzPushPlanIntoCarnet === "function" && (!mzCloudActive() || (window.CK && window.CK.shopSynced))) mzPushPlanIntoCarnet({ afterCloud: true });
      mzRtBump("meals");
      return;
    }
    window.mzPlanSeen = seen || "";
    let weeks = data && data.menu && data.menu.menu && data.menu.menu.weeks;
    if (!weeks || typeof weeks !== "object") return;
    const ids = [...new Set(Object.values(weeks).flatMap(w => Object.values(w || {}).map(slot => slot && slot.id).filter(Boolean)))];
    const names = { ...(S.carnetPlan && S.carnetPlan.owner === owner ? S.carnetPlan.names : {}) };
    for (const r of S.recipes || []) {
      if (r && r.name) {
        if (r.legacy_id) names[r.legacy_id] = r.name;
        if (r.id) names[r.id] = r.name;
        names["c-" + r.id] = r.name;
      }
    }
    const putBook = rows => {
      S.recipes = S.recipes || [];
      for (const recipe of rows || []) {
        if (!recipe) continue;
        if (recipe.legacy_id) names[recipe.legacy_id] = recipe.name;
        if (recipe.id) { names[recipe.id] = recipe.name; names["c-" + recipe.id] = recipe.name; }
        const i = S.recipes.findIndex(r => r && (r.id === recipe.id || (recipe.legacy_id && r.legacy_id === recipe.legacy_id)));
        if (i >= 0) S.recipes[i] = Object.assign({}, S.recipes[i], recipe);
        else S.recipes.push(recipe);
      }
    };
    const bookCols = "id,legacy_id,name,cat,time,serves,ing,image,photo_path,steps";
    const legacy = ids.filter(id => !id.startsWith("c-"));
    if (legacy.length) {
      const result = await sb.from("recipes").select(bookCols).in("legacy_id", legacy);
      if (!result.error) putBook(result.data);
    }
    const custom = ids.filter(id => id.startsWith("c-")).map(id => id.slice(2));
    if (custom.length) {
      const result = await sb.from("recipes").select(bookCols).in("id", custom);
      if (!result.error) putBook(result.data);
    }
    if (!S.hh || S.hh.carnet_user !== owner) return;
    const prev = S.carnetPlan && S.carnetPlan.weeks;
    if (prev && typeof MzMeals !== "undefined" && MzMeals.mergePlanWeeks) {
      weeks = MzMeals.mergePlanWeeks(prev, weeks);
    }
    for (const w of Object.values(weeks)) {
      for (const s of Object.values(w || {})) {
        if (!s || !s.id) continue;
        if (names[s.id]) s.label = names[s.id];
        else if (s.label === s.id) delete s.label;
      }
    }
    const inner = data.menu && data.menu.menu || {};
    S.carnetPlan = { owner, weeks, names, priv: (data.menu && data.menu.priv) || {}, updatedAt: data.updated_at, shopBoughtUntil: inner.shopBoughtUntil || "", shopDays: inner.shopDays || null, trips: Array.isArray(inner.trips) ? inner.trips : [] };
    try {
      if (!(typeof repasDemoMode === "function" && repasDemoMode())) {
        const holdKey = (typeof mzStatusHoldLsKey === "function") ? mzStatusHoldLsKey() : "mz_status_hold";
        const bag = Object.assign({}, window.mzStatusHold || {}, (typeof LS !== "undefined" && LS.get(holdKey, {})) || {});
        for (const [id, h] of Object.entries(bag)) {
          if (!h || !h.state) continue;
          const parts = String(id).split("|");
          if (parts.length < 3) continue;
          const wk = parts[0], key = parts[1] + "|" + parts[2];
          const slot = (((S.carnetPlan.weeks || {})[wk] || {})[key]);
          if (!slot) continue;
          if (slot.mealState === h.state) continue;
          slot.mealState = h.state;
          slot.keep = h.state !== "Proposé";
          slot.lock = h.state === "En courses" || h.state === "Courses faites";
          slot.stAt = Number(h.at) || Date.now();
          if (h.state === "Courses faites") slot.shopBought = true;
        }
      }
    } catch (_) {}
    saveLocal();
    if (typeof mzPushNamesIntoCarnet === "function") mzPushNamesIntoCarnet();
    if (typeof mzHydrateRecipesFromBook === "function") mzHydrateRecipesFromBook();
    try {
      const trips = S.carnetPlan && S.carnetPlan.trips;
      if (typeof CK !== "undefined" && CK.ready && Array.isArray(trips) && trips.length && typeof cev === "function") {
        cev(`(()=>{const t=${JSON.stringify(trips)};if(!Array.isArray(t)||!t.length)return;if((menu.trips||[]).length>=t.length)return;menu.trips=t;})()`);
      }
    } catch (_) {}
    if (typeof mzPushPlanIntoCarnet === "function" && (!mzCloudActive() || (window.CK && window.CK.shopSynced))) mzPushPlanIntoCarnet({ afterCloud: true });
    mzRtBump("meals");
  } catch (error) {
    console.warn("Aperçu des repas du Carnet : synchronisation différée", error);
  }
}

async function loadCloud(hid) {
  const seq = ++mzLoadCloudSeq;
  const shopSeq = ++mzShopApplySeq;
  const since = addDays(today(), -60);
  // Foyer + Shelly d’abord : la domotique n’attend pas photos / messages.
  const [hh, mm, shly] = await Promise.all([
    sb.from("households").select("*").eq("id", hid).single(),
    sb.from("household_members").select("*").eq("household_id", hid),
    sb.from("shelly_devices").select("*").eq("household_id", hid).order("position")
  ]);
  if (seq !== mzLoadCloudSeq) return;
  if (hh.error) throw hh.error;
  if (mm.error) throw mm.error;
  S.hh = hh.data;
  S.members = mm.data || [];
  S.me = (S.members.find(m => m.user_id === user.id) || {}).id || S.me;
  S.v5 = "carnet_user" in hh.data;
  S.vShelly = !shly.error;
  S.shelly = S.vShelly ? (shly.data || []) : (S.shelly || []);
  saveLocal();
  if (typeof window.maisonHomeStore?.adoptForMe === "function") window.maisonHomeStore.adoptForMe();
  if (typeof window.maisonneeModuleGrid?.reload === "function") window.maisonneeModuleGrid.reload();
  if (typeof window.mzResetHomePaint === "function") window.mzResetHomePaint();
  if (screen === "app" && view === "home" && typeof window.maisonneeHomePaint === "function") window.maisonneeHomePaint();
  mzWakeDomotique();
  const msgFetch = (typeof mzModuleEnabled === "function" && !mzModuleEnabled("messages"))
    ? Promise.resolve({ data: [], error: null })
    : sb.from("messages").select("*").eq("household_id", hid).order("created_at", { ascending: false }).limit(300);
  const [tk, lg, ev, ml, sh, ms, lc] = await Promise.all([
    sb.from("tasks").select("*").eq("household_id", hid).eq("archived", false),
    sb.from("task_log").select("*").eq("household_id", hid).gte("done_on", since),
    sb.from("events").select("*").eq("household_id", hid),
    sb.from("meals").select("*").eq("household_id", hid).gte("day", addDays(today(), -14)),
    sb.from("shopping_items").select("*").eq("household_id", hid),
    msgFetch,
    sb.from("member_locations").select("*").eq("household_id", hid)
  ]);
  const [bd, ex, dc, sc] = await Promise.all(["birthdays", "expenses", "documents", "schedule"].map(t => sb.from(t).select("*").eq("household_id", hid)));
  const v3 = ![bd, ex, dc, sc].some(r => r.error);
  if (seq !== mzLoadCloudSeq) return;
  const bad = [tk, lg, ev, ml, sh].find(r => r.error);
  if (bad) throw bad.error;
  const v2 = !ms.error && !lc.error;
  const recipes = S.recipes, favs = S.favs;
  const carnetPlan = S.carnetPlan && S.carnetPlan.owner === hh.data.carnet_user ? S.carnetPlan : null;
  Object.assign(S, {
    favs, tasks: tk.data, log: lg.data, events: ev.data, meals: ml.data,
    msgs: v2 ? ms.data.reverse() : (S.msgs || []), locs: v2 ? lc.data : (S.locs || []), v2,
    bdays: v3 ? bd.data : (S.bdays || []), exp: v3 ? ex.data : (S.exp || []),
    docs: v3 ? dc.data : (S.docs || []), sched: v3 ? sc.data : (S.sched || []), v3,
    recipes, carnetPlan
  });
  if (seq !== mzLoadCloudSeq) return;
  if (shopSeq === mzShopApplySeq) mzServerShopRows(sh.data || []);
  saveLocal();
  mzTasksHydrated = true;
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst) mzCloudFirst.markStale(false);
  refreshCarnetPlan();
  if (typeof mzShopFav !== "undefined" && mzShopFav && typeof mzShopFav.load === "function") {
    mzShopFav.load().then(() => { if (screen === "app" && view === "courses" && typeof softRender === "function") softRender(); }).catch(() => {});
  }
  sb.from("photos").select("*").eq("household_id", hid).order("created_at", { ascending: false }).limit(2000)
    .then(ph => {
      if (!ph.error && S.hh && S.hh.id === hid) { S.photos = ph.data || []; S.v4 = true; }
    }).catch(() => {});
  mzLastLoadCloudAt = Date.now();
  window.mzLastLoadCloudAt = mzLastLoadCloudAt;
}

/* V9.8 — centre de notifications local à cet appareil (aucune table Supabase ajoutée). */
const mzNotifsKey = 'mz_course_notifications_v98';
function mzGetNotifs() { try { const v = JSON.parse(localStorage.getItem(mzNotifsKey) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
function mzPutNotifs(rows) { try { localStorage.setItem(mzNotifsKey, JSON.stringify(rows.slice(0, 80))); } catch (_) {} }
function mzUnreadCount() { return mzGetNotifs().filter(x => !x.read).length; }
function mzBellHtml() { const n = mzUnreadCount(); return `<button class="icon-btn plain mz-bell" data-act="mzNotifications" aria-label="Notifications${n ? ' : ' + n + ' non lues' : ''}">🔔${n ? `<span class="mz-bell-count">${n > 99 ? '99+' : n}</span>` : ''}</button>`; }
function mzStoreNotice(names) {
  const rows = mzGetNotifs();
  const items = names.map(x => ({id:x.id, name:x.name}));
  rows.unshift({id: 'n' + Date.now() + '-' + Math.random().toString(36).slice(2,7), at:Date.now(), read:false, items});
  mzPutNotifs(rows);
  if (screen === 'app') renderBellOnly();
  return rows[0];
}
function renderBellOnly() { document.querySelectorAll('[data-act="mzNotifications"]').forEach(b => { const holder = document.createElement('span'); holder.innerHTML = mzBellHtml(); b.replaceWith(holder.firstElementChild); }); }
function mzOpenNotifs() {
  const kept = mzGetNotifs().filter(n => !n.read);
  if (kept.length !== mzGetNotifs().length) mzPutNotifs(kept);
  const when = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const cards = kept.map(n => `<article class="mz-notice"><div class="mz-notice-top"><strong>Courses</strong><time datetime="${new Date(n.at).toISOString()}">${esc(when(n.at))}</time></div><p>${esc(n.items.map(x => x.name).join(', '))}</p><div class="mz-notice-acts"><button type="button" class="btn primary" data-act="mzOpenNotice" data-v="${esc(n.id)}">Voir ${n.items.length > 1 ? 'les articles' : 'l’article'}</button><button type="button" class="btn" data-act="mzReadNotice" data-v="${esc(n.id)}">Marquer comme lue</button></div></article>`).join('');
  openSheet('Notifications', `<div class="mz-notices">${cards || '<p class="muted">Aucune notification.</p>'}${kept.length > 1 ? '<button type="button" class="btn" data-act="mzClearNotices">Tout retirer</button>' : ''}<p class="muted small">Marquer comme lue retire la notification. Les alertes du téléphone se règlent dans Ma famille.</p></div>`);
}
function mzMarkRead(id) {
  const rows = mzGetNotifs();
  const i = rows.findIndex(x => x.id === id);
  const n = i >= 0 ? rows[i] : null;
  if (i >= 0) rows.splice(i, 1);
  mzPutNotifs(rows);
  renderBellOnly();
  return n;
}
function mzClearNotices() { mzPutNotifs([]); renderBellOnly(); mzOpenNotifs(); }
function mzGoToItems(items) {
  closeSheet();
  view = 'courses'; LS.set('mz_view', 'courses');
  window.mzCourseTargets = items || [];
  render();
  if (typeof mzFocusCourseItems === 'function') setTimeout(mzFocusCourseItems, 150);
}
/* V9.7 — alertes non intrusives pour les ajouts manuels reçus du foyer.
   N'affecte ni les achats, ni les données Supabase, ni les statuts des repas. */
const mzIncomingShop = new Map();
// Les rafraîchissements de données peuvent précéder l’événement realtime.
// Ne pas confondre « déjà présent dans S.shop » avec « notification déjà envoyée ».
const mzNotifiedShopIds = new Set();
const mzNotifiedShopNames = new Map();
let mzShopPollBusy = false;
let mzShopPollTimer = null;
// Repli si le flux Realtime est interrompu : comparer avec les IDs déjà connus.
async function mzPollShopAdds() {
  if (mzShopPollBusy || mode !== "cloud" || !sb || !S.hh || !user || document.visibilityState !== "visible") return;
  mzShopPollBusy = true;
  const pollSeq = ++mzShopApplySeq;
  try {
    /* Économie de données : coup d'œil sur le compteur de révision des courses (quelques octets).
       La liste complète (≈ 24 Ko) n'est relue que si ce compteur a bougé, ou au plus tard toutes les 2 minutes. */
    let peekRev = null;
    try {
      const pk = await sb.from("households").select("shopping_rev").eq("id", S.hh.id).maybeSingle();
      peekRev = pk && pk.data && pk.data.shopping_rev != null ? pk.data.shopping_rev : null;
    } catch (_) {}
    const nowMs = Date.now();
    if (peekRev !== null && peekRev === window.mzShopRevSeen && nowMs - (window.mzShopFullAt || 0) < 120000) return;
    const {data,error}=await sb.from("shopping_items").select("*").eq("household_id",S.hh.id);
    if(error) return;
    window.mzShopRevSeen = peekRev; window.mzShopFullAt = nowMs;
    const before=JSON.stringify((S.shop||[]).map(x=>[x.id,x.done,x.name,x.qty,x.updated_at||x.added_at||""]));
    const known=new Set((S._shopServer||[]).map(x=>x.id));
    for(const row of data||[]) {
      if(!known.has(row.id)) mzNoticeShopInsert(row);
    }
    if (pollSeq !== mzShopApplySeq) return;
    mzServerShopRows(data||[]);
    const after=JSON.stringify((S.shop||[]).map(x=>[x.id,x.done,x.name,x.qty,x.updated_at||x.added_at||""]));
    if (before===after) return;
    saveLocal(); mzRtBump("shop");
  } catch(e) { console.warn("Courses : vérification des ajouts",e); }
  finally {mzShopPollBusy=false;}
}
function mzStartShopPoll() {
  clearInterval(mzShopPollTimer);
  mzShopPollTimer=setInterval(mzPollShopAdds,15000);
}
let mzIncomingShopTimer = null;
function mzNoticeShopInsert(row) {
  /* Notifications Courses désactivées temporairement : la liste continue de se mettre à jour. */
}

function listen(hid) {
  if (typeof cmDiagRealtimeOff === "function" && cmDiagRealtimeOff()) return;
  if (rt) { sb.removeChannel(rt); rt = null; }
  rt = sb.channel("foyer-" + hid);
  for (const [key, table] of Object.entries(TABLES)) {
    if (key === "msgs") continue;
    if (V2.includes(key) && !S.v2) continue;
    if (V3.includes(key) && !S.v3) continue;
    if (key === "photos" && !S.v4) continue;
    if (key === "shelly" && !S.vShelly) continue;
    rt.on("postgres_changes", { event: "*", schema: "public", table }, p => {
      if (key === "shop" && p.eventType === "INSERT") mzNoticeShopInsert(p.new);
      if (key === "events") mzNoticeAgenda(p);
      if (key === "shop") {
        let base = Array.isArray(S._shopServer) ? S._shopServer.slice() : (S.shop || []).slice();
        if (p.eventType === "DELETE") {
          const delId = p.old && p.old.id;
          if (delId && typeof cmShopOpen === "function") {
            const hit = base.find(x => x && x.id === delId);
            const sk = hit && typeof cmShopKey === "function" ? cmShopKey(hit) : "";
            if (sk && cmShopOpen(sk)) { mzRtBump("shop"); return; }
          }
          S._shopServer = base.filter(x => x.id !== delId);
        } else {
          const row = p.new; if (row.household_id !== hid) return;
          if (typeof cmShopNoteServerRows === "function") cmShopNoteServerRows(row);
          if (typeof cmShopTombstoned === "function" && typeof cmShopKey === "function") {
            const sk = cmShopKey(row);
            if (sk && cmShopTombstoned(sk)) return;
          }
          base = mzShopRtMergeRow(base, row);
          S._shopServer = base;
        }
        const rtRev = S.hh && S.hh.shopping_rev;
        mzServerShopRows(S._shopServer, rtRev);
        saveLocal(); mzRtBump("shop");
        return;
      }
      if (p.eventType === "DELETE") { S[key] = S[key].filter(x => x.id !== p.old.id); }
      else {
        const row = p.new; if (row.household_id !== hid) return;
        { const i = S[key].findIndex(x => x.id === row.id); if (i >= 0) S[key][i] = row; else S[key].push(row); }
      }
      saveLocal(); mzRtBump(key);
    });
  }
  let mzRtUserStateT = null;
  if (S.hh && S.hh.carnet_user) {
    rt.on("postgres_changes", { event: "*", schema: "public", table: "user_state", filter: "user_id=eq." + S.hh.carnet_user },
      () => {
        clearTimeout(mzRtUserStateT);
        mzRtUserStateT = setTimeout(() => { mzScheduleCarnetRemoteSync(); }, 120);
      });
  }
  rt.on("postgres_changes", { event: "*", schema: "public", table: "shopping_favorites", filter: "household_id=eq." + hid }, () => {
    if (typeof mzShopFav !== "undefined" && mzShopFav && typeof mzShopFav.load === "function") {
      mzShopFav.load().then(() => {
        if (screen === "app" && view === "courses") {
          if (typeof softRender === "function") softRender();
          else mzKeepCoursesScroll(() => render());
        }
      }).catch(() => {});
    }
  });
  rt.on("postgres_changes", { event: "*", schema: "public", table: "recipes" }, p => {
    if (p.eventType === "DELETE") {
      if (Array.isArray(S.recipes) && p.old && p.old.id) S.recipes = S.recipes.filter(r => r && r.id !== p.old.id);
    } else if (p.new) {
      S.recipes = S.recipes || [];
      const row = p.new;
      const i = S.recipes.findIndex(r => r && (r.id === row.id || (row.legacy_id && r.legacy_id === row.legacy_id)));
      if (i >= 0) S.recipes[i] = Object.assign({}, S.recipes[i], row);
      else S.recipes.push(row);
    }
    saveLocal();
    if (typeof mzHydrateRecipesFromBook === "function") mzHydrateRecipesFromBook();
    mzRtBump("meals");
  });
  rt.on("postgres_changes", { event: "UPDATE", schema: "public", table: "households", filter: "id=eq." + hid }, p => { S.hh = p.new; saveLocal(); mzRtBump("hh"); });
  rt.subscribe();
  if (typeof mzModuleEnabled !== "function" || mzModuleEnabled("messages")) listenMsgs(hid);
}
// re-render without disturbing an open sheet or a field being typed in
let pending = false, homePaintTimer = null, softRenderDebounce = null;
let mzScrollPaintPaused = false, mzScrollPaintT = null, mzScrollPaintPending = false;
(() => {
  const mark = () => {
    mzScrollPaintPaused = true;
    document.documentElement.classList.add("mz-scrolling");
    clearTimeout(mzScrollPaintT);
    mzScrollPaintT = setTimeout(() => {
      mzScrollPaintPaused = false;
      document.documentElement.classList.remove("mz-scrolling");
      if (mzScrollPaintPending) {
        mzScrollPaintPending = false;
        if (typeof softRender === "function") softRender();
      }
    }, 220);
  };
  window.addEventListener("scroll", mark, { passive: true });
  window.addEventListener("touchmove", mark, { passive: true });
})();
function mzKeepCoursesScroll(fn) {
  const keep = screen === "app" && view === "courses";
  const y = keep ? (window.scrollY || window.pageYOffset || 0) : 0;
  fn();
  if (keep) {
    const go = () => window.scrollTo(0, y);
    go();
    requestAnimationFrame(go);
  }
}
function softRender() {
  // live views update in place so typing a message or looking at the map is not interrupted
  if (screen === "app" && view === "messages" && typeof mzModuleEnabled === "function" && mzModuleEnabled("messages") && $("#msgList") && !$("#sheet").open) { renderMsgs(); return; }
  if (screen === "app" && view === "carte" && map && !$("#sheet").open) { drawMarkers(); refreshLocList(); return; }
  if ($("#sheet").open || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { pending = true; return; }
  /* Pendant un scroll tactile : ne pas reconstruire #app (toutes les vues). */
  if (mzScrollPaintPaused && screen === "app") {
    mzScrollPaintPending = true;
    return;
  }
  if (screen === "app" && view === "home" && document.querySelector("#ultimate-dashboard") && typeof window.maisonneeHomePaint === "function") {
    // Realtime / courses : regrouper les peintures, sinon l’accueil clignote et rame au scroll.
    clearTimeout(homePaintTimer);
    homePaintTimer = setTimeout(() => {
      homePaintTimer = null;
      if (view !== "home" || typeof window.maisonneeHomePaint !== "function") return;
      if (mzScrollPaintPaused) { mzScrollPaintPending = true; return; }
      window.maisonneeHomePaint();
      if (typeof updateBadge === "function") updateBadge();
      renderBellOnly();
    }, 220);
    return;
  }
  clearTimeout(softRenderDebounce);
  softRenderDebounce = setTimeout(() => {
    softRenderDebounce = null;
    if (typeof mzAppuiEnCours === "function" && mzAppuiEnCours()) { softRender(); return; } // pas sous un doigt qui appuie
    if (mzScrollPaintPaused && screen === "app") {
      mzScrollPaintPending = true;
      return;
    }
    if ($("#sheet").open || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) {
      pending = true;
      return;
    }
    mzKeepCoursesScroll(() => render());
  }, 48);
}

/* Le livre complet n'est chargé qu'une fois : une liste partielle (recettes du menu de la semaine, évènement temps réel)
   ne doit JAMAIS faire croire qu'il l'est (bug : 67 recettes au lieu de 954 sur le téléphone de Christine). */
let mzRecipesFullRef = null;
async function loadRecipes() {
  if (S.recipes && S.recipes === mzRecipesFullRef) return S.recipes;
  if (mode !== "cloud") { S.recipes = DEMO_RECIPES; mzRecipesFullRef = S.recipes; return S.recipes; }
  let all = [], error = null;
  for (let from = 0; ; from += 1000) {
    const r = await sb.from("recipes").select("id,legacy_id,name,cat,time,serves,ing,image,photo_path,steps").order("name").range(from, from + 999);
    if (r.error) { error = r.error; break; }
    all = all.concat(r.data || []); if (!r.data || r.data.length < 1000) break;
  }
  S.recipes = error && !all.length ? (S.recipes || []) : all;
  if (!error) mzRecipesFullRef = S.recipes;
  await mzCorrectionsRefresh();
  if (typeof loadFavs === "function") await loadFavs();
  return S.recipes;
}

/* Démarrage PWA : une panne réseau ne prouve jamais que le foyer a disparu.
   Ne jamais effacer la session ni présenter la création de foyer par défaut.
   L'accès local conserve la vue et les données du foyer quand elles existent. */
/* Magasin / Wi‑Fi captive : iPhone peut dire « en ligne » sans joindre Supabase.
   Dans ce cas on garde l'app, la liste magasin et les cartes locales. */
function mzStoreLocalPreferred() {
  // Uniquement le vrai hors-ligne. Un foyer en cache sans `user` encore hydraté
  // ne doit plus bloquer le Carnet ni forcer le mode magasin « avion ».
  return navigator.onLine === false;
}
window.mzStoreLocalPreferred = mzStoreLocalPreferred;

function mzOfflineStartup(reason, notify = true) {
  mzTasksHydrated = true;
  const snapshot = mzReadLocalFoyer();
  if (snapshot && snapshot.hh) {
    if (!S.hh || S.hh.id !== snapshot.hh.id) S = { ...blank(), ...snapshot, recipes: null };
    screen = "app";
    render();
  } else {
    // Cartes en IndexedDB, liste magasin éventuellement déjà photographiée.
    const hid = LS.get("mz_hh", null);
    S = { ...blank(), hh: hid ? { id: hid, name: "Foyer (hors ligne)" } : { id: "portefeuille-local", name: "Mes cartes hors ligne" } };
    if (view !== "courses" && view !== "fidelite") {
      const last = LS.get("mz_view", "home");
      view = ["home", "courses", "fidelite", "explore"].includes(last) ? last : "home";
    }
    screen = "app";
    render();
  }
  if (notify) toast(reason || "Connexion indisponible : données locales uniquement.");
}
/* ---------- startup ---------- */
function mzMigrateCacheQuota() {
  try {
    const raw = localStorage.getItem("mz_cache");
    if (!raw || raw.length < 350000) return;
    const s = JSON.parse(raw);
    const slim = {
      hh: s.hh, me: s.me, members: s.members || [], shelly: s.shelly || [],
      vShelly: !!s.vShelly, shop: s.shop || [], tasks: s.tasks || [],
      events: s.events || [], meals: s.meals || [], msgReadAt: s.msgReadAt || 0, at: Date.now()
    };
    localStorage.removeItem("mz_cache");
    localStorage.setItem("mz_core", JSON.stringify(slim));
    localStorage.setItem("mz_cache", JSON.stringify({ ...slim, photos: [], docs: [], recipes: null }));
  } catch (e) {
    try { localStorage.removeItem("mz_cache"); } catch (_) {}
  }
}

/** Journal local de navigation notif → journal (visible dans la console : mzNavDiagRead()). */
function mzNavDiag(stage, detail) {
  try {
    const k = "mz_nav_diag";
    const log = JSON.parse(localStorage.getItem(k) || "[]");
    log.push({ t: Date.now(), stage, detail: String(detail || "").slice(0, 240) });
    while (log.length > 24) log.shift();
    localStorage.setItem(k, JSON.stringify(log));
  } catch (_) {}
}
window.mzNavDiagRead = () => {
  try { return JSON.parse(localStorage.getItem("mz_nav_diag") || "[]"); } catch (_) { return []; }
};

const MZ_PENDING_NAV_CACHE = "mz-pending-nav-v1";
async function mzRestorePendingNavFromSw() {
  if (!("caches" in window)) return false;
  try {
    const c = await caches.open(MZ_PENDING_NAV_CACHE);
    const r = await c.match("pending");
    if (!r) return false;
    const j = await r.json();
    await c.delete("pending");
    if (!j || !j.url || Date.now() - Number(j.t || 0) > 3600000) return false;
    const u = new URL(j.url, location.href);
    mzNavDiag("sw_pending", u.search || u.href);
    return mzConsumePetDeepLink(u);
  } catch (_) { return false; }
}

/** Paramètres ?v=animaux&pet=…&event=… (notifications médaille) → localStorage + vue Mes animaux. */
function mzConsumePetDeepLink(url) {
  if (!url || !url.searchParams) return false;
  let used = false;
  const goTo = url.searchParams.get("v");
  const petDeep = url.searchParams.get("pet");
  const petSession = url.searchParams.get("session");
  const petEvent = url.searchParams.get("event");
  if (goTo) { view = goTo; LS.set("mz_view", goTo); url.searchParams.delete("v"); used = true; }
  if (petDeep && /^[0-9a-f-]{36}$/i.test(petDeep)) {
    view = "animaux";
    LS.set("mz_view", "animaux");
    LS.set("mz_open_pet", petDeep);
    url.searchParams.delete("pet");
    used = true;
  }
  if (petSession && /^[0-9a-f-]{36}$/i.test(petSession)) {
    LS.set("mz_pet_session", petSession);
    url.searchParams.delete("session");
    used = true;
  }
  if (petEvent && /^[0-9a-f-]{36}$/i.test(petEvent)) {
    LS.set("mz_pet_event", petEvent);
    url.searchParams.delete("event");
    used = true;
  }
  const mealDay = url.searchParams.get("jour");
  const mealSlot = url.searchParams.get("repas");
  if (mealDay && /^\d{4}-\d{2}-\d{2}$/.test(mealDay) && (mealSlot === "midi" || mealSlot === "soir")) {
    const act = url.searchParams.get("action") === "cuisiner" ? "cuisiner" : "recette";
    LS.set("mz_open_meal", { day: mealDay, meal: mealSlot, action: act, t: Date.now() });
    view = "repas"; LS.set("mz_view", "repas");
    url.searchParams.delete("jour"); url.searchParams.delete("repas"); url.searchParams.delete("action");
    used = true;
  }
  if (url.searchParams.get("log") === "1") {
    LS.set("mz_pet_log_open", "1");
    url.searchParams.delete("log");
    used = true;
  }
  if (url.searchParams.get("logviews") === "1") {
    LS.set("mz_pet_log_views", "1");
    url.searchParams.delete("logviews");
    used = true;
  }
  if (used) mzNavDiag("consume", "pet=" + (LS.get("mz_open_pet") || "") + " event=" + (LS.get("mz_pet_event") || ""));
  return used;
}

/** Lien direct agenda Pixar : ?v=repas&jour=YYYY-MM-DD&repas=midi|soir&action=recette|cuisiner → fiche recette ou mode cuisiner. */
function mzResumePendingMealDeepLink() {
  const o = LS.get("mz_open_meal", null);
  if (!o) return;
  LS.del("mz_open_meal");
  if (!o.day || Date.now() - Number(o.t || 0) > 3600000) return;
  try {
    view = "repas"; LS.set("mz_view", "repas");
    rWeek = mondayOf(o.day);
    const k = RDAYS[isoDay(o.day) - 1] + "|" + o.meal;
    if (screen === "app") render();
    const sheetOpen = () => { const d = document.querySelector("#sheet"); return !!(d && d.open); };
    const go = () => {
      const id = rCookSlotId(k);
      if (!id) { toast("Pas de recette liée à ce repas."); try { mealSlotSheet(k); } catch (_) {} return; }
      if (o.action === "cuisiner") { rCookStart(k); return; }
      // Même chemin que le bouton « Voir la recette » de la fiche du repas.
      try { mealSlotSheet(k); } catch (_) {}
      setTimeout(() => {
        const b = document.querySelector('#sheet [data-act="rRecipe"]');
        if (b) b.click();
      }, 350);
    };
    rNeedCarnet(go, { toast: false });
  } catch (e) { console.warn(e); }
}

function mzFinishPetDeepLink(url, replaceHistory) {
  if (replaceHistory) history.replaceState(null, "", url.pathname + url.search + url.hash);
  if (screen === "app") render();
  window.dispatchEvent(new CustomEvent("mz-pet-deeplink"));
}

/** Après auth / loadCloud : ouverture médaille en attente (mz_open_pet). */
function mzResumePendingPetDeepLink() {
  const pet = LS.get("mz_open_pet", null);
  if (!pet || !/^[0-9a-f-]{36}$/i.test(String(pet))) return;
  mzNavDiag("resume_pet", pet + " ev=" + (LS.get("mz_pet_event") || ""));
  view = "animaux";
  LS.set("mz_view", "animaux");
  if (screen === "app") render();
  window.dispatchEvent(new CustomEvent("mz-pet-deeplink"));
}

async function init() {
  mzApplyCoursesReset();
  mzMigrateCacheQuota();
  const url = new URL(location.href), code = url.searchParams.get("code");
  let deepUsed = mzConsumePetDeepLink(url);
  if (code) { LS.set("mz_join", code.toUpperCase()); url.searchParams.delete("code"); }
  if (url.searchParams.get("cartes") === "1") {
    view = "fidelite"; LS.set("mz_view", "fidelite");
  }
  if (url.searchParams.get("demo") === "repas" && mode !== "cloud") {
    mode = "demo";
    LS.set("mz_mode", "demo");
  }
  if (mode === "demo") {
    mzTasksHydrated = true;
    S = demoUpgrade(LS.get("mz_demo", null)) || demoData();
    screen = "app";
    if (typeof mzShopFav !== "undefined" && mzShopFav && typeof mzShopFav.load === "function") {
      mzShopFav.load().then(function () { if (screen === "app" && view === "courses") render(); }).catch(function () {});
    }
    render();
    return geoTick();
  }
  mzTasksHydrated = navigator.onLine === false;
  const cache = mzReadLocalFoyer();
  if (mode === "cloud" && cache && cache.hh) {
    S = { ...blank(), ...cache, recipes: null };
    mzAdoptCachedShop(cache);
    screen = "app"; render();
  } else if (mode === "cloud" && LS.get("mz_hh", null)) {
    S = { ...blank(), ...(cache || {}), hh: (cache && cache.hh) || { id: LS.get("mz_hh"), name: "Foyer" }, recipes: null };
    mzAdoptCachedShop(cache || S);
    screen = "app"; render();
  } else if (navigator.onLine === false) {
    mzOfflineStartup("Mode avion : cartes conservées sur cet iPhone.");
  } else {
    screen = "loading"; render();
    setTimeout(() => { if (screen === "loading") mzOfflineStartup("Ouverture sans attendre le réseau.", false); }, 2000);
  }
  if (deepUsed) history.replaceState(null, "", url.pathname + url.search + url.hash);
  try {
    if (!deepUsed) deepUsed = await mzRestorePendingNavFromSw();
    if (deepUsed) history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch (_) {}
  // Hors ligne avec un cache du foyer : utiliser les données locales sans
  // lancer de CDN Supabase, d'authentification ni de requêtes réseau.
  if (navigator.onLine === false) return;
  try {
    const boot = (async () => {
      const session = await mzReadSession(5);
      user = session?.user || null;
    })();
    await Promise.race([boot, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 28000))]);
  } catch (e) {
    // Une erreur CDN / réseau / session ne signifie ni déconnexion volontaire
    // ni disparition du foyer : ne pas effacer mz_mode ou mz_hh.
    mzOfflineStartup("Sans réseau stable : liste de courses et cartes restent sur cet iPhone.");
    mzResumeCloudSession();
    return;
  }
  if (!user) {
    if (mode === "cloud" || LS.get("mz_hh", null)) {
      // Session pas encore hydratée (iPhone PWA) : on n’oblige pas à se déconnecter.
      mzOfflineStartup("", false);
      mzResumeCloudSession();
      return;
    }
    mode = null; screen = "welcome"; return render();
  }
  mzAuthNeedsLogin = false;
  mzWakeDomotique();
  try {
    await enterCloud();
  } catch (e) {
    console.warn("Foyer : vérification différée", e);
    mzOfflineStartup("Foyer non vérifiable : données locales conservées.");
  }
}

// Après un retour de réseau ou une réouverture de l'iPhone, retenter sans
// ouvrir de formulaire, sans effacer le cache et sans créer de nouveau foyer.
async function mzResumeCloudSession() {
  if (navigator.onLine === false || mode !== "cloud" ||
      screen === "auth" || screen === "welcome" || screen === "setup") return;
  if (user && rt) return;
  if (mzAuthResumeRunning) return mzAuthResumeRunning;
  mzAuthResumeRunning = (async () => {
    try {
      const session = await mzReadSession(5);
      if (mode !== "cloud" || screen === "auth" || screen === "welcome") return;
      if (!session?.user) return;
      user = session.user;
      mzAuthNeedsLogin = false;
      await enterCloud();
    } catch (e) {
      console.warn("Session : reprise différée", e);
    }
  })();
  try { await mzAuthResumeRunning; }
  finally { mzAuthResumeRunning = null; }
}

async function enterCloud() {
  if (!user || !sb) return;
  if (typeof cmDiagCloudBlocked === "function" && cmDiagCloudBlocked()) return;
  if (mzEnterCloudRunning) return mzEnterCloudRunning;
  mzEnterCloudRunning = mzEnterCloudBody();
  try { await mzEnterCloudRunning; }
  finally { mzEnterCloudRunning = null; }
}

async function mzEnterCloudBody() {
  const { data: mine, error } = await sb.from("household_members").select("household_id").eq("user_id", user.id);
  if (error || !Array.isArray(mine)) {
    // Erreur API ou réseau : ne jamais traiter cela comme un foyer inexistant.
    mzOfflineStartup("Impossible de vérifier le foyer : accès local conservé.");
    return;
  }
  const ids = mine.map(r => r.household_id);
  const join = LS.get("mz_join", null);
  if (join) { screen = "setup"; await previewJoin(join); return render(); }
  if (!ids.length) {
    // Un identifiant de foyer préexistant rend ce résultat suspect :
    // ne surtout pas inviter à recréer/rejoindre le foyer en mode avion.
    if (LS.get("mz_hh", null) || mzReadLocalFoyer()?.hh) {
      mzOfflineStartup("Foyer non confirmé : réessaye en ligne, sans créer de nouveau foyer.");
      return;
    }
    screen = "setup"; return render();
  }
  const hid = ids.includes(LS.get("mz_hh", "")) ? LS.get("mz_hh") : ids[0];
  LS.set("mz_hh", hid); mode = "cloud"; LS.set("mz_mode", "cloud");
  mzWakeDomotique();
  /* Fast boot : démarrer l'iframe Carnet en parallèle de loadCloud (même sync, moins d'attente en série). */
  const bootEarly = typeof mzFastBootOn === "function" && mzFastBootOn();
  if (bootEarly) {
    screen = "app";
    if (typeof mzCarnetBootSoon === "function") mzCarnetBootSoon();
  }
  try { await loadCloud(hid); } catch (e) { console.warn(e); toast("Synchro en attente (réseau ?)"); }
  listen(hid); screen = "app"; render(); geoTick(); mzStartShopPoll(); mzStartMsgPoll(); mzLoadNoticePrefs();
  if (typeof mzCloudFoyer !== "undefined" && mzCloudFoyer.refreshIfAdmin) mzCloudFoyer.refreshIfAdmin();
  mzWakeDomotique();
  // le Carnet caché démarre juste après le premier affichage : l'écran d'accueil n'attend plus ses ~25 scripts
  if (typeof mzCarnetBootSoon === "function") {
    if (!bootEarly || (typeof CK !== "undefined" && !(CK.frame || CK.ready))) mzCarnetBootSoon();
  }
  if (typeof mzCarnetRetryShopAfterAuthBridge === "function" && typeof CK !== "undefined" && CK.ready && !CK.shopSynced && CK.shopSyncErr) {
    mzCarnetRetryShopAfterAuthBridge().catch(() => {});
  }
  if (typeof gStart === "function") try { gStart(true); } catch (_) {}
  const mealPending = !!LS.get("mz_open_meal", null);
  loadRecipes().then(() => { softRender(); if (mealPending) setTimeout(mzResumePendingMealDeepLink, 300); });
  mzResumePendingPetDeepLink();
}

window.addEventListener("online", () => {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst) mzCloudFirst.markStale(false);
  if (mode !== "cloud") return;
  mzResumeCloudSession();
  if (S.hh && typeof loadCloud === "function") loadCloud(S.hh.id).catch(() => {});
  /* Rejouer cm_shop_pending (have_until / done) dès le retour réseau. */
  if (typeof mzFlushShopCommit === "function") void mzFlushShopCommit();
  if (typeof mzTransmitShopPendingAfterReset === "function") void mzTransmitShopPendingAfterReset();
});
window.addEventListener("offline", () => {
  if (typeof mzCloudFirst !== "undefined" && mzCloudFirst) { mzCloudFirst.markStale(true); if (screen === "app") render(); }
});
let mzVisCloudT = null;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") mzCorrectionsRefresh().catch(() => {});
  if (document.visibilityState === "hidden" && typeof mzFlushShopCommit === "function") {
    void mzFlushShopCommit();
    return;
  }
  if (document.visibilityState !== "visible") return;
  try {
    if (window.mzBuildGuard && await window.mzBuildGuard.runCheck()) return;
  } catch (_) {}
  if (mode !== "cloud") return;
  if (LS.get("mz_open_pet")) mzResumePendingPetDeepLink();
  if (!user || !rt) return mzResumeCloudSession();
  if (!S.hh) return;
  clearTimeout(mzVisCloudT);
  mzVisCloudT = setTimeout(async () => {
    if (document.visibilityState !== "visible" || !S.hh) return;
    const hid = S.hh.id;
    const recent = Date.now() - mzLastLoadCloudAt < MZ_VIS_LOAD_COOLDOWN_MS;
    try {
      if (recent) {
        await mzPollShopAdds();
        if (view === "repas" || view === "courses") mzScheduleCarnetRemoteSync();
        else {
          if (typeof refreshCarnetPlan === "function") await refreshCarnetPlan();
          const rtKey = view === "tasks" ? "tasks" : view === "agenda" ? "events" : view === "messages" ? "msgs" : view === "carte" ? "locs" : view === "repas" ? "meals" : "shop";
          mzRtBump(rtKey);
        }
      } else {
        if (typeof mzModuleEnabled !== "function" || mzModuleEnabled("messages")) mzPollMsgs();
        await mzPollShopAdds();
        await loadCloud(hid);
        mzRtBump("load");
      }
    } catch (e) {}
    mzWakeDomotique();
    geoTick();
    if (typeof gStart === "function") try { gStart(false); } catch (_) {}
  }, 450);
});
window.addEventListener("pageshow", ev => {
  if (ev.persisted && LS.get("mz_open_pet")) mzResumePendingPetDeepLink();
});

/* ---------- task logic ---------- */
function nextDue(t, from) { return MaisonCal.nextDue(t, from); }
function nextInTurn(id) {
  const list = members(); if (!list.length || !id) return id;
  const i = list.findIndex(m => m.id === id);
  return list[(i + 1) % list.length].id;
}
function freqLabel(t) {
  switch (t.freq) {
    case "daily": return "Chaque jour";
    case "every": return t.every_n === 7 ? "Chaque semaine" : t.every_n === 14 ? "Toutes les 2 semaines" : `Tous les ${t.every_n} jours`;
    case "weekly": {
      const d = (t.weekdays || []).slice().sort();
      if (!d.length || d.length === 7) return d.length === 7 ? "Chaque jour" : "Chaque semaine";
      const names = d.map(x => DAYS[x - 1]);
      return "Le " + (names.length > 1 ? names.slice(0, -1).join(", ") + " et " + names.at(-1) : names[0]);
    }
    case "monthly": return "Chaque mois";
    default: return "Une fois";
  }
}
async function doneTask(id, by = S.me) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  const d = today();
  const log = { task_id: t.id, member_id: by || null, title: t.title, effort: t.effort || 1, done_on: d, prev_due: t.next_due, prev_assignee: t.assignee || null, at: new Date().toISOString() };
  const nd = nextDue(t, d);
  const p = nd ? { next_due: nd } : { archived: true };
  if (nd && t.rotate && t.assignee) p.assignee = nextInTurn(t.assignee);
  const row = await add("log", log);
  if (!row) return;
  await patch("tasks", id, p);
  const nm = member(p.assignee);
  const msg = nd ? `C'est fait. Prochaine fois : ${dayLabel(nd).toLowerCase().replace(/\.$/, "")}${p.assignee && p.assignee !== t.assignee && nm ? ", au tour de " + nm.name : ""}.` : "C'est fait.";
  toast(msg, "Annuler", () => undoLog(row.id, t), null, "tasks");
}
async function undoLog(logId, snapshot) {
  const l = S.log.find(x => x.id === logId); if (!l) return;
  let t = S.tasks.find(x => x.id === l.task_id);
  if (!t && snapshot) { t = { ...snapshot }; S.tasks.push(t); }
  await remove("log", logId);
  if (t) await patch("tasks", t.id, { next_due: l.prev_due || t.next_due, assignee: l.prev_assignee, archived: false });
  else if (l.task_id && mode === "cloud") {
    const { data, error } = await sb.from("tasks").update({ archived: false, next_due: l.prev_due, assignee: l.prev_assignee }).eq("id", l.task_id).select().single();
    if (error) fail(error); else { S.tasks.push(data); saveLocal(); render(); }
  }
}
const live = () => S.tasks.filter(t => !t.archived);
const visibleFor = (t, m) => !m || t.assignee === m || !t.assignee;
/** Accueil tableau de bord : ne pas injecter les titres de tâches dans le HTML
 *  classique (FOUC iOS avant display:none). Cloud en ligne : attendre la liste
 *  validée, sans coller une copie locale périmée. Hors ligne : copie locale. */
function mzHomeDueForPaint() {
  if (typeof window.maisonneeHomePaint === "function") {
    try {
      if (!document.querySelector("main.view-home.ultimate-classic")) return [];
    } catch (e) { return []; }
  }
  if (mode === "cloud" && navigator.onLine !== false && !mzTasksHydrated) return [];
  const d = today();
  return live().filter(t => t.next_due <= d).sort((a, b) => a.next_due.localeCompare(b.next_due) || String(a.title || "").localeCompare(String(b.title || "")));
}
window.mzHomeDueForPaint = mzHomeDueForPaint;

/* ---------- events ---------- */
function recurrenceInfo(repeat) {
  const m = /^custom:(\d{1,3}):(days|weeks|months|years)$/.exec(repeat || "");
  return m ? { interval: Number(m[1]), unit: m[2] } : null;
}
function recurrenceDate(start, i, unit, interval) { return MaisonCal.recurrenceDate(start, i, unit, interval); }
function returnToTodayAgenda() {
  const d = today();
  view = "agenda"; LS.set("mz_view", "agenda");
  weekA = mondayOf(d); calSel = d; calMonth = d.slice(0, 7) + "-01";
  render(); window.scrollTo(0, 0);
}
const spanOf = e => Math.max(0, e.end_day && e.end_day > e.day ? diffDays(e.day, e.end_day) : 0);
function occurrences(from, to) {
  const out = [];
  // one entry per day covered: k = day index (0 = first day), n = number of days
  const push = (e, start) => { const n = spanOf(e) + 1; for (let k = 0; k < n; k++) { const d = addDays(start, k); if (d >= from && d <= to) out.push({ ...e, on: d, start_on: start, k, n }); } };
  for (const e of S.events) {
    const len = spanOf(e);
    if (e.repeat === "none" || !e.repeat) { if (e.day <= to && addDays(e.day, len) >= from) push(e, e.day); continue; }
    if (e.day > to) continue;
    const rule = MaisonCal.repeatRule(e.repeat);
    if (!rule) continue;
    for (let i = 0; i < 800; i++) {
      const d = recurrenceDate(e.day, i, rule.unit, rule.interval);
      if (d > to) break;
      if (addDays(d, len) >= from) push(e, d);
    }
  }
  // on a given day: what lasts the whole day first, then by time
  const t = o => o.n > 1 && o.k > 0 && o.k < o.n - 1 ? "" : o.n > 1 && o.k === o.n - 1 ? "" : String(o.start_time || "");
  return out.sort((a, b) => a.on.localeCompare(b.on) || t(a).localeCompare(t(b)));
}

/* ---------- meals and shopping ---------- */
const recipeOf = id => (S.recipes || DEMO_RECIPES).find(r => r.id === id) || null;
const mealAt = (day, slot) => S.meals.find(m => m.day === day && m.slot === slot) || null;
function mealName(m) { if (!m) return ""; if (m.recipe_id) { const r = recipeOf(m.recipe_id); if (r) return r.name; } return m.label || (m.recipe_id ? "Recette" : ""); }
/* null = carnet non chargé ; chaîne vide = réellement aucun repas pour ce créneau. */
function carnetMealName(day, slot) {
  const fromTable = mealName(mealAt(day, slot));
  if (!(S.hh && S.hh.carnet_user)) return fromTable;
  const plan = S.carnetPlan;
  if (!plan || plan.owner !== S.hh.carnet_user) return fromTable || null;
  const week = plan.weeks && plan.weeks[mondayOf(day)] || {};
  const meal = week[cap(DAYS[isoDay(day) - 1]) + "|" + slot];
  if (meal && meal.__removed) return "";
  if (meal) {
    if (meal.note) return String(meal.note);
    if (meal.left) return "Restes : " + String(meal.left);
    if (meal.id) {
      if (typeof mzDishName === "function") {
        const n = mzDishName(meal, plan.names, day, slot);
        if (n) return n;
      }
      const recipe = (S.recipes || []).find(r => r.legacy_id === meal.id || "c-" + r.id === meal.id || r.id === meal.id);
      const lab = String(meal.label || "").trim();
      const labOk = lab && lab !== meal.id;
      return recipe && recipe.name || (plan.names && plan.names[meal.id]) || (labOk ? lab : "") || fromTable || "Repas prévu";
    }
    if (meal.label) return String(meal.label);
  }
  return fromTable || "";
}
function fmtQty(q, u) {
  if (!q) return u && u !== "pièce" ? u : "";
  let n = q;
  if (u === "g" && q >= 1000) return (Math.round(q / 100) / 10).toString().replace(".", ",") + " kg";
  if (u === "cl" && q >= 100) return (Math.round(q / 10) / 10).toString().replace(".", ",") + " l";
  n = !u || u === "pièce" ? Math.max(1, Math.round(q * 2) / 2) : q >= 10 ? Math.round(q) : Math.round(q * 4) / 4;
  const s = String(n).replace(".", ",");
  return !u || u === "pièce" ? s : s + " " + u;
}
function guessAisle(name) {
  const n = name.toLowerCase();
  const map = [
    ["Fruits & légumes", /pomme|poire|banane|citron|orange|salade|tomate|carotte|oignon|ail|courgette|poireau|légume|fruit|champignon|avocat|patate|pomme de terre|herbe|persil|fraise|raisin|épinard|chou|concombre|poivron|aubergine/],
    ["Boulangerie", /pain|baguette|brioche|croissant|viennois/],
    ["Boucherie & poisson", /poulet|bœuf|boeuf|veau|porc|jambon|lardon|saucisse|viande|poisson|saumon|thon|cabillaud|crevette|dinde|steak/],
    ["Crémerie", /lait|beurre|crème|creme|yaourt|fromage|œuf|oeuf|emmental|parmesan|mozzarella|comté/],
    ["Surgelés", /surgel|glace|congel/],
    ["Boissons", /eau|jus|vin|bière|biere|soda|café|cafe|thé\b|the\b|sirop/],
    ["Hygiène & maison", /savon|shampo|dentifrice|papier|lessive|éponge|eponge|liquide vaisselle|sac poubelle|couche|mouchoir|gel douche|déo/],
    ["Épicerie", /pâte|pates|riz|farine|sucre|sel|poivre|huile|vinaigre|conserve|céréale|cereale|biscuit|chocolat|confiture|moutarde|sauce|épice|lentille|semoule/]
  ];
  for (const [a, re] of map) if (re.test(n)) return a;
  return "Divers";
}
async function menuToShopping(wk) {
  await loadRecipes();
  const people = S.hh.people || 4, src = "menu:" + wk, agg = new Map();
  for (let i = 0; i < 7; i++) {
    const d = addDays(wk, i);
    for (const slot of ["midi", "soir"]) {
      const m = mealAt(d, slot); const r = m && m.recipe_id ? mzRx(recipeOf(m.recipe_id)) : null;
      if (!r || !Array.isArray(r.ing)) continue;
      const k = people / (r.serves || 4);
      for (const g of r.ing) {
        if (!g || !g.n) continue;
        const key = g.n.toLowerCase().trim() + "|" + (g.u || "");
        const cur = agg.get(key) || { name: g.n.trim(), u: g.u || "", q: 0, aisle: g.r || guessAisle(g.n) };
        cur.q += (Number(g.q) || 0) * k; agg.set(key, cur);
      }
    }
  }
  if (!agg.size) { toast("Aucune recette dans le menu de cette semaine."); return; }
  const old = S.shop.filter(x => x.source === src && !x.done).map(x => x.id);
  await removeMany("shop", old);
  await addMany("shop", [...agg.values()].map(x => ({ name: x.name, qty: fmtQty(x.q, x.u), aisle: AISLES.includes(x.aisle) ? x.aisle : "Divers", done: false, source: src, added_by: S.me, created_at: new Date().toISOString() })));
  view = "courses"; render();
  toast(`${agg.size} ingrédients ajoutés aux courses.`, null, null, null, "courses");
}

/* ---------- messages ---------- */
const readKey = () => "mz_read_" + (S.hh ? S.hh.id : "");
function msgTime(iso) {
  if (typeof iso === "number" && Number.isFinite(iso) && iso > 1e11) return iso;
  const t = Date.parse(String(iso || ""));
  return Number.isFinite(t) ? t : 0;
}
function isOwnMsg(m) {
  if (!m) return false;
  if (S.me && m.member_id === S.me) return true;
  const mem = member(m.member_id);
  return !!(user && mem && mem.user_id === user.id);
}
function readCursor() {
  let best = msgTime(S.msgReadAt);
  const hid = S.hh && S.hh.id;
  const keys = hid ? ["mz_read_" + hid, "mz_read_", hid && S.me ? "mz_read_" + hid + "_" + S.me : ""] : ["mz_read_"];
  for (const k of keys) {
    if (!k) continue;
    const v = LS.get(k, 0);
    best = Math.max(best, typeof v === "number" ? (v > 1e11 ? v : msgTime(v)) : msgTime(v));
  }
  return best;
}
function persistReadCursor(t) {
  if (!t) return;
  S.msgReadAt = t;
  const hid = S.hh && S.hh.id;
  try { if (hid) localStorage.setItem("mz_read_" + hid, JSON.stringify(t)); } catch (e) {}
  try { if (hid && S.me) localStorage.setItem("mz_read_" + hid + "_" + S.me, JSON.stringify(t)); } catch (e) {}
  const patch = obj => { if (obj && typeof obj === "object") obj.msgReadAt = t; return obj; };
  try {
    const core = Object.assign({}, mzCoreSnapshot(), LS.get("mz_core", null) || {});
    localStorage.setItem("mz_core", JSON.stringify(patch(Object.assign(core, mzCoreSnapshot()))));
  } catch (e) {}
  try {
    const cache = LS.get("mz_cache", null);
    if (cache) localStorage.setItem("mz_cache", JSON.stringify(patch(cache)));
  } catch (e) {}
}
function setReadCursor(iso) {
  const t = msgTime(iso);
  if (!t || t < readCursor()) return false;
  persistReadCursor(t);
  return true;
}
function markMsgsRead() {
  const last = (S.msgs || []).reduce((a, m) => Math.max(a, msgTime(m.created_at)), 0);
  if (last) setReadCursor(last);
}
const unread = () => { const r = readCursor(); return (S.msgs || []).filter(m => !isOwnMsg(m) && msgTime(m.created_at) > r).length; };
function updateBadge() {
  if (typeof mzModuleEnabled === "function" && !mzModuleEnabled("messages")) return;
  const b = $("#msgBadge");
  if (view === "messages") markMsgsRead();
  if (!b) return;
  const n = unread();
  b.hidden = !n;
  b.textContent = n > 9 ? "9+" : n;
}
const timeHM = iso => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
function v2Notice() { return `<div class="empty"><strong>Encore une étape.</strong>Collez le script <b>supabase/migrations/0002_messages_positions.sql</b> dans Supabase (comme le premier), puis rouvrez l'appli.</div>`; }
function msgListHtml() {
  if (!S.msgs.length) return `<div class="empty"><strong>Aucun message pour l'instant.</strong>Ce que vous écrivez ici, tout le foyer le voit.</div>`;
  let out = "", lastDay = "", lastWho = null;
  for (const m of [...S.msgs].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const day = ymd(new Date(m.created_at));
    if (day !== lastDay) { out += `<p class="msg-day">${esc(dayLabel(day))}</p>`; lastDay = day; lastWho = null; }
    const mine = m.member_id === S.me, who = member(m.member_id), first = lastWho !== m.member_id;
    const whoStyle = !mine && who ? `style="--c:${esc(who.color)}"` : "";
    out += `<div class="msg ${mine ? "mine" : ""} ${first ? "first" : ""}">
      ${mine ? "" : first ? av(who, "sm") : `<span class="av-gap"></span>`}
      <div class="bubble" data-act="msgMenu" data-v="${m.id}" role="button" tabindex="0" aria-label="Message ${mine ? "envoyé" : "reçu"} à ${esc(timeHM(m.created_at))}, toucher pour supprimer" ${whoStyle}>
        ${!mine && first ? `<span class="from">${esc(who ? who.name : "Ancien membre")}</span>` : ""}<span class="txt">${esc(m.body)}</span><span class="at">${esc(timeHM(m.created_at))}</span></div></div>`;
    lastWho = m.member_id;
  }
  return out;
}
function renderMsgs() {
  const el = $("#msgList"); if (!el) return;
  el.innerHTML = msgListHtml();
  requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight));
  if (document.visibilityState === "visible") markMsgsRead();
  updateBadge();
}
function applyMsgEvent(payload) {
  if (!payload) return;
  if (payload.op === "del" && payload.id) S.msgs = (S.msgs || []).filter(x => x.id !== payload.id);
  else if (payload.op === "clear") S.msgs = [];
  else if (payload.row && payload.row.id) {
    const row = payload.row;
    const i = (S.msgs || []).findIndex(x => x.id === row.id);
    if (i >= 0) S.msgs[i] = row; else S.msgs.push(row);
  } else return;
  saveLocal();
  softRender();
}
function mzBroadcastMsg(payload) {
  if (!rtMsg || mode !== "cloud") return;
  if (typeof cmDiagOutboundSuspended === "function" && cmDiagOutboundSuspended()) return;
  try { rtMsg.send({ type: "broadcast", event: "chat", payload }); } catch (_) {}
}
function listenMsgs(hid) {
  if (typeof mzModuleEnabled === "function" && !mzModuleEnabled("messages")) return;
  if (rtMsg) { try { sb.removeChannel(rtMsg); } catch (_) {} rtMsg = null; }
  if (!sb || !hid || !S.v2) return;
  rtMsg = sb.channel("foyer-msg-" + hid, { config: { broadcast: { ack: false, self: false } } });
  rtMsg.on("broadcast", { event: "chat" }, ({ payload }) => applyMsgEvent(payload));
  rtMsg.on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: "household_id=eq." + hid }, p => {
    if (p.eventType === "DELETE") applyMsgEvent({ op: "del", id: p.old && p.old.id });
    else if (p.new) applyMsgEvent({ op: "upsert", row: p.new });
  });
  rtMsg.subscribe(status => {
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      setTimeout(() => { if (S.hh && S.hh.id === hid && mode === "cloud") listenMsgs(hid); }, 2500);
    }
  });
}
let mzMsgPollBusy = false, mzMsgPollTimer = null;
async function mzPollMsgs() {
  if (typeof mzModuleEnabled === "function" && !mzModuleEnabled("messages")) return;
  if (mzMsgPollBusy || mode !== "cloud" || !sb || !S.hh || !S.v2 || document.visibilityState !== "visible") return;
  mzMsgPollBusy = true;
  try {
    const { data, error } = await sb.from("messages").select("*").eq("household_id", S.hh.id).order("created_at", { ascending: false }).limit(300);
    if (error || !data) return;
    const next = data.slice().reverse();
    const sig = a => (a || []).map(x => x.id + ":" + (x.body || "")).join("|");
    if (sig(next) === sig(S.msgs)) return;
    S.msgs = next;
    saveLocal();
    softRender();
  } catch (e) { console.warn("Messages : synchro", e); }
  finally { mzMsgPollBusy = false; }
}
function mzStartMsgPoll() {
  clearInterval(mzMsgPollTimer);
  if (typeof mzModuleEnabled === "function" && !mzModuleEnabled("messages")) return;
  // 4 s seulement dans Messages ; ailleurs 20 s (le temps réel prévient déjà des nouveaux messages)
  let mzMsgTick = 0;
  mzMsgPollTimer = setInterval(() => { if (view === "messages" || ++mzMsgTick % 5 === 0) mzPollMsgs(); }, 4000);
}
async function sendMsg(body) {
  if (!S.me) { toast("Votre compte n'est relié à aucun membre de ce foyer."); return false; }
  const row = { id: uuid(), household_id: S.hh.id, member_id: S.me, body, created_at: new Date().toISOString() };
  S.msgs.push(row); saveLocal(); renderMsgs();
  if (mode === "cloud") {
    const { error } = await sb.from("messages").insert(row);
    if (error) { S.msgs = S.msgs.filter(x => x.id !== row.id); saveLocal(); renderMsgs(); fail(error); return false; }
    mzBroadcastMsg({ op: "upsert", row });
  }
  return true;
}

/* ---------- positions ---------- */
let map = null, mapMarkers = [], mapView = null, geoLast = 0;
const geoKey = () => "mz_geo_" + (S.hh ? S.hh.id : "");
const geoOn = () => !!LS.get(geoKey(), false);
const geoNatif = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); // appli native (natif.js)
function geoTick(force) {
  if (!S.hh || !S.me || !S.v2 || !geoOn() || !navigator.geolocation) return;
  if (!force && Date.now() - geoLast < 4 * 60 * 1000) return;
  geoLast = Date.now();
  navigator.geolocation.getCurrentPosition(
    async p => {
      const lat = +p.coords.latitude.toFixed(5), lng = +p.coords.longitude.toFixed(5);
      const row = { id: S.me, lat, lng, accuracy: Math.round(p.coords.accuracy), updated_at: new Date().toISOString() };
      if (S.v5 || mode === "demo") { const a = await addressOf(lat, lng); if (a) row.address = a; }
      upsert("locs", row);
    },
    err => {
      if (err.code === 1) { LS.set(geoKey(), false); softRender(); }
      if (force || err.code === 1) toast(err.code === 1 ? "Localisation refusée. Sur iPhone : Réglages › Confidentialité › Service de localisation › Sites Safari, puis « Lorsque l'app est active »." : "Position introuvable pour l'instant. Réessayez dans un moment.");
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}
setInterval(() => { if (document.visibilityState === "visible") geoTick(); }, 60 * 1000);
async function geoToggle(on) {
  LS.set(geoKey(), on);
  if (on) { geoLast = 0; geoTick(true); toast("Position partagée avec le foyer."); }
  else { if (S.locs.some(l => l.id === S.me)) await remove("locs", S.me); toast("Vous ne partagez plus votre position."); }
  render();
}
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 90) return "à l'instant";
  const m = Math.round(s / 60); if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24); return d === 1 ? "hier" : `il y a ${d} jours`;
}
function locListHtml() {
  return members().map(m => {
    const l = S.locs.find(x => x.id === m.id);
    return `<button class="row" ${l ? `data-act="locate" data-v="${m.id}"` : "disabled"}>${av(m, "lg")}<span class="main"><span class="t">${esc(m.name)}${m.id === S.me ? " (moi)" : ""}</span><span class="m">${l ? (l.address ? `<span class="addr">${esc(l.address)}</span><br>` : "") + "Vu " + esc(ago(l.updated_at)) : m.user_id || m.id === S.me ? "Ne partage pas sa position" : "Sans compte"}</span></span></button>`;
  }).join("");
}
// street address of a position (OpenStreetMap), looked up again only after a move of ~40 m
let addrCache = LS.get("mz_addr", null);
async function addressOf(lat, lng) {
  if (addrCache && Math.abs(addrCache.lat - lat) < 0.0004 && Math.abs(addrCache.lng - lng) < 0.0005) return addrCache.a;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=fr&lat=${lat}&lon=${lng}`, { headers: { Accept: "application/json" } });
    if (!r.ok) return addrCache ? addrCache.a : "";
    const j = await r.json(), a = j.address || {};
    const street = [a.house_number, a.road || a.pedestrian || a.footway || a.path || a.square || a.place].filter(Boolean).join(" ");
    const town = a.city || a.town || a.village || a.municipality || a.hamlet || "";
    const label = [street || a.amenity || a.building || a.neighbourhood || a.suburb, town].filter(Boolean).join(", ") || String(j.display_name || "").split(",").slice(0, 3).join(",");
    addrCache = { lat, lng, a: label }; LS.set("mz_addr", addrCache);
    return label;
  } catch (e) { return addrCache ? addrCache.a : ""; }
}
function refreshLocList() { const el = $("#locList"); if (el) el.innerHTML = locListHtml(); }
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((ok, ko) => {
    const c = document.createElement("link"); c.rel = "stylesheet"; c.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"; c.integrity = "sha256-tXCrvaljxgtN5LT/Syb5Mm9T+yzPFGH98JVcoJT7JTk="; c.crossOrigin = "anonymous"; document.head.appendChild(c);
    const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"; s.integrity = "sha256-XJrs/DDkVkUZ29zdzFOkGCJ9zHVo5hnpdi3c7HYJ7Uc="; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = ko; document.head.appendChild(s);
  });
}
async function mountMap() {
  if (!$("#map")) return;
  try { await loadLeaflet(); } catch (e) { const el = $("#map"); if (el) el.innerHTML = `<p class="muted" style="padding:16px">La carte ne se charge pas : vérifiez la connexion.</p>`; return; }
  const el = $("#map"); if (!el || map) return;
  map = L.map(el, { zoomControl: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  drawMarkers(true);
}
function drawMarkers(fit) {
  if (!map || !window.L) return;
  mapMarkers.forEach(m => m.remove()); mapMarkers = [];
  const pts = [];
  for (const l of S.locs) {
    const m = member(l.id); if (!m) continue;
    const icon = L.divIcon({ className: "pin", html: `<span class="av lg" style="--c:${esc(m.color)}">${esc(initial(m.name))}</span>`, iconSize: [44, 44], iconAnchor: [22, 22] });
    mapMarkers.push(L.marker([l.lat, l.lng], { icon, title: m.name }).addTo(map).bindPopup(`<strong>${esc(m.name)}</strong><br>${l.address ? esc(l.address) + "<br>" : ""}${esc(ago(l.updated_at))}`));
    pts.push([l.lat, l.lng]);
  }
  if (!fit) return;
  if (mapView) map.setView(mapView.c, mapView.z);
  else if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  else if (pts.length) map.setView(pts[0], 14);
  else map.setView([46.6, 2.4], 5);
}

/* ---------- toast ---------- */
// V9.1 — Notifications persistantes, validées explicitement, en file d'attente.
// L'action secondaire (« Voir », « Annuler »…) reste disponible jusqu'au choix.
const mzToastQueue = [];
let mzToastActive = false;
let mzToastFront = null;
let mzToastFrontItem = null;
let mzToastGen = 0;
let mzFrontWatch = null;
function mzShowNextToast() {
  const el = $("#toast");
  if (!el || mzToastActive || !mzToastQueue.length) return;
  const item = mzToastQueue.shift();
  mzToastActive = true;
  const gen = ++mzToastGen;
  // Le geste (Gardé, ingrédient…) redessine la fiche juste après l'avis.
  // On attend la fin de ce geste : showModal() de la fiche passerait sinon devant.
  setTimeout(() => { if (gen === mzToastGen && mzToastActive) mzPresentToast(item); }, 0);
}
function mzToastHtml(msg, label) {
  const message = String(msg || "");
  const error = /impossible|erreur|refus|introuvable|pas de connexion|échou|non enregistrée|n’a pas|n'a pas|autoris|expiré|forbidden|42501|unauthorized/i.test(message);
  const warning = !error && /attention|déjà|manquant|attente|vérifi|aligné/i.test(message);
  const success = !error && !warning && /ajouté|terminé|enregistré|activé|validé|acheté|supprimé|effectué|proposé|déplacé|retiré/i.test(message);
  const icon = error ? "⚠️" : warning ? "📝" : success ? "✅" : /course|article|ingrédient/i.test(message) ? "🛒" : "🔔";
  const title = error ? "Action impossible" : warning ? "À noter" : success ? "C’est fait !" : "Maisonnée";
  return {
    error, warning, success,
    course: Boolean(label && message.includes("article")),
    html: `<span class="mz-v9-icon" aria-hidden="true">${icon}</span><span class="mz-v9-copy"><strong>${title}</strong>${esc(message)}</span><span class="mz-v91-actions">${label ? `<button type="button" class="mz-v91-action">${esc(label)}</button>` : ""}<button type="button" class="mz-v91-ok">OK ✓</button></span>`
  };
}
function mzDismissToast(action, fn) {
  if (!mzToastActive) return;
  mzToastActive = false;
  mzToastGen++;
  const host = mzToastFront;
  mzToastFront = null;
  mzToastFrontItem = null;
  mzUnwatchFront();
  if (host) {
    try { if (host.open) host.close(); } catch (e) {}
    host.remove();
  }
  const page = $("#toast");
  if (page) page.hidden = true;
  if (action && typeof fn === "function") { try { fn(); } catch (e) { console.error(e); } }
  setTimeout(mzShowNextToast, 80);
}
function mzPresentToast(item) {
  const builtProbe = mzToastHtml(item.msg, item.label);
  const sheet = mzSheetDialog();
  if (sheet && builtProbe.error) { mzPresentFrontToast(item, sheet); return; }
  const host = $("#toast");
  if (!host) { mzToastActive = false; return; }
  if (host.parentElement !== document.body) document.body.appendChild(host);
  const built = mzToastHtml(item.msg, item.label);
  host.innerHTML = built.html;
  host.classList.add("toast", "mz-v9-toast");
  host.classList.toggle("mz-v9-error", built.error);
  host.classList.toggle("mz-v9-warning", built.warning);
  host.classList.toggle("mz-v9-success", built.success);
  host.classList.toggle("mz-course-alert", built.course);
  host.querySelector(".mz-v91-ok").addEventListener("click", () => mzDismissToast(false, item.fn));
  const action = host.querySelector(".mz-v91-action");
  if (action) action.addEventListener("click", () => mzDismissToast(true, item.fn));
  mzPlacePageToast(host, item.anchor);
  host.hidden = false;
}
// showModal() occupe le calque du navigateur : un bandeau dans la page, même avec un grand z-index, reste derrière.
// L'avis est donc sa propre fenêtre, ouverte après la fiche, collée au bouton qui vient d'être touché.
function mzSheetDialog() {
  return document.querySelector("dialog.sheet[open]") || [...document.querySelectorAll("dialog[open]")].find(d => !d.classList.contains("mz-toast-front")) || null;
}
function mzPresentFrontToast(item, sheet) {
  if (mzToastFront) { try { if (mzToastFront.open) mzToastFront.close(); } catch (e) {} mzToastFront.remove(); mzToastFront = null; }
  const host = document.createElement("dialog");
  host.className = "mz-toast-front";
  host.setAttribute("role", "status");
  host.setAttribute("aria-label", "Notification");
  const built = mzToastHtml(item.msg, item.label);
  host.innerHTML = built.html;
  host.classList.toggle("mz-v9-error", built.error);
  host.classList.toggle("mz-v9-warning", built.warning);
  host.classList.toggle("mz-v9-success", built.success);
  host.classList.toggle("mz-course-alert", built.course);
  document.body.appendChild(host);
  mzToastFront = host;
  mzToastFrontItem = item;
  host.querySelector(".mz-v91-ok").addEventListener("click", () => mzDismissToast(false, item.fn));
  const action = host.querySelector(".mz-v91-action");
  if (action) action.addEventListener("click", () => mzDismissToast(true, item.fn));
  host.addEventListener("cancel", e => { e.preventDefault(); mzDismissToast(false, item.fn); });
  const spot = mzFrontSpot(item, sheet);
  try { spot.scrollIntoView({block:"nearest", inline:"nearest"}); } catch (e) {}
  const page = $("#toast");
  if (page) page.hidden = true;
  mzPlaceFront(host, spot);
  try { host.showModal(); } catch (e) { mzMountSheetToast(host, sheet, item.anchor); return; }
  mzPlaceFront(host, spot);
  const ok = host.querySelector(".mz-v91-ok");
  if (ok) { try { ok.focus({preventScroll:true}); } catch (err) { ok.focus(); } }
  mzWatchFront();
  requestAnimationFrame(() => { if (mzToastFront === host) mzPlaceFront(host, mzFrontSpot(item, mzSheetDialog() || sheet)); });
}
function mzFrontSpot(item, sheet) {
  const anchor = item && item.anchor;
  if (anchor && anchor.isConnected && sheet.contains(anchor)) return mzToastSpot(anchor, sheet) || anchor;
  if (item && item.hint) {
    const again = sheet.querySelector(item.hint);
    if (again) return again;
  }
  return sheet.querySelector(".meal-status, .meal-quick-row, .btns, .field, .sheet-h") || sheet;
}
function mzPlaceFront(host, spot) {
  if (!host || !spot || !spot.getBoundingClientRect) return;
  const r = spot.getBoundingClientRect();
  const width = Math.min(410, Math.max(220, window.innerWidth - 24));
  host.style.position = "fixed";
  host.style.inset = "auto";
  host.style.margin = "0";
  host.style.height = "auto";
  host.style.maxHeight = "none";
  host.style.width = width + "px";
  host.style.right = "auto";
  host.style.bottom = "auto";
  const h = host.getBoundingClientRect().height || 96;
  let top = r.bottom + 8;
  if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 8);
  const left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12));
  host.style.top = Math.max(12, top) + "px";
  host.style.left = left + "px";
}
function mzMoveFront() {
  const host = mzToastFront;
  const item = mzToastFrontItem;
  if (!host || !item || !host.isConnected) return;
  const sheet = mzSheetDialog();
  if (!sheet) return;
  mzPlaceFront(host, mzFrontSpot(item, sheet));
}
function mzWatchFront() {
  mzUnwatchFront();
  const follow = () => mzMoveFront();
  mzFrontWatch = follow;
  const sheet = $("#sheet");
  const inn = $("#sheetIn");
  if (sheet) sheet.addEventListener("scroll", follow, {passive:true});
  if (inn) inn.addEventListener("scroll", follow, {passive:true});
  window.addEventListener("resize", follow);
}
function mzUnwatchFront() {
  if (!mzFrontWatch) return;
  const sheet = $("#sheet");
  const inn = $("#sheetIn");
  if (sheet) sheet.removeEventListener("scroll", mzFrontWatch);
  if (inn) inn.removeEventListener("scroll", mzFrontWatch);
  window.removeEventListener("resize", mzFrontWatch);
  mzFrontWatch = null;
}
function mzRaiseFrontToast() {
  const host = mzToastFront;
  if (!host || !host.isConnected || !mzToastActive) return;
  try {
    if (host.open) host.close();
    host.showModal();
  } catch (e) {}
  mzMoveFront();
}
function mzToastSpot(anchor, sheet) {
  if (!anchor || !anchor.isConnected || !sheet.contains(anchor)) return null;
  const quick = anchor.closest(".meal-quick-add");
  if (quick) return quick.querySelector(".meal-quick-row") || quick;
  return anchor.closest(".meal-status, .btns, .field") || anchor;
}
function mzMountSheetToast(host, sheet, anchor) {
  sheet.querySelectorAll(".mz-toast-in-sheet").forEach(n => { if (n !== host) n.remove(); });
  const spot = mzToastSpot(anchor, sheet);
  if (spot && spot.parentElement) {
    const sel = spot.matches(".meal-quick-row") ? ".meal-quick-row" : spot.matches(".meal-status") ? ".meal-status" : spot.matches(".meal-quick-add") ? ".meal-quick-add" : "";
    if (sel) host.dataset.spot = sel;
    spot.insertAdjacentElement("afterend", host);
  } else {
    delete host.dataset.spot;
    const inn = sheet.querySelector("#sheetIn");
    if (inn) sheet.insertBefore(host, inn);
    else sheet.prepend(host);
  }
  host.scrollIntoView({block:"nearest", inline:"nearest"});
}
function mzPlacePageToast(host, anchor) {
  if (anchor && anchor.isConnected && !anchor.closest("dialog")) {
    const r = anchor.getBoundingClientRect();
    const top = Math.max(8, Math.min(window.innerHeight - 96, r.bottom + 8));
    const left = Math.max(8, Math.min(window.innerWidth - 300, r.left));
    host.style.setProperty("--mz-near-top", top + "px");
    host.style.setProperty("--mz-near-left", left + "px");
    host.classList.add("mz-toast-near");
  } else {
    host.classList.remove("mz-toast-near");
    host.style.removeProperty("--mz-near-top");
    host.style.removeProperty("--mz-near-left");
  }
}
function mzToastHint(node) {
  if (!node || !node.closest) return "";
  if (node.closest(".meal-quick-row")) return ".meal-quick-row";
  if (node.closest(".meal-quick-add")) return ".meal-quick-add";
  if (node.closest(".meal-status")) return ".meal-status";
  if (node.closest(".btns")) return ".btns";
  if (node.closest(".field")) return ".field";
  return "";
}
const MZ_NOTICE_KEY = "mz_notice_choices";
function mzNoticeDefaults() {
  return { messages: true, reminders: true, digest: true, digest_at: "07:30", birthdays: true, shopping: true, agenda: true, animaux: true, confirm_agenda: true, confirm_courses: true, confirm_tasks: true, confirm_domotique: true };
}
function mzNoticePrefs() {
  try { return { ...mzNoticeDefaults(), ...JSON.parse(localStorage.getItem(MZ_NOTICE_KEY) || "{}") }; }
  catch (_) { return mzNoticeDefaults(); }
}
function mzNoticeSaveLocal(pr) {
  try { localStorage.setItem(MZ_NOTICE_KEY, JSON.stringify(pr)); } catch (_) {}
}
async function mzLoadNoticePrefs() {
  if (mode !== "cloud" || !user || !sb) return;
  try {
    const { data, error } = await sb.from("maison_push_prefs").select("prefs").eq("user_id", user.id).maybeSingle();
    if (!error && data && data.prefs) mzNoticeSaveLocal({ ...mzNoticeDefaults(), ...data.prefs });
  } catch (_) {}
}
const mzOwnWrites = new Map();
function mzMarkOwnWrite(id) {
  if (!id) return;
  mzOwnWrites.set(id, Date.now());
  setTimeout(() => { if (Date.now() - (mzOwnWrites.get(id) || 0) >= 4000) mzOwnWrites.delete(id); }, 5000);
}
function mzEventSig(e) {
  if (!e) return "";
  return [e.title, e.day, e.end_day, e.start_time, e.end_time, e.place, e.notes, e.repeat, ...(e.members || [])].join("|");
}
function mzNoticeAgenda(p) {
  if (mzNoticePrefs().agenda === false || screen !== "app") return;
  const id = (p.new && p.new.id) || (p.old && p.old.id);
  if (!id || (mzOwnWrites.has(id) && Date.now() - mzOwnWrites.get(id) < 5000)) return;
  const before = (S.events || []).find(x => x.id === id);
  let msg = "";
  if (p.eventType === "INSERT") msg = "Agenda : " + (p.new.title || "un événement") + " a été ajouté.";
  else if (p.eventType === "DELETE") msg = "Agenda : " + ((before && before.title) || "un événement") + " a été retiré.";
  else if (p.eventType === "UPDATE") {
    if (before && mzEventSig(before) === mzEventSig(p.new)) return;
    msg = "Agenda : " + ((p.new && p.new.title) || "un événement") + " a été modifié.";
  }
  if (msg) toast(msg);
}
function mzToastAllowed(kind, msg) {
  if (!kind) return true;
  const message = String(msg || "");
  if (/impossible|erreur|refus|introuvable|pas de connexion|échou|non enregistrée|n'a pas été enregistrée|n’a pas/i.test(message)) return true;
  const key = { agenda: "confirm_agenda", courses: "confirm_courses", tasks: "confirm_tasks", domotique: "confirm_domotique" }[kind];
  if (!key) return true;
  return mzNoticePrefs()[key] !== false;
}
function mzToastDrop(msg, kind) {
  if (kind === "tech" || kind === "sync") return true;
  const s = String(msg || "");
  if (kind !== "agenda" && /Agenda Google « [^»]+ » (mis à jour|déjà à jour)/i.test(s)) return true;
  if (/CHANNEL_ERROR|TIMED_OUT/i.test(s)) return true;
  return false;
}
function toast(msg, label, fn, anchor, kind) {
  const raw = String(msg || "");
  const layer = kind === "agenda" ? "google" : kind === "auth" ? "auth" : "";
  const alreadyFr = /[àâéèêëîïôùûçœ]|Carnet|Agenda|enregistr/i.test(raw) && raw.length > 24;
  const human = alreadyFr ? raw : (mzHumanError(raw, layer) || raw);
  if (mzToastDrop(human, kind) || mzToastDrop(msg, kind)) {
    try { console.warn("mz", msg); } catch (_) {}
    return;
  }
  if (!mzToastAllowed(kind, human)) return;
  msg = human;
  let node = anchor && anchor.nodeType === 1 ? anchor : null;
  const active = document.activeElement;
  if (!node && active && active.closest && active !== document.body) node = active;
  mzToastQueue.push({msg, label, fn, anchor: node, hint: mzToastHint(node)});
  mzShowNextToast();
}
document.querySelector("#sheet").addEventListener("close", () => {
  const stuck = document.querySelector("#sheet .mz-toast-in-sheet");
  if (!stuck) return;
  stuck.remove();
  mzToastActive = false;
  setTimeout(mzShowNextToast, 80);
});

// V10 : point central de présentation des confirmations modales.
// Un <dialog>.showModal() utilise la top layer native : il reste devant
// la fiche Repas, elle-même ouverte avec showModal(), sans z-index artificiel.
const mzWindowManager = {
  confirm(content, options = {}) {
    return new Promise(resolve => {
      const d = document.createElement('dialog');
      d.className = 'mz-v10-modal';
      d.setAttribute('aria-label', options.title || 'Confirmation');
      d.innerHTML = content;
      const prior = document.activeElement;
      let done = false;
      const finish = value => {
        if (done) return;
        done = true;
        if (d.open) d.close();
        d.remove();
        if (prior && prior.isConnected && typeof prior.focus === 'function') {
          try { prior.focus({preventScroll:true}); } catch (_) { prior.focus(); }
        }
        resolve(value);
      };
      d.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
      d.addEventListener('click', e => {
        const btn = e.target.closest('[data-choice]');
        if (btn) finish(btn.dataset.choice === 'cancel' ? null : btn.dataset.choice === 'restart');
      });
      document.body.appendChild(d);
      try { d.showModal(); }
      catch (err) { d.remove(); console.error('Impossible d’ouvrir la confirmation', err); resolve(null); return; }
      d.querySelector('[data-choice=keep]')?.focus({preventScroll:true});
    });
  }
};
// Fenêtre non destructive : le choix est retourné au moteur de courses inchangé.
function mzV9ChoiceCourses() {
  return mzWindowManager.confirm(`<section class="mz-v9-dialog" aria-labelledby="mz-v9-title"><div class="mz-v9-hero" aria-hidden="true">🛒🥕</div><h2 id="mz-v9-title">Des ingrédients ont déjà été achetés pour ce repas.</h2><p>Que souhaitez-vous faire pour cette nouvelle préparation ?</p><div class="mz-v9-choices"><button type="button" data-choice="keep">✅ Conserver les achats<small>Seules les quantités manquantes seront ajoutées.</small></button><button type="button" data-choice="restart">🔄 Recommencer les courses<small>Tous les ingrédients seront ajoutés comme non achetés.</small></button></div><button type="button" class="mz-v9-cancel" data-choice="cancel">Annuler</button></section>`, {title:'Recommencer les courses'});
}
function mzAskLeaveCart() {
  return new Promise(resolve => {
    const d = document.createElement("dialog");
    d.className = "mz-v10-modal";
    d.setAttribute("aria-label", "Repas encore dans les courses");
    d.innerHTML = `<section class="mz-v9-dialog" aria-labelledby="mz-term-title"><h2 id="mz-term-title">Ce repas est encore dans les courses.</h2><p>Le marquer terminé ne vide pas la liste tout seul.</p><div class="mz-v9-choices"><button type="button" data-choice="drop">Retirer ce qui n'est pas coché<small>Ce qui est déjà dans le caddie, ou partagé avec un autre repas, reste.</small></button><button type="button" data-choice="keep">Laisser la liste telle quelle<small>Le repas passe à Terminé. Les courses restent.</small></button></div><button type="button" class="mz-v9-cancel" data-choice="cancel">Annuler</button></section>`;
    const prior = document.activeElement;
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      if (d.open) d.close();
      d.remove();
      if (prior && prior.isConnected && typeof prior.focus === "function") {
        try { prior.focus({preventScroll:true}); } catch (_) { prior.focus(); }
      }
      resolve(value);
    };
    d.addEventListener("cancel", e => { e.preventDefault(); finish(null); });
    d.addEventListener("click", e => {
      const btn = e.target.closest("[data-choice]");
      if (!btn) return;
      finish(btn.dataset.choice === "cancel" ? null : btn.dataset.choice);
    });
    document.body.appendChild(d);
    try { d.showModal(); }
    catch (err) { d.remove(); console.error(err); resolve(null); }
  });
}


/* ---------- icons ---------- */
const I = {
  today: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>',
  tasks: '<svg viewBox="0 0 24 24"><circle cx="6" cy="7" r="2.2"/><path d="M11 7h9"/><circle cx="6" cy="17" r="2.2"/><path d="M11 17h9"/></svg>',
  agenda: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  repas: '<svg viewBox="0 0 24 24"><path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10"/><path d="M17 21V3c-2.2 1.2-3.5 3.6-3.5 7v4H17"/></svg>',
  courses: '<svg viewBox="0 0 24 24"><path d="M5.5 5h16l-1.4 8.5H7L5.5 5z"/><path d="M8 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/><path d="M3 5h2"/></svg>',
  foyer: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 14.6c2.4.2 4 1.9 4.5 4.9"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6.5a2 2 0 0 1 2-2h5l2.2 2.5H19a2 2 0 0 1 2 2v10.5H3z"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 16h6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5.5h16v11H9.5L5 20v-3.5H4z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.4"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M4 12 20 4l-4 16-4.5-6.5z"/><path d="m11.5 13.5 4-4"/></svg>'
};
const TABS = [["today", "Aujourd'hui", I.today], ["tasks", "Tâches", I.tasks], ["agenda", "Agenda", I.agenda], ["repas", "Repas", I.repas]];

/* ---------- render ---------- */
let mzLastRenderView = null;
function render() {
  // même écran redessiné : on garde la position de défilement (changement de vue : retour en haut géré ailleurs)
  const keepY = (mzLastRenderView === view && screen === "app") ? (window.scrollY || 0) : null;
  mzLastRenderView = view;
  const r = renderCore();
  if (keepY) { window.scrollTo(0, keepY); requestAnimationFrame(() => window.scrollTo(0, keepY)); }
  return r;
}
function renderCore() {
  pending = false;
  const app = $("#app");
  if (screen === "loading") { app.innerHTML = `<div class="welcome wrap"><p class="muted">Chargement…</p></div>`; return; }
  if (screen === "welcome") return renderWelcome(app);
  if (screen === "auth") return renderAuth(app);
  if (screen === "setup") return renderSetup(app);
  if (typeof mzModuleEnabled === "function" && !mzModuleEnabled(view)) { view = "home"; LS.set("mz_view", "home"); }
  if (!VIEWS[view]) {
    if (view === "fidelite") {
      app.innerHTML = `<div class="wrap"><p class="muted" style="margin-top:24px">Les cartes de fidélité ne sont pas chargées. Rechargez la page.</p></div>`;
      return;
    }
    view = "home";
  }
  const staleBanner = (typeof mzCloudFirst !== "undefined" && mzCloudFirst && mzCloudFirst.banner) ? mzCloudFirst.banner() : "";
  const cloudBanner = (typeof mzCloudFoyer !== "undefined" && mzCloudFoyer.bannerHtml) ? mzCloudFoyer.bannerHtml() : "";
  const fab = { home: ["Ajouter", "quickAdd"], tasks: ["Tâche", "newTask"], anniv: ["Anniversaire", "newBday"], budget: ["Dépense", "newExp"], docs: ["Document", "newDoc"], edt: ["Créneau", "newSlot"], galerie: ["Photos", "pickPhotos"] }[view];
  if (map) { mapView = { c: map.getCenter(), z: map.getZoom() }; map.remove(); map = null; }
  const mod = modOf(view), isHome = view === "home";
  const avatars = `<button class="stack" data-act="go" data-v="foyer" aria-label="Ma famille">${members().slice(0, 4).map(m => av(m)).join("")}</button>`;
  const head = isHome
    ? `<button class="hh-name" data-act="go" data-v="foyer">${esc(S.hh ? S.hh.name : "")}</button><span class="inline" style="gap:2px"><button class="icon-btn plain" data-act="go" data-v="carte" aria-label="Localisation">${I.pin}</button>${avatars}${mzBellHtml()}</span>`
    : `<span class="inline" style="gap:6px;min-width:0"><button class="icon-btn plain back" data-act="go" data-v="${view === "explore" ? "home" : mod && homePins().includes(view) ? "home" : "explore"}" aria-label="Retour">${I.left}</button>${mod ? mi(view, "sm") : ""}<h1 class="title">${esc(mod ? mod.t : view === "explore" ? "Explorer" : "")}</h1></span>${view === "explore" ? "" : `${avatars}${mzBellHtml()}`}`;
  app.innerHTML = `
    <header class="top"><div class="wrap">${head}</div></header>
    <main class="wrap view-${view}" id="main">${staleBanner}${cloudBanner}${mzAuthNeedsLogin && navigator.onLine !== false ? `<div class="card" role="status" style="margin-top:12px"><div class="inline" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span>Sans réseau fiable : tes courses et tes cartes restent disponibles. Tu pourras te reconnecter en sortant du magasin.</span><button class="btn" type="button" data-act="auth" data-v="login">Se reconnecter</button></div></div>` : ""}${(() => { try { return VIEWS[view](); } catch (e) { console.warn("Écran", view, e); try { view = "home"; return VIEWS.home(); } catch (_) { return `<p class="muted">Réouverture en cours…</p>`; } } })()}</main>
    ${view === "agenda" || (view === "docs" && S.v3) || (view === "galerie" && S.v4) ? `<div class="cal-create" id="calCreate">
      <div class="cal-create-options" id="calCreateOptions" role="group" aria-label="${view === "docs" ? "Ajouter un dossier ou un document" : view === "galerie" ? "Ajouter des photos ou un album" : "Choisir le type de création"}" hidden>
        ${view === "docs" ? `
          <button type="button" class="cal-create-option" data-act="newFolder"><span class="cal-create-label">Dossier</span><span class="cal-create-icon" aria-hidden="true">${I.folder}</span></button>
          <button type="button" class="cal-create-option" data-act="newDoc"><span class="cal-create-label">Document</span><span class="cal-create-icon" aria-hidden="true">${I.file}</span></button>` : view === "galerie" ? `
          <button type="button" class="cal-create-option" data-act="pickPhotos"><span class="cal-create-label">Photos</span><span class="cal-create-icon" aria-hidden="true">${I.galerie || I.file}</span></button>
          <button type="button" class="cal-create-option" data-act="newPhAlbum"><span class="cal-create-label">Album</span><span class="cal-create-icon" aria-hidden="true">${I.folder}</span></button>` : `
          <button type="button" class="cal-create-option" data-act="newAppointment"><span class="cal-create-label">Rendez-vous</span><span class="cal-create-icon" aria-hidden="true">${I.today}</span></button>
          <button type="button" class="cal-create-option" data-act="newEvent"><span class="cal-create-label">Événement</span><span class="cal-create-icon" aria-hidden="true">${I.agenda}</span></button>
          <button type="button" class="cal-create-option" data-act="calCreateTask"><span class="cal-create-label">Tâche</span><span class="cal-create-icon" aria-hidden="true">${I.tasks}</span></button>`}
      </div>
      <button type="button" class="fab cal-create-fab mz-round-btn mz-round-btn--md" id="calCreateButton" data-act="calCreateToggle" aria-label="${view === "docs" ? "Ajouter dans Documents" : view === "galerie" ? "Ajouter dans la galerie" : "Créer dans l'agenda"}" aria-controls="calCreateOptions" aria-expanded="false">${I.plus}</button>
    </div>` : fab && view !== "galerie" ? `<button type="button" class="fab mz-round-btn mz-round-btn--md" data-act="${fab[1]}" aria-label="${esc(fab[0] === "Ajouter" ? "Ajouter" : "Créer : " + fab[0])}">${I.plus}</button>` : ""}
    <nav class="pill pill--main" aria-label="Navigation">
      <button data-act="go" data-v="home" ${isHome ? 'aria-current="page"' : ""}>${I.home}<span>Accueil</span></button>
      <button data-act="go" data-v="repas" ${view === "repas" ? 'aria-current="page"' : ""}>${I.repas}<span>Repas</span></button>
      <button data-act="go" data-v="courses" ${view === "courses" ? 'aria-current="page"' : ""}>${I.courses}<span>Courses</span></button>
      <button data-act="go" data-v="explore" ${view === "explore" ? 'aria-current="page"' : ""}>${I.grid}<span>Explorer</span></button>
    </nav>`;
  if (view === "carte") mountMap();
  if (typeof afterRender === "function") afterRender();
  if (view === "home" && typeof window.maisonneeHomePaint === "function") {
    window.maisonneeHomePaint();
  }
  updateBadge();
  if (document.body.classList.contains("maison-sheet-open")) syncSheetChrome();
}

function whoFilter() {
  if (S.members.length < 2) return "";
  return `<div class="who" role="group" aria-label="Afficher pour">
    <button class="plain" data-act="who" data-v="" aria-pressed="${!who}">Tout le monde</button>
    ${members().map(m => `<button data-act="who" data-v="${m.id}" aria-pressed="${who === m.id}">${av(m, "sm")}${esc(m.name)}${m.id === S.me ? " (moi)" : ""}</button>`).join("")}
  </div>`;
}

function taskRow(t, opts = {}) {
  const m = member(t.assignee), late = t.next_due < today();
  const bits = [];
  if (opts.when) bits.push(late ? `<span class="late">${esc(dayLabel(t.next_due))}</span>` : esc(dayLabel(t.next_due)));
  else if (late) bits.push(`<span class="late">En retard depuis ${esc(dayLabel(t.next_due).toLowerCase())}</span>`);
  if (t.due_time) bits.push("à " + esc(hm(t.due_time)));
  if (t.deadline_on) bits.push("limite " + esc(fmtShort(t.deadline_on)));
  bits.push(esc(t.room));
  bits.push(esc(freqLabel(t)) + (t.rotate ? " · chacun son tour" : ""));
  return `<div class="row">
    <button class="check ${m ? "" : "any"}" style="${m ? `--c:${esc(m.color)}` : ""}" data-act="done" data-v="${t.id}" aria-label="Marquer « ${esc(t.title)} » comme fait">${I.tick}</button>
    <button class="open" data-act="editTask" data-v="${t.id}"><span class="t">${esc(t.title)}</span><span class="m">${bits.join(" · ")}</span></button>
    ${m ? av(m, "sm") : ""}
  </div>`;
}

const VIEWS = {
  today() {
    const d = today();
    const due = live().filter(t => t.next_due <= d && visibleFor(t, who)).sort((a, b) => a.next_due.localeCompare(b.next_due) || a.title.localeCompare(b.title));
    const done = S.log.filter(l => l.done_on === d && (!who || l.member_id === who)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const total = due.length + done.length;
    const ribbon = total ? `<div class="ribbon" aria-hidden="true">${done.map(l => { const m = member(l.member_id); return `<i class="done" style="background:${m ? esc(m.color) : "var(--muted)"}"></i>`; }).join("")}${due.map(() => "<i></i>").join("")}</div>
      <p class="ribbon-cap">${done.length} sur ${total} ${total > 1 ? "tâches faites" : "tâche faite"}${done.length === total ? ". Tout est fait !" : ""}</p>` : `<p class="ribbon-cap">Aucune tâche prévue aujourd'hui.</p>`;
    const evs = occurrences(d, addDays(d, 1)).filter(e => !who || !e.members.length || e.members.includes(who));
    return `
      <h1 class="day">${esc(fmtLong(d))}</h1>
      ${ribbon}
      ${whoFilter()}
      <h2>À faire</h2>
      ${due.length ? `<div class="list">${due.map(t => taskRow(t)).join("")}</div>` :
        live().length ? `<div class="empty"><strong>Rien d'autre pour aujourd'hui.</strong>Les prochaines tâches sont dans l'onglet Tâches.</div>` :
        `<div class="empty"><strong>Pas encore de tâches.</strong>Ajoutez les tâches de la maison une fois : elles reviendront toutes seules au bon jour.<br><button class="btn primary" data-act="go" data-v="tasks">Ajouter des tâches</button></div>`}
      ${done.length ? `<h2>Fait aujourd'hui</h2><div class="list">${done.map(l => { const m = member(l.member_id); return `<div class="row is-done">
          <span class="check on" style="--c:${m ? esc(m.color) : "var(--muted)"}">${I.tick}</span>
          <span class="main"><span class="t">${esc(l.title)}</span><span class="m">par ${esc(m ? m.name : "quelqu'un")}</span></span>
          <button class="btn ghost small" data-act="undo" data-v="${l.id}">Annuler</button></div>`; }).join("")}</div>` : ""}
      <h2>Au menu</h2>
      <div class="list">${["midi", "soir"].map(s => { const m = mealAt(d, s), c = m && member(m.cook); return `<button class="slot" data-act="meal" data-day="${d}" data-slot="${s}"><b>${s === "midi" ? "Midi" : "Soir"}</b><span class="what ${m ? "" : "none"}">${m ? esc(mealName(m)) : "Rien de prévu"}</span>${c ? av(c, "sm") : ""}</button>`; }).join("")}</div>
      <h2>Agenda</h2>
      ${evs.length ? `<div class="list">${evs.map(e => eventRow(e, true)).join("")}</div>` : `<div class="empty"><strong>Rien aujourd'hui ni demain.</strong><button class="btn" data-act="newEvent">Ajouter un événement</button></div>`}`;
  },

  tasks() {
    const d = today(), list = live().filter(t => visibleFor(t, who)).sort((a, b) => a.next_due.localeCompare(b.next_due) || a.title.localeCompare(b.title));
    const wkEnd = addDays(mondayOf(d), 6);
    const groups = [
      ["En retard", t => t.next_due < d, "late"],
      ["Aujourd'hui", t => t.next_due === d],
      ["Demain", t => t.next_due === addDays(d, 1)],
      ["Cette semaine", t => t.next_due > addDays(d, 1) && t.next_due <= wkEnd],
      ["Plus tard", t => t.next_due > wkEnd && t.next_due > addDays(d, 1)]
    ];
    const since = addDays(d, -6), counts = new Map();
    for (const l of S.log) if (l.done_on >= since && l.member_id) { const c = counts.get(l.member_id) || { n: 0, e: 0 }; c.n++; c.e += l.effort || 1; counts.set(l.member_id, c); }
    const max = Math.max(1, ...[...counts.values()].map(c => c.e));
    const bal = S.members.length > 1 ? `<h2>Qui a fait quoi, ces 7 jours</h2>
      <div class="list"><div class="bal">${members().map(m => { const c = counts.get(m.id) || { n: 0, e: 0 }; return `${av(m, "sm")}<span class="bar" title="${esc(m.name)}"><i style="width:${Math.round(c.e / max * 100)}%;background:${esc(m.color)}"></i></span><span class="n">${c.n} ${c.n > 1 ? "tâches" : "tâche"}</span>`; }).join("")}</div></div>
      <p class="muted small" style="margin-top:8px">Les barres tiennent compte de la durée de chaque tâche (rapide, moyenne, longue).</p>` : "";
    if (!live().length) return `<div class="empty"><strong>Commencez par quelques classiques.</strong>Touchez une idée pour l'ajouter, ou créez la vôtre avec le bouton « Tâche ».
        <div class="chips" style="margin-top:12px">${TASK_IDEAS.map((x, i) => `<button class="chip" data-act="idea" data-v="${i}">${esc(x.title)}</button>`).join("")}</div></div>`;
    return `${whoFilter()}
      ${groups.map(([title, f, cls]) => { const g = list.filter(f); return g.length ? `<p class="group-h ${cls || ""}">${title}</p><div class="list">${g.map(t => taskRow(t, { when: title === "Cette semaine" || title === "Plus tard" })).join("")}</div>` : ""; }).join("")}
      ${!list.length ? `<div class="empty" style="margin-top:16px"><strong>Rien pour cette personne.</strong>Choisissez « Tout le monde » pour voir toutes les tâches.</div>` : ""}
      ${bal}`;
  },

  agenda() {
    const from = weekA, to = addDays(weekA, 6), occ = occurrences(from, to), d = today();
    const head = `<div class="weeknav"><button class="icon-btn mz-round-btn mz-round-btn--sm mz-round-btn--nav" data-act="weekA" data-v="-7" aria-label="Semaine précédente">${I.left}</button>
      <strong>${from === mondayOf(d) ? "Cette semaine" : "Semaine du " + fmtShort(from)}</strong>
      <button class="icon-btn mz-round-btn mz-round-btn--sm mz-round-btn--nav" data-act="weekA" data-v="7" aria-label="Semaine suivante">${I.right}</button></div>`;
    let body = "";
    for (let i = 0; i < 7; i++) {
      const day = addDays(from, i), evs = occ.filter(e => e.on === day);
      if (!evs.length && day !== d) continue;
      body += `<p class="group-h">${esc(dayLabel(day))}${day === d || diffDays(d, day) === 1 || diffDays(d, day) === -1 ? ` <span style="font-weight:400">· ${esc(fmtShort(day))}</span>` : ""}</p>
        ${evs.length ? `<div class="list">${evs.map(e => eventRow(e)).join("")}</div>` : `<p class="muted small" style="margin:0 4px">Rien de prévu.</p>`}`;
    }
    const later = occurrences(addDays(to, 1), addDays(to, 60)).slice(0, 5);
    return `<h1 class="day">Agenda</h1>${head}
      ${body || `<div class="empty" style="margin-top:14px"><strong>Semaine libre.</strong>Ajoutez rendez-vous, anniversaires, activités des enfants… tout le foyer les verra.</div>`}
      ${later.length ? `<h2>Ensuite</h2><div class="list">${later.map(e => eventRow(e, false, true)).join("")}</div>` : ""}`;
  },

  repas() {
    const tabs = `<div class="seg" role="group" aria-label="Repas"><button data-act="repasTab" data-v="menu" aria-pressed="${repasTab === "menu"}">Menu</button><button data-act="repasTab" data-v="shop" aria-pressed="${repasTab === "shop"}">Courses${S.shop.filter(x => !x.done).length ? ` (${S.shop.filter(x => !x.done).length})` : ""}</button></div>`;
    return `<h1 class="day">Repas</h1>${tabs}${repasTab === "menu" ? menuView() : shopView()}
      <p class="muted small" style="margin-top:26px">Import de recettes, cave à vins, photos : <a href="${CARNET_URL}" style="color:var(--accent);font-weight:700">ouvrir le Carnet de menus</a>.</p>`;
  },

  messages() {
    if (!S.v2) return v2Notice();
    const tools = S.msgs.length ? `<div class="inline msg-tools"><p class="muted small" style="margin:0">Touchez un message pour le supprimer pour tout le foyer.</p><button type="button" class="btn ghost danger" data-act="msgClear">Tout effacer</button></div>` : "";
    return `${tools}<div id="msgList" class="msgs" aria-live="polite"></div>`;
  },

  carte() {
    if (!S.v2) return v2Notice();
    return `<div id="map" class="map" role="img" aria-label="Carte des positions partagées"></div>
      <div class="card" style="margin-top:12px"><label class="switch" style="margin:0"><span><strong>Partager ma position</strong><br><span class="muted small">${geoOn() ? (geoNatif() ? "Mise à jour dès que vous vous déplacez de plus de 50 m, même appli fermée." : "Mise à jour à chaque ouverture de l'appli.") : "Seuls les membres du foyer la voient. Vous pouvez arrêter à tout moment."}</span></span><input type="checkbox" data-geo ${geoOn() ? "checked" : ""} ${S.me ? "" : "disabled"}></label></div>
      <div class="list" id="locList" style="margin-top:12px">${locListHtml()}</div>
      ${geoNatif() ? "" : `<p class="muted small" style="margin-top:10px">Sur iPhone, une appli web ne lit la position que lorsqu'elle est ouverte : la carte montre la dernière position connue.</p>`}`;
  },

  foyer() {
    const isDemo = mode === "demo";
    return `<div class="card inline" style="justify-content:space-between"><span><span class="muted small">Foyer</span><br><strong style="font-size:20px">${esc(S.hh.name)}</strong></span><button class="btn" data-act="renameHh">Renommer</button></div>
      <h2>Membres</h2>
      <div class="list">${members().map(m => `<button class="row" data-act="editMember" data-v="${m.id}">${av(m, "lg")}<span class="main"><span class="t">${esc(m.name)}${m.id === S.me ? " (moi)" : ""}</span><span class="m">${m.user_id || (isDemo && m.id === S.me) ? "A un compte" : "Sans compte"}</span></span></button>`).join("")}</div>
      <div class="btns"><button class="btn" data-act="newMember">Ajouter un membre sans compte</button></div>
      <p class="muted small" style="margin-top:8px">Pour les enfants ou toute personne sans téléphone : on peut leur attribuer des tâches et cocher pour eux.</p>
      <h2>Inviter quelqu'un</h2>
      <div class="card">
        ${isDemo ? `<p>En mode démo, tout reste sur ce téléphone. Pour partager avec votre famille, connectez-vous avec votre compte du Carnet de menus.</p><button class="btn primary" data-act="leaveDemo">Passer au vrai foyer</button>` :
        `<p class="muted small" style="margin:0">Code d'invitation</p><p class="code">${esc(S.hh.invite_code)}</p>
        <p class="small">La personne crée un compte (ou utilise celui du Carnet de menus), puis saisit ce code. Elle verra tout le foyer.</p>
        <div class="btns"><button class="btn primary" data-act="invite">Envoyer une invitation</button><button class="btn ghost" data-act="resetCode">Changer le code</button></div>`}
      </div>
      <h2>Repas</h2>
      <div class="card"><div class="inline" style="justify-content:space-between"><span><strong>Couverts par repas</strong><br><span class="muted small">pour calculer les quantités des courses</span></span>
        <span class="inline"><button class="icon-btn" data-act="people" data-v="-1" aria-label="Un couvert de moins">−</button><strong style="min-width:2ch;text-align:center;font:700 20px var(--display)">${S.hh.people || 4}</strong><button class="icon-btn" data-act="people" data-v="1" aria-label="Un couvert de plus">+</button></span></div></div>
      <h2>Compte</h2>
      <div class="card">
        ${isDemo ? `<p>Vous êtes en mode démo.</p><div class="btns"><button class="btn danger" data-act="resetDemo">Effacer la démo</button></div>` :
        `<p class="small" style="margin:0">Connecté avec <strong>${esc(user ? user.email : "")}</strong></p>
        <div class="btns"><button class="btn" data-act="logout">Se déconnecter</button><button class="btn ghost danger" data-act="leaveHh">Quitter le foyer</button></div>`}
      </div>`;
  }
};

function eventRow(e, withDay, withDate) {
  const ms = (e.members || []).map(member).filter(Boolean);
  const multi = (e.n || 1) > 1, first = !multi || e.k === 0, last = multi && e.k === e.n - 1;
  const when = multi && !first ? (last && e.end_time ? `<span class="ev-time">→ ${esc(hm(e.end_time))}</span>` : `<span class="ev-time allday">Journée</span>`)
    : e.start_time ? `<span class="ev-time">${esc(hm(e.start_time))}</span>` : `<span class="ev-time allday">Journée</span>`;
  const meta = [];
  if (withDay || withDate) meta.push(esc(withDate ? dayLabel(e.on) : (e.on === today() ? "Aujourd'hui" : "Demain")));
  if (multi && first) meta.push("jusqu'au " + esc(parse(addDays(e.on, e.n - 1)).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })) + (e.end_time ? " à " + esc(hm(e.end_time)) : ""));
  else if (multi && last) meta.push(`dernier jour · ${e.n}/${e.n}`);
  else if (multi) meta.push(`jour ${e.k + 1}/${e.n}`);
  else if (e.end_time && e.start_time) meta.push("jusqu'à " + esc(hm(e.end_time)));
  if (e.place) meta.push(esc(e.place));
  if (e.repeat && e.repeat !== "none") { const custom = recurrenceInfo(e.repeat); meta.push(esc(custom ? `tous les ${custom.interval} ${ {days:"jours",weeks:"semaines",months:"mois",years:"ans"}[custom.unit]}` : (REPEATS.find(r => r[0] === e.repeat) || [, ""])[1].toLowerCase())); }
  const on = Array.isArray(e.reminders) && e.reminders.length > 0;
  return `<div class="row ev-row"><button class="open" data-act="editEvent" data-v="${e.id}">${when}<span class="main"><span class="t">${esc(e.title)}</span>${meta.length ? `<span class="m">${meta.join(" · ")}</span>` : ""}</span><span class="stack" style="padding:0">${ms.slice(0, 3).map(m => av(m, "sm")).join("")}</span></button>
    <button class="bell-btn ${on ? "on" : ""}" data-act="remSheet" data-src="l" data-v="${e.id}" data-day="${e.on || e.day}" aria-label="${on ? "Voir ou changer les rappels" : "Ajouter un rappel"}">🔔</button></div>`;
}

function menuView() {
  const d = today();
  let out = `<div class="weeknav"><button class="icon-btn mz-round-btn mz-round-btn--sm mz-round-btn--nav" data-act="weekR" data-v="-7" aria-label="Semaine précédente">${I.left}</button>
    <strong>${weekR === mondayOf(d) ? "Cette semaine" : "Semaine du " + fmtShort(weekR)}</strong>
    <button class="icon-btn mz-round-btn mz-round-btn--sm mz-round-btn--nav" data-act="weekR" data-v="7" aria-label="Semaine suivante">${I.right}</button></div>`;
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekR, i);
    out += `<section class="day-card ${day === d ? "today" : ""}"><header><h3>${cap(DAYS[i])}<span>${esc(fmtShort(day))}</span></h3></header>
      ${["midi", "soir"].map(s => { const m = mealAt(day, s), c = m && member(m.cook); return `<button class="slot" data-act="meal" data-day="${day}" data-slot="${s}"><b>${s === "midi" ? "Midi" : "Soir"}</b><span class="what ${m ? "" : "none"}">${m ? esc(mealName(m)) : "Choisir"}</span>${c ? av(c, "sm") : ""}</button>`; }).join("")}
    </section>`;
  }
  const n = S.meals.filter(m => m.day >= weekR && m.day <= addDays(weekR, 6) && m.recipe_id).length;
  if (isLinked()) out += `<div class="card linkcard" style="margin-top:14px"><span>Menu synchronisé avec le Carnet de menus. Les ingrédients des repas validés arrivent seuls dans Courses.</span><a class="linkbtn" href="${CARNET_URL}">Ouvrir le Carnet</a></div>`;
  else out += `<div class="btns"><button class="btn primary block" data-act="toShop" ${n ? "" : "disabled"}>Ajouter les ingrédients aux courses</button></div>
    ${n ? "" : `<p class="muted small" style="margin-top:8px">Choisissez des recettes du livre pour que leurs ingrédients arrivent dans les courses.</p>`}`;
  return out;
}

function shopView() {
  const items = S.shop, todo = items.filter(x => !x.done), done = items.filter(x => x.done);
  const byAisle = AISLES.map(a => [a, todo.filter(x => x.aisle === a).sort((p, q) => p.name.localeCompare(q.name))]).filter(([, l]) => l.length);
  const item = x => `<button class="shop-item ${x.done ? "done" : ""}" data-act="shopToggle" data-v="${x.id}" data-mz-shop-name="${esc(String(x.name || "").trim().toLocaleLowerCase("fr"))}" aria-pressed="${!!x.done}"><span class="box">${I.tick}</span><span class="nm">${esc(x.name)}</span><span class="q">${esc(x.qty)}</span></button>`;
  const owner = isLinked() ? member((S.members.find(m => m.user_id === S.hh.carnet_user) || {}).id) : null;
  const clearable = done.filter(x => !String(x.source || "").startsWith("carnet:"));
  const catBlock = `<div class="btns mz-shop-catalogue-access" style="margin-top:8px"><button type="button" class="btn block mz-shop-cat-open" data-act="catOpen" data-v="fav">⭐ Catalogue et favoris</button></div>`;
  return `${isLinked() ? `<div class="card linkcard"><span>Synchronisée avec le Carnet de menus${owner ? " de " + esc(owner.name) : ""}.</span><a class="linkbtn" href="${CARNET_URL}">Ouvrir le Carnet</a></div>` : ""}
    <div class="mz-shop-inlineadd"><label class="mz-shop-label" for="shopIn">Saisir un article</label>
    <form data-form="shopAdd" class="inline" style="margin-top:0" autocomplete="off">
      <input class="input" id="shopIn" name="name" aria-label="Article à ajouter" placeholder="Ajouter : lait, piles, pain…" enterkeyhint="done">
      <button class="btn ink" type="submit">Ajouter</button></form>
    ${catBlock}</div>
    ${!items.length ? `<div class="empty" style="margin-top:16px"><strong>La liste est vide.</strong>Ajoutez des articles ci-dessus, ou envoyez les ingrédients du menu depuis l'onglet Menu.</div>` : ""}
    ${byAisle.map(([a, l]) => `<p class="group-h">${esc(a)}</p><div class="list">${l.map(item).join("")}</div>`).join("")}
    ${!todo.length && items.length ? `<div class="empty" style="margin-top:16px"><strong>Tout est dans le panier.</strong></div>` : ""}
    ${done.length ? `<p class="group-h">Dans le panier</p><div class="list">${done.map(item).join("")}</div>
      ${clearable.length ? `<div class="btns"><button class="btn" data-act="shopClear">Retirer les ${clearable.length} articles cochés</button></div>` : ""}
      ${isLinked() && clearable.length < done.length ? `<p class="muted small" style="margin-top:8px">Les ingrédients des repas quittent la liste quand les courses sont terminées dans le Carnet.</p>` : ""}` : ""}`;
}

/* ---------- welcome, auth, setup ---------- */
function renderWelcome(app) {
  const join = LS.get("mz_join", null);
  app.innerHTML = `<div class="welcome wrap">
    <div class="dots" aria-hidden="true">${COLORS.slice(0, 5).map(c => `<i style="background:${c}"></i>`).join("")}</div>
    <h1>Maisonnée</h1>
    <p class="lead">${join ? `Vous êtes invité·e à rejoindre un foyer (code <strong>${esc(join)}</strong>). Connectez-vous ou créez un compte pour entrer.` : "Les tâches, l'agenda et les repas de la maison, partagés entre vous."}</p>
    <div class="btns" style="flex-direction:column">
      <button class="btn primary block" data-act="auth" data-v="login">Se connecter</button>
      <button class="btn block" data-act="auth" data-v="signup">Créer un compte</button>
      ${join ? "" : `<button class="btn ghost block" data-act="demo">Essayer sans compte</button>`}
    </div>
    <p class="muted small" style="margin-top:16px">Même compte que le Carnet de menus.</p>
  </div>`;
}
function renderAuth(app) {
  const up = authMode === "signup";
  app.innerHTML = `<div class="welcome wrap" style="justify-content:flex-start">
    <button class="linkbtn" data-act="back">Retour</button>
    <h1 style="font-size:42px;margin-top:22px">${up ? "Créer un compte" : "Se connecter"}</h1>
    <form data-form="auth" autocomplete="on">
      ${up ? `<label class="field"><span class="label">Votre prénom</span><input class="input" name="pseudo" required minlength="2" maxlength="40" autocomplete="given-name"></label>` : ""}
      <label class="field"><span class="label">E-mail</span><input class="input" name="email" type="email" required autocomplete="email"></label>
      <label class="field"><span class="label">Mot de passe</span><input class="input" name="password" type="password" required minlength="6" autocomplete="${up ? "new-password" : "current-password"}"></label>
      ${authErr ? `<p class="err" role="alert">${esc(authErr)}</p>` : ""}
      <div class="btns"><button class="btn primary block" type="submit">${up ? "Créer le compte" : "Se connecter"}</button></div>
    </form>
    <p class="small" style="margin-top:14px">${up ? `Déjà un compte ? <button class="linkbtn" data-act="auth" data-v="login">Se connecter</button>` : `Pas encore de compte ? <button class="linkbtn" data-act="auth" data-v="signup">En créer un</button>`}</p>
  </div>`;
}
async function previewJoin(code) {
  joinPreview = null;
  const { data, error } = await sb.rpc("household_preview", { p_code: code });
  if (!error && data && data.length) joinPreview = { code, name: data[0].household_name, free: data.filter(r => r.member_id && !r.has_account) };
  else setupErr = error ? "" : "Ce code ne correspond à aucun foyer.";
}
function renderSetup(app) {
  const join = LS.get("mz_join", "") || "";
  const name = (user && user.user_metadata && user.user_metadata.pseudo) || "";
  app.innerHTML = `<div class="welcome wrap" style="justify-content:flex-start">
    <h1 style="font-size:42px">Votre foyer</h1>
    ${setupErr ? `<p class="err" role="alert">${esc(setupErr)}</p>` : ""}
    ${joinPreview ? `<div class="card" style="margin-top:12px">
      <h3>Rejoindre « ${esc(joinPreview.name)} »</h3>
      <form data-form="join">
        <input type="hidden" name="code" value="${esc(joinPreview.code)}">
        ${joinPreview.free.length ? `<div class="field"><span class="label">Vous êtes déjà dans la liste ?</span><div class="chips">${joinPreview.free.map(m => `<label class="chip"><input type="radio" name="member" value="${m.member_id}"> ${esc(m.member_name)}</label>`).join("")}<label class="chip"><input type="radio" name="member" value="" checked> Non, je suis nouveau</label></div></div>` : ""}
        <label class="field"><span class="label">Votre prénom</span><input class="input" name="display" value="${esc(name)}" required maxlength="40"></label>
        <div class="btns"><button class="btn primary block" type="submit">Rejoindre le foyer</button><button class="btn ghost block" type="button" data-act="cancelJoin">Ce n'est pas le bon foyer</button></div>
      </form></div>` : `
    <div class="card" style="margin-top:12px"><h3>Créer un foyer</h3>
      <form data-form="create">
        <label class="field"><span class="label">Nom du foyer</span><input class="input" name="name" placeholder="Ex. Chez nous, Famille Martin" required maxlength="60"></label>
        <label class="field"><span class="label">Votre prénom</span><input class="input" name="display" value="${esc(name)}" required maxlength="40"></label>
        <div class="btns"><button class="btn primary block" type="submit">Créer le foyer</button></div>
      </form></div>
    <div class="card" style="margin-top:14px"><h3>Rejoindre un foyer</h3>
      <form data-form="lookup" class="inline" style="margin-top:12px">
        <input class="input" name="code" value="${esc(join)}" placeholder="Code à 6 caractères" required maxlength="6" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.12em">
        <button class="btn ink" type="submit">Continuer</button></form></div>`}
    <p class="small" style="margin-top:18px"><button class="linkbtn" data-act="logout">Se déconnecter</button></p>
  </div>`;
}

/* ---------- sheets ---------- */
let sheetCtx = null;
let sheetPageScroll = null;
function syncSheetChrome() {
  const open = document.body.classList.contains("maison-sheet-open");
  const app = document.getElementById("app");
  if (!app) return;
  if (open) {
    app.setAttribute("aria-hidden", "true");
    try { app.inert = true; } catch (_) {}
  } else {
    app.removeAttribute("aria-hidden");
    try { app.inert = false; } catch (_) {}
  }
}
function layoutSheetStage() {
  const si = $("#sheetIn");
  if (!si) return;
  for (const form of si.querySelectorAll("form")) {
    const stick = [...form.children].find(el => el.classList && el.classList.contains("sheet-sticky"));
    const scroll = document.createElement("div");
    scroll.className = "sheet-scroll";
    for (const child of [...form.childNodes]) {
      if (child === stick) break;
      scroll.appendChild(child);
    }
    if (scroll.childNodes.length) form.insertBefore(scroll, form.firstChild);
    form.classList.add("sheet-form");
  }
  const directStick = [...si.children].find(el => el.classList && el.classList.contains("sheet-sticky"));
  if (directStick) {
    const scroll = document.createElement("div");
    scroll.className = "sheet-scroll";
    for (const child of [...si.children]) {
      if (child === directStick) break;
      if (child.classList.contains("sheet-top") || child.classList.contains("sheet-form") || child.classList.contains("sheet-scroll")) continue;
      scroll.appendChild(child);
    }
    if (scroll.childNodes.length) si.insertBefore(scroll, directStick);
  } else if (![...si.children].some(el => el.classList.contains("sheet-scroll") || el.classList.contains("sheet-form"))) {
    const scroll = document.createElement("div");
    scroll.className = "sheet-scroll";
    for (const child of [...si.children]) {
      if (child.classList.contains("sheet-top")) continue;
      scroll.appendChild(child);
    }
    if (scroll.childNodes.length) si.appendChild(scroll);
  }
  si.classList.add("sheet-stage");
}
function lockSheetBackground() {
  if (sheetPageScroll !== null) return;
  sheetPageScroll = window.scrollY || window.pageYOffset || 0;
  window.mzSheetReturnY = sheetPageScroll;
  document.body.style.position = "fixed";
  document.body.style.top = `-${sheetPageScroll}px`;
  document.body.style.left = "0";
  document.body.style.right = "0";
  document.body.style.width = "100%";
  document.body.style.maxWidth = "100%";
  document.documentElement.style.overflowX = "clip";
  document.body.classList.add("maison-sheet-open");
  syncSheetChrome();
}
function mzRestoreSheetPageY(y) {
  const top = y == null ? window.mzSheetReturnY : y;
  if (top == null) return;
  const go = () => window.scrollTo(0, top);
  go();
  requestAnimationFrame(go);
  setTimeout(go, 50);
}
function unlockSheetBackground() {
  if (sheetPageScroll === null) return;
  const y = sheetPageScroll;
  sheetPageScroll = null;
  document.body.style.position = "";
  document.body.style.top = "";
  document.body.style.left = "";
  document.body.style.right = "";
  document.body.style.width = "";
  document.body.style.maxWidth = "";
  document.documentElement.style.overflowX = "";
  document.body.classList.remove("maison-sheet-open");
  syncSheetChrome();
  mzRestoreSheetPageY(y);
}
function openSheet(title, body, ctx = {}) {
  const d = $("#sheet");
  const live = d.querySelector(".mz-toast-in-sheet");
  const spotSel = live && live.dataset.spot;
  if (live) live.remove();
  const wasOpen = d.open;
  sheetCtx = ctx;
  $("#sheetIn").innerHTML = `<div class="sheet-top"><div class="grab" aria-hidden="true"></div><div class="sheet-h"><h2 id="sheetTitle">${esc(title)}</h2><button type="button" class="sheet-close-x mz-round-btn mz-round-btn--sm mz-round-btn--close" data-act="closeSheet" aria-label="Fermer">${I.close}</button></div></div>${body}`;
  layoutSheetStage();
  if (live && mzToastActive) {
    const again = spotSel && d.querySelector(spotSel);
    if (again) again.insertAdjacentElement("afterend", live);
    else d.insertBefore(live, $("#sheetIn"));
  }
  const raised = !wasOpen;
  const compact = !!ctx.compact;
  const fullScreen = !!ctx.fullScreen;
  d.classList.toggle("sheet-compact", compact);
  d.classList.toggle("sheet-full", fullScreen);
  d.classList.toggle("sheet-snap-top", !fullScreen && !compact && !!(ctx.snapTop || wasOpen));
  resetSheetViewport(d);
  if (raised) { lockSheetBackground(); d.showModal(); }
  if (raised) mzRaiseFrontToast();
  if (!(ctx && ctx.keepScroll)) scrollSheetToTop(d);
  // Do not focus an input when opening: iOS must keep the keyboard closed.
  if (document.activeElement?.matches?.("input, textarea, select")) document.activeElement.blur();
}
function resetSheetDrag() {
  const d = $("#sheet");
  if (!d) return;
  d.classList.remove("sheet-dragging", "sheet-dismissing");
  d.style.removeProperty("transform");
  d.style.removeProperty("transition");
}
function resetSheetViewport(d) {
  if (!d) return;
  d.classList.remove("maison-keyboard");
  d.style.removeProperty("top");
  d.style.removeProperty("height");
  d.style.removeProperty("max-height");
  resetSheetDrag();
}
function scrollSheetToTop(d) {
  const si = $("#sheetIn");
  const scrolls = si ? si.querySelectorAll(".sheet-scroll") : [];
  d.scrollTop = 0;
  if (si) si.scrollTop = 0;
  scrolls.forEach(el => { el.scrollTop = 0; });
  requestAnimationFrame(() => {
    d.scrollTop = 0;
    if (si) si.scrollTop = 0;
    scrolls.forEach(el => { el.scrollTop = 0; });
  });
}
function sheetDismissClose() {
  const btn = $("#sheetIn")?.querySelector(".sheet-top [data-act='closeSheet']");
  if (btn) btn.click();
  else closeSheet();
}
function mzSheetAlert(text) {
  const si = $("#sheetIn");
  if (!si) return;
  let el = si.querySelector(".mz-sheet-alert");
  if (!el) {
    el = document.createElement("p");
    el.className = "err mz-sheet-alert";
    el.setAttribute("role", "alert");
    const host = si.querySelector(".sheet-scroll") || si.querySelector("form") || si;
    host.insertBefore(el, host.firstChild);
  }
  el.textContent = String(text || "");
}
function closeSheet() {
  try { if (typeof mzDismissToast === "function") mzDismissToast(false); } catch (_) {}
  const d = $("#sheet");
  const y = sheetPageScroll != null ? sheetPageScroll : window.mzSheetReturnY;
  if (d && d.open) d.close();
  unlockSheetBackground();
  if (view === "courses") mzRestoreSheetPageY(y);
}
$("#sheet").addEventListener("close", () => {
  const d = $("#sheet");
  const y = sheetPageScroll != null ? sheetPageScroll : window.mzSheetReturnY;
  resetSheetViewport(d);
  d.classList.remove("sheet-snap-top", "sheet-full", "sheet-compact");
  unlockSheetBackground();
  sheetCtx = null;
  if (pending || view === "repas") {
    if (view === "courses") mzKeepCoursesScroll(() => render());
    else render();
  }
  if (view === "courses") mzRestoreSheetPageY(y);
  window.mzSheetReturnY = null;
  if (typeof rAfterMoveReveal === "function") rAfterMoveReveal();
});
// A tap on non-interactive space inside any sheet dismisses the iPhone keyboard.
$("#sheet").addEventListener("pointerdown", e => {
  if (!document.activeElement?.matches?.("input, textarea, select, [contenteditable=true]")) return;
  if (e.target.closest("input, textarea, select, button, label, [contenteditable=true], a, [role=button]")) return;
  document.activeElement.blur();
});
$("#sheet").addEventListener("click", e => { if (e.target === $("#sheet")) closeSheet(); });

const SHEET_DISMISS_PX = 80;
let sheetDrag = null;
function sheetDragEnd(finish) {
  if (!sheetDrag) return;
  const d = $("#sheet");
  const drag = sheetDrag;
  sheetDrag = null;
  try { d.releasePointerCapture(drag.pid); } catch (_) {}
  if (!finish || !drag.active) {
    resetSheetDrag();
    return;
  }
  if (drag.dy >= SHEET_DISMISS_PX) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { resetSheetDrag(); sheetDismissClose(); return; }
    d.classList.add("sheet-dismissing");
    d.style.transition = "transform .22s ease";
    d.style.transform = `translateY(${Math.min(window.innerHeight, d.offsetHeight + 48)}px)`;
    setTimeout(() => { resetSheetDrag(); sheetDismissClose(); }, 230);
    return;
  }
  d.classList.remove("sheet-dragging");
  d.style.transition = "transform .2s ease";
  d.style.transform = "";
  setTimeout(resetSheetDrag, 220);
}
$("#sheet").addEventListener("pointerdown", e => {
  const d = $("#sheet");
  if (!d.open || d.classList.contains("maison-keyboard") || sheetDrag) return;
  if (!e.target.closest(".sheet-top") || e.target.closest("button, a, input, textarea, select, label")) return;
  sheetDrag = { y0: e.clientY, x0: e.clientX, dy: 0, active: false, pid: e.pointerId };
  try { d.setPointerCapture(e.pointerId); } catch (_) {}
});
$("#sheet").addEventListener("pointermove", e => {
  if (!sheetDrag || e.pointerId !== sheetDrag.pid) return;
  const d = $("#sheet");
  const dy = Math.max(0, e.clientY - sheetDrag.y0);
  const dx = e.clientX - sheetDrag.x0;
  if (!sheetDrag.active) {
    if (dy < 8 && Math.abs(dx) > Math.abs(dy) + 4) { sheetDragEnd(false); return; }
    if (dy < 10) return;
    sheetDrag.active = true;
  }
  sheetDrag.dy = dy;
  d.classList.add("sheet-dragging");
  d.style.transform = `translateY(${dy}px)`;
  e.preventDefault();
}, { passive: false });
$("#sheet").addEventListener("pointerup", e => { if (sheetDrag && e.pointerId === sheetDrag.pid) sheetDragEnd(true); });
$("#sheet").addEventListener("pointercancel", e => { if (sheetDrag && e.pointerId === sheetDrag.pid) sheetDragEnd(false); });

const chipsHtml = (name, opts, cur, multi) => `<div class="chips" role="group">${opts.map(([v, l, pre]) => `<button type="button" class="chip" data-chip="${name}" data-v="${esc(v)}" ${multi ? "data-multi" : ""} aria-pressed="${multi ? (cur || []).map(String).includes(String(v)) : String(cur) === String(v)}">${pre || ""}${esc(l)}</button>`).join("")}</div>`;
const chipVal = (form, name) => { const b = form.querySelector(`[data-chip="${name}"][aria-pressed="true"]`); return b ? b.dataset.v : null; };
const chipVals = (form, name) => [...form.querySelectorAll(`[data-chip="${name}"][aria-pressed="true"]`)].map(b => b.dataset.v);
const memberOpts = () => members().map(m => [m.id, m.name, av(m, "sm")]);

function taskSheet(t, day, opts = {}) {
  const gTask = opts.googleTask || null;
  const isNew = !t && !gTask;
  const dest = gTask ? "google" : "local";
  t = t || { title: gTask?.title || "", room: "Divers", assignee: "", rotate: false, freq: day ? "once" : "weekly", every_n: 7, weekdays: [isoDay(day || today())], next_due: gTask ? (gTasksDay(gTask) || day || today()) : (day || today()), effort: 1, due_time: null, deadline_on: null, notes: gTask?.notes || "" };
  openSheet(isNew ? "Nouvelle tâche" : "Tâche", `
    <form data-form="task">
      ${isNew && (day || view === "agenda") ? `<label class="field"><span class="label">Destination</span><select class="input" name="task_destination"><option value="local">Maisonnée · tâche familiale</option><option value="google">Google Tasks · compte Google</option></select></label>` : `<input type="hidden" name="task_destination" value="${dest}">`}
      <label class="field"><span class="label">Quoi</span><input class="input" name="title" value="${esc(t.title)}" required maxlength="80" ${isNew ? "autofocus" : ""} placeholder="Ex. Sortir les poubelles"></label>
      <label class="field"><span class="label">Date prévue</span><input class="input" name="next_due" type="date" value="${esc(t.next_due)}" required></label>
      <div data-task-local>
      <label class="field"><span class="label">Heure (facultative)</span><input class="input" name="due_time" type="time" value="${esc(String(t.due_time || "").slice(0,5))}"></label>
      <label class="field"><span class="label">Échéance (facultative)</span><input class="input" name="deadline_on" type="date" value="${esc(t.deadline_on || "")}"></label>
      <div class="field"><span class="label">Qui</span>${chipsHtml("assignee", [["", "N'importe qui", av(null, "sm")], ...memberOpts()], t.assignee || "")}</div>
      <label class="switch"><span><strong>Chacun son tour</strong><br><span class="muted small">la tâche passe au membre suivant à chaque fois</span></span><input type="checkbox" name="rotate" ${t.rotate ? "checked" : ""}></label>
      <div class="field"><span class="label">Quand</span>${chipsHtml("freq", FREQS, t.freq)}</div>
      <div class="field" data-show="weekly"><span class="label">Quels jours</span>${chipsHtml("weekdays", DAYS_SHORT.map((d, i) => [i + 1, d]), t.weekdays, true)}</div>
      <label class="field" data-show="every"><span class="label">Tous les combien de jours</span><input class="input" name="every_n" type="number" inputmode="numeric" min="1" max="365" value="${t.every_n || 7}"></label>
      <div class="field"><span class="label">Pièce</span>${chipsHtml("room", ROOMS.map(r => [r, r]), t.room)}</div>
      <div class="field"><span class="label">Durée</span>${chipsHtml("effort", EFFORT, t.effort)}</div>
      </div>
      <div data-task-google hidden>
        <label class="field"><span class="label">Liste Google Tasks</span><select class="input" name="google_list" data-selected="${esc(gTask?.listId || "")}" ${gTask ? "disabled" : ""}><option value="">Chargement…</option></select></label>
        <p class="muted small" id="gTaskInfo">Google Tasks : son API ne gère pas l'heure, la répétition ni les rappels. Ces réglages restent dans l'application Google.</p>
        <button type="button" class="btn ghost" data-act="gTasksAuthorize">Autoriser ou reconnecter Google Tasks</button>
      </div>
      <label class="field"><span class="label">Note / description</span><textarea class="input" name="notes" maxlength="${dest === "google" ? 8192 : 500}" placeholder="Facultatif">${esc(t.notes)}</textarea></label>
      ${isNew || gTask ? "" : `<div class="field"><span class="label">C'est fait par…</span><div class="chips">${members().map(m => `<button type="button" class="chip" data-act="doneBy" data-v="${t.id}" data-m="${m.id}">${av(m, "sm")}${esc(m.name)}</button>`).join("")}</div></div>`}
      <div class="sheet-sticky btns" style="margin-top:0">
        <button class="btn primary" type="submit" style="flex:1">Enregistrer</button>
        ${gTask ? `<button class="btn danger" type="button" data-act="gTaskRemove" data-v="${esc(gTask.id)}" data-list="${esc(gTask.listId)}">Supprimer</button>` : isNew ? "" : `<button class="btn danger" type="button" data-act="delTask" data-v="${t.id}">Supprimer</button>`}
      </div>
    </form>`, { id: gTask ? null : isNew ? null : t.id, gTask });
  syncShow();
  if (gTask) gTasksSheetFill();
}
function syncTaskDestination(f) {
  if (!f || f.dataset.form !== "task") return;
  const google = f.elements.task_destination?.value === "google";
  f.querySelectorAll("[data-task-local]").forEach(el => { el.hidden = google; });
  f.querySelectorAll("[data-task-google]").forEach(el => { el.hidden = !google; });
  f.querySelectorAll("[data-show]").forEach(el => { el.hidden = google || el.dataset.show !== chipVal(f, "freq"); });
  if (f.elements.notes) f.elements.notes.maxLength = google ? 8192 : 500;
  if (google) { if (!GTASKS.enabled) gTasksStart(); gTasksSheetFill(); }
}
function syncShow() {
  const f = $("#sheetIn form"); if (!f) return;
  syncTaskDestination(f);
  const freq = chipVal(f, "freq");
  f.querySelectorAll("[data-show]").forEach(el => { el.hidden = el.dataset.show !== freq; });
  const allDay = f.querySelector("[name=allday]");
  if (allDay) f.querySelectorAll("[data-times]").forEach(el => { el.hidden = allDay.checked; });
}

/* Rendez-vous : délais en minutes, enregistrés dans events.reminders (JSONB). */
const REMINDER_DEFAULT_KEY = "mz_appointment_reminder_defaults";
const reminderDefaults = () => {
  const stored = LS.get(REMINDER_DEFAULT_KEY, [1440, 30]);
  return Array.isArray(stored) ? stored.filter(n => Number.isInteger(n) && n >= 0 && n <= 525600) : [1440, 30];
};
function reminderRows(values) {
  return values.map((minutes) => {
    const unit = minutes % 1440 === 0 && minutes >= 1440 ? 1440 : minutes % 60 === 0 && minutes >= 60 ? 60 : 1;
    return `<div class="reminder-row" style="margin:10px 0;padding:8px 0;border-top:1px solid var(--line)">
      <div class="inline" style="gap:8px;align-items:center">
        <input class="input" aria-label="Durée du rappel" type="number" min="0" max="40320" step="1" value="${minutes / unit}" style="min-width:64px;flex:1" data-reminder-value>
        <select class="input" aria-label="Unité du rappel" data-reminder-unit style="flex:1.3"><option value="1" ${unit === 1 ? "selected" : ""}>minutes avant</option><option value="60" ${unit === 60 ? "selected" : ""}>heures avant</option><option value="1440" ${unit === 1440 ? "selected" : ""}>jours avant</option></select>
        <button class="btn ghost" type="button" data-act="removeReminder" aria-label="Supprimer ce rappel">✕</button>
      </div>
      <label class="inline" style="gap:8px;margin-top:6px;align-items:center"><span class="small muted" style="flex:none">🔔 Le</span><input class="input" type="datetime-local" data-reminder-at aria-label="Date et heure du rappel" style="flex:1"></label>
    </div>`;
  }).join("");
}
// start of the event in the form (an all-day event is reminded from 9 h in Maisonnée, from midnight in Google)
function remStart(form) {
  const day = form.querySelector('[name="day"]')?.value; if (!day) return null;
  const allday = form.querySelector('[name="allday"]')?.checked || !form.querySelector('[name="start"]')?.value;
  const t = allday ? (form.querySelector("[data-rem-allday]")?.dataset.remAllday || "09:00") : form.querySelector('[name="start"]').value;
  return new Date(`${day}T${t}:00`);
}
const remLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const remWhen = d => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" }) + " à " + pad(d.getHours()) + " h " + pad(d.getMinutes());
const remDelay = m => m === 0 ? "à l'heure" : m % 1440 === 0 ? `${m / 1440} jour${m / 1440 > 1 ? "s" : ""} avant` : m % 60 === 0 ? `${m / 60} h avant` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} avant` : `${m} min avant`;
// what is planned with the choice ticked now: « mardi 28 oct. à 13 h 30 (30 min avant) »
function remPlanned(form) {
  const mode = form.querySelector('[name="reminder_mode"]:checked')?.value || "none";
  const st = remStart(form), box = form.querySelector("[data-rem-google]");
  let mins = mode === "none" ? [] : mode === "default" ? reminderDefaults() : mode === "google" ? JSON.parse(box ? box.dataset.remGoogle || "[]" : "[]") : (appointmentReminderValues(form) || []);
  mins = [...new Set(mins)].sort((x, y) => y - x);
  return { mode, st, mins };
}
function remRefresh(form, from) {
  if (!form) return;
  const st = remStart(form);
  // each custom row: delay ⇄ exact moment
  for (const r of form.querySelectorAll(".reminder-row")) {
    const at = r.querySelector("[data-reminder-at]"), val = r.querySelector("[data-reminder-value]"), un = r.querySelector("[data-reminder-unit]");
    if (!st) continue;
    if (from === at) {
      const d = at.value ? new Date(at.value) : null; if (!d) continue;
      let m = Math.max(0, Math.round((st - d) / 60000)); m = Math.min(m, 40320);
      const unit = m % 1440 === 0 && m >= 1440 ? 1440 : m % 60 === 0 && m >= 60 ? 60 : 1;
      val.value = m / unit; un.value = String(unit);
    } else {
      const m = Number(val.value) * Number(un.value);
      if (Number.isFinite(m)) at.value = remLocal(new Date(st.getTime() - m * 60000));
    }
  }
  const out = form.querySelector("#remPlanned"); if (!out) return;
  const { mins } = remPlanned(form);
  out.innerHTML = !st ? "" : mins.length
    ? `🔔 <strong>Rappel${mins.length > 1 ? "s" : ""} prévu${mins.length > 1 ? "s" : ""} :</strong><br>${mins.map(m => `${esc(remWhen(new Date(st.getTime() - m * 60000)))} <span class="muted">(${esc(remDelay(m))})</span>`).join("<br>")}`
    : `<span class="muted">🔕 Aucun rappel prévu.</span>`;
}
// the reminders box, in the full window of an event and in the small « Rappels » window (bell)
function remBoxHtml(e, g, isAppointment, googleDefaults) {
  const R = e.reminders, mode0 = g && e.gDefault ? "google" : Array.isArray(R) ? (R.length ? "custom" : "none") : isAppointment ? "default" : "none";
  const rows = Array.isArray(R) && R.length ? R : g && e.gDefault && googleDefaults && googleDefaults.length ? googleDefaults : reminderDefaults();
  const opt = (v, t) => `<label class="field" style="display:flex;flex-direction:row;gap:8px;align-items:center;margin:6px 0"><input type="radio" name="reminder_mode" value="${v}" ${mode0 === v ? "checked" : ""}> ${t}</label>`;
  return `<div class="field" style="padding:12px;border:1px solid var(--border, #d9e0e7);border-radius:12px" data-appt="${isAppointment ? 1 : 0}" data-rem-allday="${g ? "00:00" : "09:00"}" data-rem-google='${esc(JSON.stringify(googleDefaults || []))}'>
      <span class="label">Rappels${isAppointment ? " du rendez-vous" : ""}</span>
      <p class="small" id="remPlanned" style="margin:4px 0 10px;line-height:1.5"></p>
      ${g ? opt("google", "Rappels habituels de Google Agenda") : ""}${opt("none", "Aucun rappel")}${opt("default", "Mes rappels par défaut")}${opt("custom", "Choisir les rappels (délai ou heure exacte)")}
      <div id="appointmentReminderList" hidden>
        <div id="appointmentReminderRows">${reminderRows(rows)}</div>
        <button class="btn ghost" type="button" data-act="addReminder">+ Ajouter un rappel</button>
        <label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" name="save_reminder_defaults"> Enregistrer ces délais comme rappels par défaut</label>
        <p class="muted small">Changez le délai ou directement le jour et l'heure du rappel (4 semaines avant au plus).${g ? " Google Agenda envoie ces rappels sur les téléphones où il est installé." : ""}</p>
      </div>
    </div>`;
}
document.addEventListener("input", e => { const f = e.target.closest && e.target.closest("form"); if (f && f.querySelector("#remPlanned")) remRefresh(f, e.target.matches("[data-reminder-at]") ? e.target : null); });
document.addEventListener("change", e => { const f = e.target.closest && e.target.closest("form"); if (f && f.querySelector("#remPlanned")) remRefresh(f, e.target.matches("[data-reminder-at]") ? e.target : null); });
function appointmentReminderValues(form) {
  const rows = [...form.querySelectorAll(".reminder-row")];
  const values = rows.map(r => {
    const value = Number(r.querySelector("[data-reminder-value]").value);
    const unit = Number(r.querySelector("[data-reminder-unit]").value);
    return Number.isInteger(value) && value >= 0 && Number.isInteger(value * unit) && value * unit <= 40320 ? value * unit : NaN;
  });
  return values.every(Number.isFinite) ? [...new Set(values)] : null;
}
function reminderVisibility(form) {
  const box = form.querySelector("#appointmentReminderList");
  if (box) box.hidden = form.querySelector('[name="reminder_mode"]:checked')?.value !== "custom";
}
const gCalDefaults = cal => ((typeof G !== "undefined" && G.list.find(c => c.id === cal)) || {}).defRem || [];
/* Couleurs Google par personne : la couleur d'un rendez-vous dit pour quel enfant il est */
const G_COLORS = [["1", "Lavande", "#a4bdfc"], ["2", "Sauge", "#7ae7bf"], ["3", "Raisin", "#dbadff"], ["4", "Flamant", "#ff887c"], ["5", "Banane", "#fbd75b"], ["6", "Mandarine", "#ffb878"], ["7", "Paon", "#46d6db"], ["8", "Graphite", "#e1e1e1"], ["9", "Myrtille", "#5484ed"], ["10", "Basilic", "#51b749"], ["11", "Tomate", "#dc2127"]];
// who each colour stands for, shared by the household (falls back to this phone if the column is missing)
const gColorNames = () => (S.hh && S.hh.google_colors) || LS.get("mz_gcolor_names", {});
const gColorHex = id => (typeof G !== "undefined" && G.palette && G.palette[id]) || (G_COLORS.find(c => c[0] === id) || [])[2] || "";
const gColorLabel = id => gColorNames()[id] || (G_COLORS.find(c => c[0] === id) || [, ""])[1];
function gColorChooser(current = "") {
  const names = gColorNames(), named = G_COLORS.filter(([id]) => names[id]), rest = G_COLORS.filter(([id]) => !names[id]);
  const chip = ([id, n]) => `<button type="button" class="chip" data-chip="gcolor" data-v="${id}" aria-pressed="${current === id}"><span class="cat-dot" style="--c:${esc(gColorHex(id))}"></span>${esc(names[id] || n)}</button>`;
  // every colour is shown at once (the folding « Autres couleurs » list did not open on iPhone)
  return `<div class="field" id="gColorBox" hidden><span class="label">Pour qui (couleur dans Google)</span>
    <div class="chips" role="group"><button type="button" class="chip" data-chip="gcolor" data-v="" aria-pressed="${!current}">Couleur de l'agenda</button>${named.map(chip).join("")}${rest.map(chip).join("")}</div>
    ${named.length ? "" : `<p class="muted small" style="margin:6px 0 0">Astuce : dans Ma famille › Agenda Google › « Couleurs des enfants », donnez un prénom à chaque couleur.</p>`}</div>`;
}
function syncGColorBox(form) {
  const box = form && form.querySelector("#gColorBox"), sel = form && form.querySelector('[name="google_destination"]');
  if (box && sel) box.hidden = sel.value === "local";
}
// default calendar for new appointments: the one chosen in Ma famille, otherwise the family's « Agendas »
function defaultDest() {
  const all = (typeof G !== "undefined" ? G.list : []) || [], ok = c => c && (c.accessRole === "owner" || c.accessRole === "writer");
  const chosen = LS.get("mz_default_dest", null);
  if (chosen === "local") return "local";
  if (chosen && ok(all.find(c => c.id === chosen))) return chosen;
  const fam = all.find(c => ok(c) && /^agendas?$/i.test(String(c.name).trim()));
  return fam ? fam.id : "local";
}
function googleDestinationOptions() {
  // every Google calendar is listed; the ones this account may only read are shown greyed out, with the reason
  const all = (typeof G !== "undefined" && G.connected ? G.list : []);
  const canWrite = c => c.accessRole === "owner" || c.accessRole === "writer";
  const preferred = G.connected ? defaultDest() : "local";
  const ro = all.filter(c => !canWrite(c));
  const label = preferred === "local" ? "Maisonnée (agenda familial)" : (all.find(c => c.id === preferred) || {}).name;
  return `<p class="small" id="destLine" style="margin:14px 0 0">Enregistré dans <strong>${esc(label)}</strong>${all.some(canWrite) ? ` · <button type="button" class="linkbtn small" data-act="destChange">Changer</button>` : ""}</p>
    <div id="destBox" hidden><label class="field"><span class="label">Enregistrer dans</span><select class="input" name="google_destination"><option value="local">Maisonnée (agenda familial)</option>${all.map(c => `<option value="${esc(c.id)}" ${canWrite(c) ? (preferred === c.id ? "selected" : "") : "disabled"}>${esc(c.name)}${canWrite(c) ? "" : " (lecture seule)"}</option>`).join("")}</select></label>
    ${ro.length ? `<p class="muted small" style="margin:6px 0 0">${ro.map(c => esc(c.name)).join(", ")} : ${ro.length > 1 ? "agendas partagés" : "agenda partagé"} avec vous en lecture seule. Pour y ajouter des rendez-vous, son propriétaire doit vous donner le droit « Apporter des modifications aux événements » dans Google Agenda.</p>` : ""}</div>`;
}
// Erreurs visibles dans la fenêtre modale (un toast derrière <dialog> est invisible sur iOS).
function eventFormFeedback(form, message) {
  let box = form.querySelector("[data-event-feedback]");
  if (!box) {
    box = document.createElement("div");
    box.setAttribute("data-event-feedback", "");
    box.setAttribute("role", "alert");
    box.style.cssText = "padding:12px 14px;margin:12px 0;border:1px solid #ff9999;border-radius:12px;background:#4b1c30;color:#fff;font-weight:600;line-height:1.45";
    form.querySelector(".sheet-sticky")?.before(box);
  }
  box.textContent = message;
  box.scrollIntoView({block:"nearest",behavior:"smooth"});
}
function googleEventPayload(row) {
  const start = row.start_time ? `${row.day}T${row.start_time}:00` : null;
  // Google needs an end of the same kind as the start: without an end time, the appointment lasts one hour
  const plus1h = t => { const [h, m] = t.split(":").map(Number), x = Math.min(23 * 60 + 59, h * 60 + m + 60); return pad(Math.floor(x / 60)) + ":" + pad(x % 60); };
  const endTime = row.start_time ? (row.end_time && row.end_time > row.start_time ? row.end_time : plus1h(row.start_time)) : null;
  const lastDay = row.end_day && row.end_day > row.day ? row.end_day : row.day;
  // several days with times: the end time is on the last day (without one, the event ends at the same hour)
  const endT = row.start_time && lastDay !== row.day ? (row.end_time || row.start_time) : endTime;
  const end = endT ? `${lastDay}T${endT}:00` : null;
  const nextDay = addDays(lastDay, 1);
  const payload = { summary: row.title, location: row.place || "", description: row.notes || "", start: start ? {dateTime: start, timeZone: "Europe/Paris"} : {date: row.day}, end: end && start ? {dateTime: end, timeZone: "Europe/Paris"} : {date: nextDay} };
  if (row.repeat && row.repeat !== "none") {
    const custom = recurrenceInfo(row.repeat);
    const freq = custom ? {days:"DAILY",weeks:"WEEKLY",months:"MONTHLY",years:"YEARLY"}[custom.unit] : { weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" }[row.repeat];
    if (freq) payload.recurrence = [`RRULE:FREQ=${freq}${custom ? ";INTERVAL=" + custom.interval : ""}`];
  }
  if (row.colorId) payload.colorId = String(row.colorId);
  if (row.gDefault) payload.reminders = MaisonGoogleReminders.buildRemindersPayload(true);
  else if (Array.isArray(row.reminders)) payload.reminders = MaisonGoogleReminders.buildRemindersPayload(false, row.reminders);
  return payload;
}
function reminderToast(out, fallback) {
  if (out && out.summary) return out.summary;
  if (typeof MaisonGoogleReminders !== "undefined" && out && out.results) return MaisonGoogleReminders.summarizeReminderResults(out.results);
  return fallback;
}
async function saveGoogleReminders(calendarId, eventId, remindersBody) {
  if (typeof gServer === "function") {
    try {
      const out = await gServer("reminders", "POST", { calendarId, eventId, reminders: remindersBody });
      if (out && Array.isArray(out.results)) return out;
    } catch (err) {
      if (err && /schema_pending|Unauthorized/.test(String(err.message || ""))) throw err;
    }
  }
  if (typeof gEnsure !== "function" || !(await gEnsure())) throw new Error("Reconnecte ton compte Google dans Ma famille.");
  const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(calendarId) + "/events/" + encodeURIComponent(eventId), {
    method: "PATCH", headers: { Authorization: "Bearer " + G.tok.t, "Content-Type": "application/json" }, body: JSON.stringify({ reminders: remindersBody })
  });
  if (!r.ok) throw new Error(r.status === 403 ? "Google refuse : cet agenda est en lecture seule pour toi." : "Erreur Google (" + r.status + ")");
  const read = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(calendarId) + "/events/" + encodeURIComponent(eventId), {
    headers: { Authorization: "Bearer " + G.tok.t }
  });
  const event = read.ok ? await read.json().catch(() => ({})) : {};
  return { fallback: true, results: [{ name: "votre compte Google", ok: true, reminders: event.reminders || remindersBody }], summary: "Rappels enregistrés pour votre compte Google." };
}
async function saveGoogleEvent(calendarId, row) {
  if (typeof gEnsure !== "function" || !(await gEnsure())) throw new Error("Reconnecte ton compte Google dans Ma famille.");
  const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(calendarId) + "/events", {
    method:"POST", headers:{Authorization:"Bearer " + G.tok.t,"Content-Type":"application/json"}, body:JSON.stringify(googleEventPayload(row))
  });
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    if (response.status === 401) throw new Error("Session Google expirée. Reconnecte Google Agenda depuis Ma famille.");
    if (response.status === 403) {
      // which rights did Google really give? (the consent screen has one checkbox per right)
      let scopes = "";
      try { const ti = await (await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(G.tok.t))).json(); scopes = ti.scope || ""; } catch (_) {}
      if (scopes && !/auth\/calendar(\.events)?(\s|$)/.test(scopes))
        throw new Error("Google n'a donné à Maisonnée que le droit de LIRE ton agenda. Dans Ma famille › Agenda Google : Déconnecter, puis Connecter, et sur l'écran Google coche bien la case « Afficher et modifier les événements de tous vos agendas ».");
      if (scopes) throw new Error("Google refuse d'écrire dans cet agenda : tu n'as peut-être que le droit de le consulter. Choisis un autre agenda (par exemple ton agenda principal).");
      throw new Error("Google refuse la création de rendez-vous (403). Reconnecte Google Agenda avec l’autorisation de modifier les événements.");
    }
    throw new Error(info.error?.message || `Erreur Google (${response.status})`);
  }
  return response.json();
}
// bell: only the reminders of an event, ready to change
function remSheet(src, id, day) {
  let e, g = null, isAppt;
  if (src === "g") {
    const ev = (G.ev.items || []).find(x => x.id === id && x.day === day) || (G.ev.items || []).find(x => x.id === id); if (!ev || !ev.gs) return;
    e = gToForm(ev); const rm = ev.rem;
    if (!rm || rm.useDefault) e.gDefault = true; else e.reminders = (rm.overrides || []).map(o => o.minutes);
    g = { cal: ev.cal, id: ev.id }; isAppt = !!e.start_time;
  } else { e = S.events.find(x => x.id === id); if (!e) return; e = { ...e, day: day || e.day }; isAppt = e.kind === "appointment"; }
  openSheet("Rappels", `<form data-form="remOnly">
      <p style="margin:6px 0 0"><strong>${esc(e.title)}</strong><br><span class="muted small">${esc(dayLabel(e.day))}${e.start_time ? " · " + esc(hm(e.start_time)) : " · toute la journée"}</span></p>
      <input type="hidden" name="day" value="${esc(e.day)}"><input type="hidden" name="start" value="${esc(String(e.start_time || "").slice(0, 5))}">${e.start_time ? "" : `<input type="checkbox" name="allday" checked hidden>`}
      ${remBoxHtml(e, g, isAppt, g ? gCalDefaults(g.cal) : null)}
      <div class="sheet-sticky btns" style="margin-top:0"><button class="btn primary" type="submit" style="flex:1">Enregistrer</button></div></form>`, { src, id, g });
  const f = $("#sheetIn form"); reminderVisibility(f); remRefresh(f);
}
let sheetRemMode = "none";
function eventSheet(e, day, appointment = false, g = null) {
  const isNew = !e;
  const isAppointment = appointment || !!(e && e.kind === "appointment");
  e = e || { title: "", day: day || (view === "agenda" ? calSel : today()), start_time: appointment ? "09:00" : null, end_time: appointment ? "09:30" : null, repeat: "none", members: [], place: "", notes: "" };
  openSheet(isNew ? (isAppointment ? "Nouveau rendez-vous" : "Nouvel événement") : (isAppointment ? "Rendez-vous" : "Événement"), `
    <form data-form="event">
      <label class="field"><span class="label">Quoi</span><input class="input" name="title" value="${esc(e.title)}" required maxlength="80" ${isNew ? "autofocus" : ""} placeholder="${isAppointment ? "Ex. Médecin, dentiste…" : "Ex. Dentiste de Léa"}"></label>
      <div class="inline" style="gap:12px">
        <label class="field" style="flex:1"><span class="label">Du</span><input class="input" name="day" type="date" value="${esc(e.day)}" required></label>
        <label class="field" style="flex:1"><span class="label">Au</span><input class="input" name="end_day" type="date" value="${esc(e.end_day && e.end_day > e.day ? e.end_day : e.day)}" required></label>
      </div>
      <div class="chips" style="margin-top:8px"><button type="button" class="chip" data-act="spanQuick" data-v="0">1 jour</button><button type="button" class="chip" data-act="spanQuick" data-v="1">+1 jour</button><button type="button" class="chip" data-act="spanQuick" data-v="we">Week-end</button><button type="button" class="chip" data-act="spanQuick" data-v="7">1 semaine</button></div>
      <label class="switch"><strong>Toute la journée</strong><input type="checkbox" name="allday" ${e.start_time ? "" : "checked"}></label>
      <div class="inline" data-times style="gap:12px">
        <label class="field" style="flex:1"><span class="label">Début</span><input class="input" name="start" type="time" value="${esc(String(e.start_time || "").slice(0, 5))}"></label>
        <label class="field" style="flex:1"><span class="label">Fin</span><input class="input" name="end" type="time" value="${esc(String(e.end_time || "").slice(0, 5))}"></label>
      </div>
      ${g ? "" : `<div class="field"><span class="label">Qui est concerné</span>${chipsHtml("members", memberOpts(), e.members, true)}</div>`}
      ${isNew ? googleDestinationOptions() + gColorChooser() : g ? `<p class="small" style="margin:14px 0 0">Agenda Google <strong>${esc((G.list.find(c => c.id === g.cal) || {}).name || "")}</strong>${g.rec ? " · seule cette date d'un événement répété est modifiée" : ""}</p>` + gColorChooser(g.colorId || "") : ""}
      <label class="field"><span class="label">Où</span><input class="input" name="place" value="${esc(e.place)}" maxlength="120" placeholder="Facultatif"></label>
      <div class="field" ${g ? "hidden" : ""}><span class="label">Répéter</span>${chipsHtml("repeat", REPEATS, recurrenceInfo(e.repeat) ? "custom" : e.repeat || "none")}
        <div id="customRepeatOptions" ${recurrenceInfo(e.repeat) ? "" : "hidden"} style="margin-top:12px">
          <div class="inline" style="gap:10px;align-items:end">
            <label class="field" style="flex:1"><span class="label">Tous les</span><input class="input" type="number" name="repeat_interval" min="1" max="365" step="1" value="${recurrenceInfo(e.repeat)?.interval || 2}"></label>
            <label class="field" style="flex:1"><span class="label">Unité</span><select class="input" name="repeat_unit">${[["days","Jours"],["weeks","Semaines"],["months","Mois"],["years","Années"]].map(([u,l]) => `<option value="${u}" ${recurrenceInfo(e.repeat)?.unit === u ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          </div>
        </div>
      </div>
      <label class="field"><span class="label">Note</span><textarea class="input" name="notes" maxlength="500" placeholder="Facultatif">${esc(e.notes)}</textarea></label>
      ${remBoxHtml(e, g, isAppointment, g ? gCalDefaults(g.cal) : null)}
      <div class="sheet-sticky btns" style="margin-top:0">
        <button class="btn primary" type="submit" style="flex:1">Enregistrer</button>
        ${isNew ? "" : g ? `<button class="btn danger" type="button" data-act="gDel">Supprimer</button>` : `<button class="btn danger" type="button" data-act="delEvent" data-v="${e.id}">Supprimer</button>`}
      </div>
      ${g ? `<p class="muted small" style="margin-top:10px">Les modifications sont enregistrées directement dans Google Agenda.</p>` : ""}
    </form>`, { id: isNew ? null : e.id, g });
  syncShow();
  reminderVisibility($("#sheetIn form")); remRefresh($("#sheetIn form"));
  syncGColorBox($("#sheetIn form"));
  if (g) { const bx = $("#gColorBox"); if (bx) bx.hidden = false; }
}

async function mealSheet(day, slot) {
  const m = mealAt(day, slot);
  openSheet(`${dayLabel(day)}, ${slot}`, `<p class="muted">Chargement des recettes…</p>`, { day, slot, fullScreen: true });
  await loadRecipes();
  if (!sheetCtx || sheetCtx.day !== day || sheetCtx.slot !== slot) return;
  sheetCtx.recipe = m ? m.recipe_id : null;
  $("#sheetIn").innerHTML = $("#sheetIn").innerHTML.replace(/<p class="muted">Chargement des recettes…<\/p>/, "") + `
    <form data-form="meal">
      <label class="field"><span class="label">Dans le livre de recettes</span><input class="input" id="recSearch" type="search" placeholder="Chercher une recette" autocomplete="off"></label>
      <div class="rec-list" id="recList">${recList("", sheetCtx.recipe)}</div>
      <label class="field"><span class="label">Ou autre chose</span><input class="input" name="label" value="${esc(m && !m.recipe_id ? m.label : "")}" maxlength="80" placeholder="Ex. Restes, pizza, chez mamie"></label>
      ${S.members.length ? `<div class="field"><span class="label">Qui cuisine</span>${chipsHtml("cook", [["", "Personne en particulier"], ...memberOpts()], m && m.cook || "")}</div>` : ""}
      <div class="sheet-sticky btns" style="margin-top:0">
        <button class="btn primary" type="submit" style="flex:1">Enregistrer</button>
        ${m ? `<button class="btn danger" type="button" data-act="delMeal" data-v="${m.id}">Vider</button>` : ""}
      </div>
    </form>`;
}
// the household's meals and shopping list are synchronised with this account's Carnet de menus
const isLinked = () => !!(S.hh && S.hh.carnet_user);
const isFav = id => S.favs instanceof Set && S.favs.has(id);
function recList(q, cur) {
  const all = [...(S.recipes || [])].sort((a, b) => isFav(b.id) - isFav(a.id)), n = q.trim().toLowerCase();
  if (!all.length) return `<p class="muted small">Le livre de recettes n'est pas accessible avec ce compte. Écrivez le repas ci-dessous.</p>`;
  const l = (n ? all.filter(r => r.name.toLowerCase().includes(n)) : all).slice(0, 60);
  const curR = cur && !l.some(r => r.id === cur) ? all.find(r => r.id === cur) : null;
  return [curR, ...l].filter(Boolean).map(r => { const ph = typeof mzRecipePhoto === "function" ? mzRecipePhoto(r) : (r.image || ""); return `<button type="button" class="rec" data-act="pickRecipe" data-v="${r.id}" aria-pressed="${r.id === cur}">${ph ? `<img src="${esc(ph)}" alt="" loading="lazy">` : `<span class="ph"></span>`}<span><strong>${isFav(r.id) ? "★ " : ""}${esc(r.name)}</strong><br><span class="muted small">${esc(r.cat || "")}${r.time ? " · " + r.time + " min" : ""}</span></span></button>`; }).join("") || `<p class="muted small">Aucune recette ne correspond.</p>`;
}

function memberSheet(m) {
  const isNew = !m;
  m = m || { name: "", color: COLORS[S.members.length % COLORS.length] };
  openSheet(isNew ? "Nouveau membre" : m.name, `
    <form data-form="member">
      <label class="field"><span class="label">Prénom</span><input class="input" name="name" value="${esc(m.name)}" required maxlength="40" ${isNew ? "autofocus" : ""}></label>
      <div class="field"><span class="label">Couleur</span><div class="chips" role="group">${COLORS.map(c => `<button type="button" class="chip" data-chip="color" data-v="${c}" aria-pressed="${c === m.color}" aria-label="Couleur ${c}"><span class="av sm" style="--c:${c};margin:0"></span></button>`).join("")}</div></div>
      <div class="sheet-sticky btns" style="margin-top:0">
        <button class="btn primary" type="submit" style="flex:1">Enregistrer</button>
        ${!isNew && !m.user_id && m.id !== S.me ? `<button class="btn danger" type="button" data-act="delMember" data-v="${m.id}">Retirer du foyer</button>` : ""}
      </div>
    </form>`, { id: isNew ? null : m.id });
}

/* ---------- interactions ---------- */
document.addEventListener("click", async e => {
  // Fermer le menu de création agenda en touchant ailleurs ou en choisissant une action.
  const createMenu = document.getElementById("calCreateOptions");
  const createButton = document.getElementById("calCreateButton");
  if (createMenu && !createMenu.hidden && (!e.target.closest("#calCreate") || e.target.closest(".cal-create-option"))) {
    createMenu.hidden = true;
    createButton?.setAttribute("aria-expanded", "false");
  }
  const b = e.target.closest("[data-act],[data-chip]"); if (!b) return;
  if (b.dataset.chip) {
    if (b.hasAttribute("data-multi")) b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
    else b.parentElement.querySelectorAll(`[data-chip="${b.dataset.chip}"]`).forEach(x => x.setAttribute("aria-pressed", x === b));
    syncShow();
    if (b.dataset.chip === "repeat") { const box = document.querySelector("#customRepeatOptions"); if (box) box.hidden = chipVal(b.closest("form"), "repeat") !== "custom"; }
    return;
  }
  const v = b.dataset.v, act = b.dataset.act;
  switch (act) {
    case "mzNotifications": mzOpenNotifs(); break;
    case "mzReadNotice": mzMarkRead(v); mzOpenNotifs(); break;
    case "mzClearNotices": mzClearNotices(); break;
    case "mzOpenNotice": { const n = mzMarkRead(v); if (n) mzGoToItems(n.items); break; }
    case "pushSettings": await showPushSettings(); break;
    case "pushEnable": await enablePush(); break;
    case "pushDisable": await disablePush(); break;
    case "go": if (v === "recettes") {
      try { LS.set("mz_return", { view: "home", at: Date.now() }); } catch (_) {}
      window.location.assign(CARNET_URL + (CARNET_URL.indexOf("?") >= 0 ? "&" : "?") + "depuis=maisonnee");
      break;
    }
      if (typeof mzModuleEnabled === "function" && !mzModuleEnabled(v)) break;
      if (v === "cloudfoyer" && (typeof mzCloudFoyer === "undefined" || !mzCloudFoyer.isAdmin())) break;
      if (v === "cloudfoyer" && typeof mzCloudFoyer !== "undefined" && mzCloudFoyer.refresh) void mzCloudFoyer.refresh();
      if (v === "presences" && typeof PR !== "undefined") { const d = today(); PR.y = +d.slice(0,4); PR.m = +d.slice(5,7); PR.wk = mondayOf(d); PR.tab = "cal"; prScrollState = null; }
      document.documentElement.classList.remove("mz-scrolling");
      if (v === "home" && typeof window.mzResetHomePaint === "function") window.mzResetHomePaint();
      view = v; LS.set("mz_view", v); render(); window.scrollTo(0, 0); break;
    case "who": who = v || null; render(); break;
    case "done": {
      b.classList.add("on"); b.disabled = true;
      setTimeout(() => doneTask(v), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 380);
      break;
    }
    case "doneBy": closeSheet(); doneTask(v, b.dataset.m); break;
    case "undo": undoLog(v); break;
    case "calCreateToggle": {
      const menu = document.getElementById("calCreateOptions");
      if (menu) {
        menu.hidden = !menu.hidden;
        b.setAttribute("aria-expanded", String(!menu.hidden));
        if (!menu.hidden) menu.querySelector("button")?.focus({ preventScroll: true });
      }
      break;
    }
    case "calCreateTask": taskSheet(null, calSel); break;
    case "gTasksEnable": gTasksStart(); render(); break;
    case "gTasksRefresh": GTASKS.at = 0; gTasksRefresh(true); break;
    case "gTasksAuthorize": gConnect(false, "agenda"); break;
    case "gTaskEdit": {
      const task = GTASKS.items.find(t => t.id === v && t.listId === b.dataset.list);
      if (task) taskSheet(null, gTasksDay(task) || calSel, { googleTask: task });
      break;
    }
    case "gTaskDone": {
      const task = GTASKS.items.find(t => t.id === v && t.listId === b.dataset.list);
      if (!task) break;
      b.disabled = true;
      try { await gTasksComplete(task); render(); }
      catch (err) { b.disabled = false; toast(err?.message || "Google Tasks n'a pas modifié la tâche."); }
      break;
    }
    case "gTaskRemove": {
      const task = GTASKS.items.find(t => t.id === v && t.listId === b.dataset.list);
      if (!task || !confirm("Supprimer cette tâche de Google Tasks ?")) break;
      b.disabled = true;
      try { await gTasksRemove(task); closeSheet(); render(); toast("Tâche supprimée de Google Tasks."); }
      catch (err) { b.disabled = false; toast(err?.message || "Suppression Google Tasks impossible."); }
      break;
    }
    case "newTask": taskSheet(null); break;
    case "editTask": taskSheet(S.tasks.find(t => t.id === v)); break;
    case "delTask": closeSheet(); { const t = S.tasks.find(x => x.id === v); await remove("tasks", v); if (t) toast("Tâche supprimée.", "Annuler", () => add("tasks", t), null, "tasks"); } break;
    case "idea": { const x = TASK_IDEAS[+v]; await add("tasks", { title: x.title, room: x.room, assignee: null, rotate: !!x.rotate, freq: x.freq, every_n: x.every_n || 1, weekdays: x.weekdays || [], next_due: today(), effort: x.effort, notes: "", archived: false, created_by: user ? user.id : null }); toast(`« ${x.title} » ajoutée.`, null, null, null, "tasks"); break; }
    case "newEvent": eventSheet(null); break;
    case "addReminder": {
      const target = $("#appointmentReminderRows");
      if (target) { target.insertAdjacentHTML("beforeend", reminderRows([10])); remRefresh(target.closest("form")); }
      break;
    }
    case "removeReminder": { const f = b.closest("form"); b.closest(".reminder-row")?.remove(); remRefresh(f); break; }
    case "newAppointment": eventSheet(null, null, true); break;
    case "gDel": {
      const g = sheetCtx && sheetCtx.g; if (!g) break;
      if (!confirm(g.rec ? "Supprimer cette date de l'événement dans Google Agenda ?" : "Supprimer cet événement dans Google Agenda ? Il disparaîtra pour tous ceux qui partagent l'agenda.")) break;
      try {
        if (!(await gEnsure())) throw new Error("Reconnecte ton compte Google dans Ma famille.");
        const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(g.cal) + "/events/" + encodeURIComponent(g.id), { method: "DELETE", headers: { Authorization: "Bearer " + G.tok.t } });
        if (!r.ok && r.status !== 410) throw new Error("Erreur Google (" + r.status + ")");
        G.ev.items = G.ev.items.filter(x => x.id !== g.id); closeSheet(); render(); toast("Supprimé de Google Agenda.", null, null, null, "agenda"); gFetch();
      } catch (err) { toast("Suppression impossible : " + (err.message || "réseau ?")); }
      break;
    }
    case "destChange": { const bx = $("#destBox"), ln = $("#destLine"); if (bx) bx.hidden = false; if (ln) ln.hidden = true; break; }
    case "spanQuick": {
      const f = b.closest("form"), st = f.querySelector("[name=day]"), en = f.querySelector("[name=end_day]"); if (!st || !en || !st.value) break;
      if (v === "we") {
        // the coming weekend: Friday → Sunday (from a Saturday or Sunday: that weekend)
        const wd = isoDay(st.value), fri = wd <= 5 ? addDays(st.value, 5 - wd) : addDays(st.value, 5 - wd);
        st.value = fri; en.value = addDays(fri, 2);
        // a weekend away: Friday 18 h → Sunday 20 h (times can be changed afterwards)
        const ad = f.querySelector("[name=allday]"); if (ad) ad.checked = false; syncShow();
        const s1 = f.querySelector("[name=start]"), e1 = f.querySelector("[name=end]"); if (s1) s1.value = "18:00"; if (e1) e1.value = "20:00";
      } else en.value = addDays(st.value, +v);
      break;
    }
    case "editEvent": eventSheet(S.events.find(x => x.id === v)); break;
    case "delEvent": closeSheet(); { const ev = S.events.find(x => x.id === v); await remove("events", v); if (ev) toast("Événement supprimé.", "Annuler", () => add("events", ev), null, "agenda"); } break;
    case "weekA": weekA = addDays(weekA, +v); render(); break;
    case "weekR": weekR = addDays(weekR, +v); render(); break;
    case "repasTab": repasTab = v; render(); break;
    case "meal": {
      if (isLinked() && typeof openHomeMeal === "function") { view = "repas"; LS.set("mz_view", "repas"); render(); openHomeMeal(b.dataset.day, b.dataset.slot); break; }
      mealSheet(b.dataset.day, b.dataset.slot); break;
    }
    case "pickRecipe": {
      sheetCtx.recipe = sheetCtx.recipe === v ? null : v;
      $("#recList").querySelectorAll(".rec").forEach(x => x.setAttribute("aria-pressed", x.dataset.v === sheetCtx.recipe));
      if (sheetCtx.recipe) { const l = $("#sheetIn [name=label]"); if (l) l.value = ""; }
      break;
    }
    case "delMeal": closeSheet(); await remove("meals", v); break;
    case "toShop": menuToShopping(weekR); break;
    case "shopToggle": { const x = S.shop.find(i => i.id === v); if (x) patch("shop", v, { done: !x.done }); break; }
    case "shopClear": { const ids = S.shop.filter(x => x.done && !String(x.source || "").startsWith("carnet:")).map(x => x.id); await removeMany("shop", ids); break; }
    case "newMember": memberSheet(null); break;
    case "editMember": memberSheet(member(v)); break;
    case "delMember": closeSheet(); await remove("members", v); break;
    case "renameHh": openSheet("Nom du foyer", `<form data-form="hhName"><label class="field"><span class="label">Nom</span><input class="input" name="name" value="${esc(S.hh.name)}" required maxlength="60" autofocus></label><div class="sheet-sticky btns"><button class="btn primary block" type="submit">Enregistrer</button></div></form>`); break;
    case "people": await setHh({ people: Math.min(20, Math.max(1, (S.hh.people || 4) + +v)) }); break;
    case "invite": {
      const link = location.origin + location.pathname + "?code=" + S.hh.invite_code;
      const text = `Rejoins notre foyer « ${S.hh.name} » sur Maisonnée : ${link}\n(code ${S.hh.invite_code})`;
      if (navigator.share) { try { await navigator.share({ title: "Maisonnée", text }); } catch (er) {} }
      else { try { await navigator.clipboard.writeText(text); toast("Invitation copiée : collez-la dans un message."); } catch (er) { toast("Code : " + S.hh.invite_code); } }
      break;
    }
    case "resetCode": {
      if (!confirm("L'ancien code ne marchera plus. Continuer ?")) break;
      const { data, error } = await sb.rpc("reset_invite_code", { hid: S.hh.id });
      if (error) fail(error); else { S.hh.invite_code = data; saveLocal(); render(); toast("Nouveau code : " + data); }
      break;
    }
    case "leaveHh": {
      if (!confirm(`Quitter « ${S.hh.name} » ? Vous n'y aurez plus accès, sauf avec une nouvelle invitation.`)) break;
      const { error } = await sb.rpc("leave_household", { hid: S.hh.id });
      if (error) { fail(error); break; }
      LS.del("mz_cache"); LS.del("mz_core"); LS.del("mz_hh"); S = blank(); screen = "setup"; render(); break;
    }
    case "logout": if (sb) await sb.auth.signOut({ scope: "local" }); if (mzCorr) mzCorr.clear(); user = null; mode = null; mzForgetAuth(); LS.del("mz_mode"); LS.del("mz_cache"); LS.del("mz_core"); LS.del("mz_hh"); S = blank(); screen = "welcome"; render(); break;
    case "auth": authMode = v; authErr = ""; screen = "auth"; render(); break;
    case "back": screen = mode === "cloud" && S.hh ? "app" : "welcome"; render(); break;
    case "demo": $("#toast").hidden = true; mode = "demo"; LS.set("mz_mode", "demo"); S = demoUpgrade(LS.get("mz_demo", null)) || demoData(); saveLocal(); screen = "app"; view = "home"; render(); geoTick(); break;
    case "leaveDemo": mode = null; LS.del("mz_mode"); S = blank(); screen = "welcome"; render(); break;
    case "resetDemo": if (confirm("Effacer toutes les données de la démo ?")) { LS.del("mz_demo"); S = demoData(); saveLocal(); view = "home"; render(); toast("Démo remise à zéro."); } break;
    case "cancelJoin": LS.del("mz_join"); joinPreview = null; setupErr = ""; render(); break;
    case "closeSheet": closeSheet(); break;
    case "msgMenu": {
      if (!confirm("Supprimer ce message pour tout le foyer ?")) break;
      const gone = S.msgs.find(x => x.id === v);
      S.msgs = S.msgs.filter(x => x.id !== v); saveLocal(); renderMsgs();
      if (mode === "cloud") {
        const { error } = await sb.from("messages").delete().eq("id", v);
        if (error) { if (gone) S.msgs.push(gone); saveLocal(); renderMsgs(); fail(error); break; }
        mzBroadcastMsg({ op: "del", id: v });
      }
      break;
    }
    case "msgClear": {
      if (!S.msgs.length) break;
      if (!confirm("Effacer toute la conversation pour le foyer ?")) break;
      const kept = S.msgs.slice();
      S.msgs = []; saveLocal(); renderMsgs();
      if (mode === "cloud") {
        const { error } = await sb.from("messages").delete().eq("household_id", S.hh.id);
        if (error) { S.msgs = kept; saveLocal(); renderMsgs(); fail(error); break; }
        mzBroadcastMsg({ op: "clear" });
      }
      toast("Conversation effacée.");
      break;
    }
    case "locate": { const l = S.locs.find(x => x.id === v); if (l && map) { map.setView([l.lat, l.lng], 15); window.scrollTo({ top: 0, behavior: "smooth" }); mapMarkers.forEach(mk => { const p = mk.getLatLng(); if (p.lat === l.lat && p.lng === l.lng) mk.openPopup(); }); } break; }
  }
});

document.addEventListener("change", e => { if (e.target.name === "google_destination") syncGColorBox(e.target.form); if (e.target.name === "allday") syncShow(); if (e.target.matches("[data-geo]")) geoToggle(e.target.checked); });
// message box grows with its text; Entrée envoie sur un clavier physique
document.addEventListener("input", e => { if (e.target.name === "body" && e.target.closest(".composer")) { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px"; } });
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    const menu = document.getElementById("calCreateOptions");
    if (menu && !menu.hidden) {
      e.preventDefault();
      menu.hidden = true;
      const button = document.getElementById("calCreateButton");
      button?.setAttribute("aria-expanded", "false");
      button?.focus({ preventScroll: true });
      return;
    }
  }
  if (e.key === "Enter" && !e.shiftKey && e.target.closest && e.target.closest(".composer") && matchMedia("(hover: hover)").matches) { e.preventDefault(); e.target.form.requestSubmit(); }
});
document.addEventListener("input", e => { if (e.target.id === "recSearch") $("#recList").innerHTML = recList(e.target.value, sheetCtx && sheetCtx.recipe); });

async function setHh(p) {
  const before = { ...S.hh }; Object.assign(S.hh, p); saveLocal(); render();
  if (mode === "cloud") {
    const { error } = await sb.from("households").update(p).eq("id", S.hh.id);
    if (error) { S.hh = before; saveLocal(); render(); fail(error); return false; }
  }
  return true;
}

document.addEventListener("change", e => {
  if (e.target.matches('[name="reminder_mode"]')) reminderVisibility(e.target.closest("form"));
  if (e.target.matches('[name="task_destination"]')) syncTaskDestination(e.target.closest("form"));
});
document.addEventListener("change", async e => {
  if (!e.target.matches("[data-pref]") || e.target.disabled) return;
  const box = e.target.closest("dialog") || e.target.closest(".card");
  const pr = mzNoticePrefs();
  if (box) box.querySelectorAll("[data-pref]").forEach(el => { if (!el.disabled) pr[el.dataset.pref] = el.type === "checkbox" ? el.checked : el.value; });
  mzNoticeSaveLocal(pr);
  if (mode !== "cloud" || !user || !sb) { toast("Réglage enregistré sur cet appareil."); return; }
  const { error } = await sb.from("maison_push_prefs").upsert({ user_id: user.id, prefs: pr, updated_at: new Date().toISOString() });
  toast(error ? "Réglage non enregistré (réseau ?)." : "Réglage enregistré.");
});

document.addEventListener("submit", async e => {
  const f = e.target.closest("form[data-form]"); if (!f) return;
  if (f.dataset.form === "rPropose" || f.dataset.form === "rPrefs") return;
  e.preventDefault();
  if (typeof mzUx !== "undefined" && !mzUx.guardForm(f)) return;
  const fd = Object.fromEntries(new FormData(f).entries()), kind = f.dataset.form;
  const btn = f.querySelector("[type=submit]");
  try {
  switch (kind) {
    case "task": {
      if (fd.task_destination === "google") {
        btn.disabled = true;
        try {
          const existing = sheetCtx?.gTask || null;
          await gTasksSave({ title: (fd.title || "").trim(), notes: fd.notes || "", day: fd.next_due, listId: existing?.listId || fd.google_list }, existing);
          closeSheet(); render();
          toast(existing ? "Tâche Google modifiée." : "Tâche créée dans Google Tasks.", null, null, null, "agenda");
        } catch (err) { btn.disabled = false; toast(err?.message || "Google Tasks n'a pas enregistré la tâche."); }
        break;
      }
      const freq = chipVal(f, "freq") || "once";
      const row = {
        title: fd.title.trim(), assignee: chipVal(f, "assignee") || null, rotate: !!fd.rotate, freq,
        every_n: Math.min(365, Math.max(1, parseInt(fd.every_n, 10) || 1)),
        weekdays: chipVals(f, "weekdays").map(Number).sort(), next_due: fd.next_due || today(),
        room: chipVal(f, "room") || "Divers", effort: +(chipVal(f, "effort") || 1), notes: fd.notes.trim(),
        due_time: fd.due_time || null, deadline_on: fd.deadline_on || null
      };
      if (row.deadline_on && row.deadline_on < row.next_due) { toast("La date limite doit être après la date prévue."); return; }
      if (freq === "weekly" && !row.weekdays.length) row.weekdays = [isoDay(row.next_due)];
      if (freq !== "weekly") row.weekdays = [];
      if (freq !== "every") row.every_n = 1;
      const id = sheetCtx && sheetCtx.id;
      let saved = true;
      if (id) saved = await patch("tasks", id, row);
      else {
        const added = await add("tasks", { ...row, archived: false, created_by: user ? user.id : null, created_at: new Date().toISOString() });
        saved = !!added;
        if (saved) toast("Tâche ajoutée.", null, null, null, "tasks");
      }
      if (!saved) { toast("La tâche n'a pas été enregistrée. Votre saisie est conservée."); break; }
      closeSheet();
      break;
    }
    case "remOnly": {
      const choice = f.querySelector('[name="reminder_mode"]:checked')?.value || "none";
      const rem = choice === "none" || choice === "google" ? [] : choice === "default" ? reminderDefaults() : appointmentReminderValues(f);
      if (!rem || (choice === "custom" && !rem.length)) { eventFormFeedback(f, "Ajoute un rappel valide (4 semaines au plus) ou choisis « Aucun rappel »."); return; }
      if (choice === "custom" && fd.save_reminder_defaults) LS.set(REMINDER_DEFAULT_KEY, rem);
      const ctx = sheetCtx || {}; btn.disabled = true;
      try {
        if (ctx.g) {
          const body = MaisonGoogleReminders.buildRemindersPayload(choice === "google", rem);
          const out = await saveGoogleReminders(ctx.g.cal, ctx.g.id, body);
          const mine = (out.results || []).find(x => x.ok);
          for (const x of G.ev.items) if (x.id === ctx.g.id) x.rem = (mine && mine.reminders) || body;
          closeSheet(); toast(reminderToast(out, "Rappels enregistrés dans Google Agenda."), null, null, null, "agenda"); render();
        } else {
          const e0 = S.events.find(x => x.id === ctx.id);
          const ok = await patch("events", ctx.id, { reminders: rem, kind: rem.length || (e0 && e0.kind === "appointment") ? "appointment" : "event" });
          if (!ok) throw new Error("vérifie la connexion");
          closeSheet(); toast(rem.length ? "Rappels enregistrés." : "Plus de rappel pour ce rendez-vous.", null, null, null, "agenda");
        }
      } catch (err) { eventFormFeedback(f, "Rappels non enregistrés : " + (err.message || "réseau ?")); }
      finally { btn.disabled = false; }
      break;
    }
    case "event": {
      const allday = !!fd.allday;
      if (fd.end_day && fd.end_day < fd.day) { eventFormFeedback(f, "La date de fin doit être le même jour ou après la date de début."); return; }
      const row = { title: fd.title.trim(), day: fd.day, end_day: fd.end_day && fd.end_day > fd.day ? fd.end_day : null, start_time: allday || !fd.start ? null : fd.start, end_time: allday || !fd.end ? null : fd.end, members: chipVals(f, "members"), place: fd.place.trim(), notes: fd.notes.trim(), repeat: chipVal(f, "repeat") || "none" };
      if (row.repeat === "custom") {
        const n = Number(fd.repeat_interval);
        if (!Number.isInteger(n) || n < 1 || n > 365) { eventFormFeedback(f, "Choisis un intervalle entre 1 et 365."); return; }
        if (!["days","weeks","months","years"].includes(fd.repeat_unit)) { eventFormFeedback(f, "Choisis une unité de répétition."); return; }
        row.repeat = `custom:${n}:${fd.repeat_unit}`;
      }
      if (f.querySelector('[name="reminder_mode"]')) {
        const choice = f.querySelector('[name="reminder_mode"]:checked')?.value || "default";
        const reminders = choice === "none" || choice === "google" ? [] : choice === "default" ? reminderDefaults() : appointmentReminderValues(f);
        if (!reminders || (choice === "custom" && !reminders.length)) {
          eventFormFeedback(f, "Ajoute un rappel valide (4 semaines au plus) ou choisis « Aucun rappel ».");
          return;
        }
        row.kind = reminders.length || f.querySelector("[data-appt='1']") ? "appointment" : "event";
        row.reminders = reminders; row.gDefault = choice === "google";
        if (choice === "custom" && fd.save_reminder_defaults) LS.set(REMINDER_DEFAULT_KEY, reminders);
      }
      if (!row.title || !row.day) { eventFormFeedback(f, "Indique le titre et la date du rendez-vous."); return; }
      const gDefault = !!row.gDefault;
      if (sheetCtx?.g) {
        const g = sheetCtx.g, payload = googleEventPayload({ ...row, gDefault });
        delete payload.recurrence;
        delete payload.reminders;
        payload.colorId = chipVal(f, "gcolor") || null;
        btn.disabled = true;
        try {
          if (typeof gEnsure !== "function" || !(await gEnsure())) throw new Error("Reconnecte ton compte Google dans Ma famille.");
          const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(g.cal) + "/events/" + encodeURIComponent(g.id), { method: "PATCH", headers: { Authorization: "Bearer " + G.tok.t, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
          if (!r.ok) throw new Error(r.status === 403 ? "Google refuse la modification : cet agenda est peut-être en lecture seule pour toi." : "Erreur Google (" + r.status + ")");
          const remOut = await saveGoogleReminders(g.cal, g.id, MaisonGoogleReminders.buildRemindersPayload(gDefault, row.reminders));
          // Une modification ouverte depuis Trajets retourne à sa fiche,
          // après relecture Google, sans confirmer de kilomètres.
          const returnTrip = sheetCtx?.ptTripReturn;
          const updatedGoogleEvent = returnTrip ? await r.json().catch(() => null) : null;
          if (returnTrip && typeof ptAfterGoogleEventSave === "function")
            await ptAfterGoogleEventSave(returnTrip, updatedGoogleEvent);
          else { closeSheet(); toast(reminderToast(remOut, "Modifié dans Google Agenda."), null, null, null, "agenda"); }
          if (typeof gFetch === "function") gFetch();
        } catch (err) { eventFormFeedback(f, "Modification impossible : " + (err.message || "réseau ?")); }
        finally { btn.disabled = false; }
        break;
      }
      delete row.gDefault;
      const destination = fd.google_destination || "local";
      if (destination !== "local" && !sheetCtx?.id) {
        btn.disabled = true;
        try {
          const created = await saveGoogleEvent(destination, { ...row, gDefault, colorId: chipVal(f, "gcolor") || null });
          let remOut = null;
          if (created && created.id) remOut = await saveGoogleReminders(destination, created.id, MaisonGoogleReminders.buildRemindersPayload(gDefault, row.reminders));
          closeSheet(); returnToTodayAgenda();
          if (typeof gFetch === "function") gFetch();
          toast(reminderToast(remOut, "Rendez-vous enregistré dans Google Agenda."), null, null, null, "agenda");
        } catch (err) { console.error("Enregistrement Google Agenda", err); eventFormFeedback(f, "Enregistrement Google impossible : " + (err?.message || "Erreur inconnue")); }
        finally { btn.disabled = false; }
        break;
      }
      const id = sheetCtx && sheetCtx.id;
      btn.disabled = true;
      try {
        const ok = id ? await patch("events", id, row) : !!(await add("events", { ...row, created_by: user ? user.id : null, created_at: new Date().toISOString() }));
        if (!ok) { eventFormFeedback(f, row.kind ? "Le rendez-vous n'a pas été enregistré. Si le message persiste, collez le script supabase/migrations/0007_rappels.sql dans Supabase (colonnes des rappels)." : "L'événement n'a pas été enregistré. Vérifiez la connexion et réessayez."); return; }
        closeSheet(); returnToTodayAgenda(); toast(id ? "Événement modifié." : "Événement ajouté.", null, null, null, "agenda");
      } catch (err) { console.error("Enregistrement rendez-vous", err); eventFormFeedback(f, "Échec de l’enregistrement : " + (err?.message || "vérifie la connexion")); }
      finally { btn.disabled = false; }
      break;
    }
    case "meal": {
      closeSheet();
      if (isLinked()) {
        toast("Les repas passent par l'onglet Repas (carnet du foyer).", "Ouvrir Repas", () => { view = "repas"; LS.set("mz_view", "repas"); render(); if (typeof openHomeMeal === "function") openHomeMeal(sheetCtx.day, sheetCtx.slot); });
        break;
      }
      const { day, slot, recipe } = sheetCtx, label = (fd.label || "").trim(), cook = chipVal(f, "cook") || null;
      const m = mealAt(day, slot);
      const row = { recipe_id: label ? null : recipe || null, label: label, cook, updated_at: new Date().toISOString() };
      if (!row.recipe_id && !row.label) { if (m) await remove("meals", m.id); break; }
      if (m) await patch("meals", m.id, row); else await add("meals", { day, slot, ...row });
      break;
    }
    case "shopAdd": {
      const name = (fd.name || "").trim(); if (!name) break;
      f.reset(); f.querySelector("input").focus();
      const added = await add("shop", { name, qty: "", aisle: guessAisle(name), done: false, source: "", added_by: S.me, created_at: new Date().toISOString() });
      if (added && added.ok === false) toast(added.message || "L'article n'a pas été ajouté.");
      break;
    }
    case "member": {
      const row = { name: fd.name.trim(), color: chipVal(f, "color") || COLORS[0] };
      const id = sheetCtx && sheetCtx.id;
      const saved = id ? await patch("members", id, row) : !!(await add("members", { ...row, user_id: null, role: "member", position: S.members.length ? Math.max(...S.members.map(m => m.position)) + 1 : 0 }));
      if (!saved) { toast("Enregistrement impossible. Votre saisie est conservée."); break; }
      closeSheet();
      break;
    }
    case "hhName": {
      const saved = await setHh({ name: fd.name.trim() });
      if (saved === false) { toast("Le nom n'a pas été enregistré. Votre saisie est conservée."); break; }
      closeSheet();
      break;
    }
    case "msg": {
      const body = (fd.body || "").trim(); if (!body) break;
      const ta = f.querySelector("textarea"); ta.value = ""; ta.style.height = "auto"; ta.focus();
      if (!(await sendMsg(body))) { ta.value = body; }
      break;
    }
    case "auth": {
      btn.disabled = true; authErr = "";
      try {
        await loadSb();
        let r;
        if (authMode === "signup") r = await sb.auth.signUp({ email: fd.email.trim(), password: fd.password, options: { data: { pseudo: fd.pseudo.trim() }, emailRedirectTo: location.origin + location.pathname } });
        else r = await sb.auth.signInWithPassword({ email: fd.email.trim(), password: fd.password });
        if (r.error) throw r.error;
        if (!r.data.session) { authErr = "Compte créé. Ouvrez l'e-mail de confirmation, puis revenez vous connecter."; authMode = "login"; render(); break; }
        user = r.data.session.user; mzAuthNeedsLogin = false; await enterCloud();
      } catch (er) {
        authErr = /invalid login/i.test(er.message || "") ? "E-mail ou mot de passe incorrect." : /already registered/i.test(er.message || "") ? "Un compte existe déjà avec cet e-mail : connectez-vous." : "Connexion impossible pour l'instant. Vérifiez le réseau et réessayez.";
        render();
      }
      break;
    }
    case "create": {
      btn.disabled = true; setupErr = "";
      const { data, error } = await sb.rpc("create_household", { p_name: fd.name.trim(), p_display: fd.display.trim(), p_color: COLORS[0] });
      if (error) { setupErr = /function|does not exist|schema cache/i.test(error.message) ? "Le foyer n'est pas encore installé dans Supabase : collez d'abord le script supabase/migrations/0001_foyer.sql." : "Création impossible pour l'instant. Réessayez."; render(); break; }
      LS.set("mz_hh", data); LS.del("mz_join"); await enterCloud();
      break;
    }
    case "lookup": btn.disabled = true; setupErr = ""; await previewJoin(fd.code.trim().toUpperCase()); render(); break;
    case "join": {
      btn.disabled = true; setupErr = "";
      const { data, error } = await sb.rpc("join_household", { p_code: fd.code, p_display: fd.display.trim(), p_member: fd.member || null });
      if (error) { setupErr = /code inconnu/.test(error.message) ? "Ce code ne correspond à aucun foyer." : "Impossible de rejoindre pour l'instant. Réessayez."; joinPreview = null; render(); break; }
      LS.set("mz_hh", data); LS.del("mz_join"); joinPreview = null; await enterCloud();
      break;
    }
  }
  } finally { if (typeof mzUx !== "undefined") mzUx.unguardForm(f); }
});

/* ---------- demo data ---------- */
const DEMO_RECIPES = [
  { id: "d-r1", name: "Blanquette de veau", cat: "Plat", time: 120, serves: 4, steps: "Couvrir la viande d'eau avec les carottes.\nPoêler les champignons.\nLier la sauce et servir avec le riz.", ing: [{ n: "veau à blanquette", q: 800, u: "g", r: "Boucherie & poisson" }, { n: "carottes", q: 3, u: "pièce", r: "Fruits & légumes" }, { n: "champignons", q: 250, u: "g", r: "Fruits & légumes" }, { n: "crème fraîche", q: 20, u: "cl", r: "Crémerie" }, { n: "riz", q: 300, u: "g", r: "Épicerie" }] },
  { id: "d-r2", name: "Gratin dauphinois", cat: "Plat", time: 75, serves: 4, steps: "Émincer les pommes de terre.\nLes superposer avec crème, lait et ail.\nEnfourner jusqu'à ce que ce soit doré.", ing: [{ n: "pommes de terre", q: 1, u: "kg", r: "Fruits & légumes" }, { n: "crème fraîche", q: 40, u: "cl", r: "Crémerie" }, { n: "lait", q: 25, u: "cl", r: "Crémerie" }, { n: "ail", q: 1, u: "pièce", r: "Fruits & légumes" }] },
  { id: "d-r3", name: "Soupe de potiron", cat: "Entrée", time: 40, serves: 4, steps: "Éplucher et couper le potiron.\nFaire revenir l'oignon, ajouter le potiron et l'eau.\nMixer, lier avec la crème et servir.", ing: [{ n: "potiron", q: 1, u: "kg", r: "Fruits & légumes" }, { n: "oignons", q: 1, u: "pièce", r: "Fruits & légumes" }, { n: "crème fraîche", q: 10, u: "cl", r: "Crémerie" }] },
  { id: "d-r4", name: "Quiche lorraine", cat: "Plat", time: 50, serves: 4, steps: "Étaler la pâte.\nRépartir les lardons.\nVerser œufs et crème, enfourner.", ing: [{ n: "pâte brisée", q: 1, u: "pièce", r: "Crémerie" }, { n: "lardons", q: 200, u: "g", r: "Boucherie & poisson" }, { n: "œufs", q: 3, u: "pièce", r: "Crémerie" }, { n: "crème fraîche", q: 20, u: "cl", r: "Crémerie" }] },
  { id: "d-r5", name: "Saumon, riz et brocolis", cat: "Plat", time: 30, serves: 4, steps: "Cuire le riz.\nCuire les brocolis à la vapeur.\nPoêler le saumon et servir avec le citron.", ing: [{ n: "pavés de saumon", q: 4, u: "pièce", r: "Boucherie & poisson" }, { n: "brocolis", q: 1, u: "pièce", r: "Fruits & légumes" }, { n: "riz", q: 300, u: "g", r: "Épicerie" }, { n: "citron", q: 1, u: "pièce", r: "Fruits & légumes" }] },
  { id: "d-r6", name: "Crêpes", cat: "Dessert", time: 30, serves: 4, steps: "Mélanger farine, œufs et lait.\nLaisser reposer la pâte.\nCuire les crêpes à la poêle.", ing: [{ n: "farine", q: 250, u: "g", r: "Épicerie" }, { n: "œufs", q: 4, u: "pièce", r: "Crémerie" }, { n: "lait", q: 50, u: "cl", r: "Crémerie" }] }
];
function demoData() {
  const hid = "demo", d = today(), t = (title, o) => ({ id: uuid(), household_id: hid, title, room: "Divers", assignee: null, rotate: false, freq: "once", every_n: 1, weekdays: [], next_due: d, effort: 1, notes: "", archived: false, ...o });
  const M = [
    { id: "m1", household_id: hid, user_id: "demo", name: "Franck", color: COLORS[0], role: "owner", position: 0 },
    { id: "m2", household_id: hid, user_id: null, name: "Marie", color: COLORS[1], role: "member", position: 1 },
    { id: "m3", household_id: hid, user_id: null, name: "Léa", color: COLORS[2], role: "member", position: 2 }
  ];
  const tasks = [
    t("Sortir les poubelles", { room: "Cuisine", assignee: "m1", freq: "weekly", weekdays: [1, 4], next_due: d }),
    t("Vider le lave-vaisselle", { room: "Cuisine", assignee: "m3", rotate: true, freq: "daily", next_due: d }),
    t("Passer l'aspirateur", { room: "Ménage", assignee: "m2", freq: "weekly", weekdays: [6], effort: 2, next_due: addDays(d, -1) }),
    t("Faire une lessive", { room: "Linge", freq: "every", every_n: 3, next_due: d }),
    t("Changer les draps", { room: "Linge", assignee: "m2", freq: "every", every_n: 14, effort: 2, next_due: addDays(d, 3) }),
    t("Nettoyer la salle de bain", { room: "Salle de bain", assignee: "m1", freq: "weekly", weekdays: [6], effort: 3, next_due: addDays(d, 5) }),
    t("Arroser les plantes", { room: "Extérieur", assignee: "m3", freq: "every", every_n: 3, next_due: addDays(d, 1) })
  ];
  const lg = (title, m, ago, effort = 1) => ({ id: uuid(), household_id: hid, task_id: null, member_id: m, title, effort, done_on: addDays(d, -ago), at: new Date(Date.now() - ago * 864e5).toISOString() });
  const log = [lg("Faire les courses", "m1", 0, 2), lg("Vider le lave-vaisselle", "m2", 1), lg("Sortir les poubelles", "m1", 3), lg("Passer l'aspirateur", "m2", 6, 2), lg("Nettoyer la salle de bain", "m2", 5, 3), lg("Mettre la table", "m3", 1), lg("Mettre la table", "m3", 2)];
  const ev = (title, o) => ({ id: uuid(), household_id: hid, title, day: d, start_time: null, end_time: null, repeat: "none", members: [], place: "", notes: "", ...o });
  const wk = mondayOf(d);
  const events = [
    ev("Dentiste de Léa", { day: addDays(d, 1), start_time: "17:30", members: ["m3", "m2"], place: "Cabinet Dr Martin" }),
    ev("Judo", { day: addDays(wk, 2), start_time: "14:00", end_time: "15:30", repeat: "weekly", members: ["m3"] }),
    ev("Dîner chez Paul et Sophie", { day: addDays(d, 4), start_time: "20:00", members: ["m1", "m2"] }),
    ev("Anniversaire de Marie", { day: addDays(d, 12), repeat: "yearly", members: ["m2"] })
  ];
  const meal = (day, slot, o) => ({ id: uuid(), household_id: hid, day, slot, recipe_id: null, label: "", cook: null, ...o });
  const meals = [meal(d, "soir", { recipe_id: "d-r3", cook: "m1" }), meal(addDays(d, 1), "soir", { recipe_id: "d-r5", cook: "m2" }), meal(addDays(d, 2), "midi", { label: "Restes" }), meal(addDays(d, 2), "soir", { recipe_id: "d-r6", cook: "m3" })];
  const shop = [["Pain", "Boulangerie"], ["Bananes", "Fruits & légumes"], ["Liquide vaisselle", "Hygiène & maison"], ["Yaourts nature", "Crémerie"]].map(([name, aisle]) => ({ id: uuid(), household_id: hid, name, qty: "", aisle, done: false, source: "", added_by: "m1" }));
  return demoUpgrade({ hh: { id: hid, name: "Chez nous", invite_code: "DEMO00", people: 3 }, me: "m1", members: M, tasks, log, events, meals, shop, recipes: null });
}

// demo data saved before messages and positions existed gets them added
function demoUpgrade(d) {
  if (!d) return null;
  d.v2 = true;
  if (!d.msgs) {
    const at = (h, m) => { const x = new Date(); x.setHours(h, m, 0, 0); return x.toISOString(); };
    const y = (h, m) => { const x = new Date(Date.now() - 864e5); x.setHours(h, m, 0, 0); return x.toISOString(); };
    d.msgs = [
      { id: uuid(), household_id: "demo", member_id: "m2", body: "Quelqu'un peut récupérer Léa au judo mercredi ?", created_at: y(18, 12) },
      { id: uuid(), household_id: "demo", member_id: "m1", body: "Oui, je finis tôt ce jour-là.", created_at: y(18, 20) },
      { id: uuid(), household_id: "demo", member_id: "m3", body: "Merci papa !", created_at: y(18, 21) },
      { id: uuid(), household_id: "demo", member_id: "m2", body: "Je passe à la boulangerie en rentrant, il faut autre chose ?", created_at: at(9, 5) }
    ];
  }
  if (!d.locs) d.locs = [
    { id: "m2", household_id: "demo", lat: 48.8738, lng: 2.2950, accuracy: 30, updated_at: new Date(Date.now() - 25 * 6e4).toISOString() },
    { id: "m3", household_id: "demo", lat: 48.8462, lng: 2.3371, accuracy: 30, updated_at: new Date(Date.now() - 3 * 36e5).toISOString() }
  ];
  return demoUpgrade3(d);
}

/* ---------- go ---------- */
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.addEventListener("message", ev => {
    if (!ev.data) return;
    if (ev.data.type === "mz-diag") { mzNavDiag("sw", ev.data.stage || ""); return; }
    if (ev.data.type !== "mz-deeplink" || !ev.data.url) return;
    try {
      mzNavDiag("sw_message", ev.data.url);
      const u = new URL(ev.data.url, location.href);
      if (!mzConsumePetDeepLink(u)) return;
      mzFinishPetDeepLink(u, true);
    } catch (_) {}
  });
}
// init() is called at the end of modules.js, once every module is registered

// La hauteur de la fenêtre suit visualViewport (index.html).
// Ne pas imposer de scrollTop au focus : sur iOS cela entre en conflit
// avec le déplacement natif du clavier et rend le défilement instable.

// Afficher les erreurs de validation au lieu de laisser « Enregistrer » sans réaction.
/* iPhone (icône d’accueil) : Safari n’offre pas le tiré pour actualiser. On le fait nous-mêmes. */
(function mzPullRefresh() {
  const THRESH = 72;
  let y0 = 0, dy = 0, armed = false, pulling = false, busy = false;
  function bar() {
    let el = document.getElementById("mzPull");
    if (!el) {
      el = document.createElement("div");
      el.id = "mzPull";
      el.className = "mz-pull";
      el.hidden = true;
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    return el;
  }
  function atTop() {
    const sheet = document.getElementById("sheet");
    if (sheet && sheet.open) return false;
    if (document.body.classList.contains("maison-sheet-open")) return false;
    if (document.getElementById("mzCookOverlay")) return false;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    return y <= 4;
  }
  function blocked(t) {
    return !!(t && t.closest && t.closest("input,textarea,select,dialog.sheet,.mz-cook-overlay,.pr-scroll"));
  }
  async function run() {
    if (busy) return;
    busy = true;
    const el = bar();
    el.hidden = false;
    el.classList.add("is-busy");
    el.classList.remove("is-ready");
    el.style.setProperty("--mz-pull-y", "28px");
    el.textContent = "Actualisation…";
    try {
      try {
        const r = await fetch("build.txt", { cache: "no-store" });
        if (r && r.ok && typeof mzReloadIfBuildDiffers === "function" && await mzReloadIfBuildDiffers(await r.text())) return;
      } catch (_) {}
      if (typeof refreshCarnetPlan === "function") await refreshCarnetPlan();
      if (typeof carnetRefresh === "function") await carnetRefresh();
      if (typeof loadCloud === "function" && typeof S !== "undefined" && S.hh && typeof mode !== "undefined" && mode === "cloud") {
        try { await loadCloud(S.hh.id); } catch (_) {}
      }
      if (typeof render === "function") render();
      el.textContent = "C’est à jour";
      if (typeof toast === "function") toast("C’est à jour.");
    } catch (_) {
      el.textContent = "Actualisation impossible";
    }
    setTimeout(() => { el.hidden = true; el.classList.remove("is-busy"); busy = false; }, 800);
  }
  window.mzPullRefresh = run;
  document.addEventListener("touchstart", e => {
    if (busy || e.touches.length !== 1 || !atTop() || blocked(e.target)) { armed = false; return; }
    y0 = e.touches[0].clientY; dy = 0; pulling = false; armed = true;
  }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (!armed || busy) return;
    dy = e.touches[0].clientY - y0;
    if (dy < 14 || !atTop()) {
      pulling = false;
      const el = bar();
      if (!el.classList.contains("is-busy")) el.hidden = true;
      return;
    }
    pulling = true;
    const el = bar();
    el.hidden = false;
    el.classList.toggle("is-ready", dy >= THRESH);
    el.textContent = dy >= THRESH ? "Relâchez pour actualiser" : "Tirer pour actualiser";
    el.style.setProperty("--mz-pull-y", Math.min(dy * 0.42, 92) + "px");
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  document.addEventListener("touchend", () => {
    if (!armed) return;
    armed = false;
    const el = bar();
    el.style.setProperty("--mz-pull-y", "28px");
    if (pulling && dy >= THRESH) run();
    else if (!busy) el.hidden = true;
    pulling = false;
  }, { passive: true });
})();

document.addEventListener("invalid", event => {
  if (!event.target.closest('form[data-form="event"]')) return;
  const field = event.target;
  setTimeout(() => {
    const sheet = document.getElementById("sheet");
    if (!sheet?.open) return;
    const rect = field.getBoundingClientRect(), bounds = sheet.getBoundingClientRect();
    sheet.scrollTop += rect.top - bounds.top - 100;
    eventFormFeedback(field.form, "Complète le champ obligatoire : " + (field.closest("label")?.querySelector(".label")?.textContent || "titre ou date") + ".");
  }, 30);
}, true);
try {
  if (localStorage.getItem("mz_shop_perf") === "1" && !window.mzShopPerf) {
    window.mzShopPerf = {
      renderCalls: 0, softRenderCalls: 0, fullRenderFromSoft: 0, ticks: [], haves: [],
      shopCommits: [], shopEmits: [], shopRollbacks: [], rtEvents: [],
      remoteShopPaint: 0, remoteShopFallbackFull: 0, remoteHavePaint: 0,
      bootAt: 0, bootStableMs: null, lastStablePaint: 0, lastStableNLeft: null,
      limits: "Mesures sur UN appareil uniquement. rtEvents = réception locale (Realtime), pas latence inter-iPhone.",
      reset() {
        this.renderCalls = 0; this.softRenderCalls = 0; this.fullRenderFromSoft = 0;
        this.ticks = []; this.haves = []; this.shopCommits = []; this.shopEmits = []; this.shopRollbacks = [];
        this.rtEvents = []; this.remoteShopPaint = 0; this.remoteShopFallbackFull = 0; this.remoteHavePaint = 0;
        this.bootAt = 0; this.bootStableMs = null; this.lastStablePaint = 0; this.lastStableNLeft = null;
      },
      summary() {
        const pull = (arr, field) => (arr || []).map(x => x[field]).filter(x => typeof x === "number");
        const med = (arr) => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length * 0.5)]; };
        const p95 = (arr) => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]; };
        const touchDeltas = (this.ticks || []).map(t => (t.afterPatch != null && t.t != null) ? t.afterPatch - t.t : null).filter(x => x != null);
        return {
          renderCalls: this.renderCalls, softRenderCalls: this.softRenderCalls, fullRenderFromSoft: this.fullRenderFromSoft,
          medianMs: {
            tickVisualToCommit: med(pull(this.shopCommits, "ms")),
            haveVisualToLocal: med(pull(this.haves, "localMs")),
            haveLocalToCloud: med(pull(this.haves, "cloudMs")),
            tickTouchToPatch: med(touchDeltas)
          },
          p95Ms: {
            tickVisualToCommit: p95(pull(this.shopCommits, "ms")),
            haveVisualToLocal: p95(pull(this.haves, "localMs")),
            haveLocalToCloud: p95(pull(this.haves, "cloudMs")),
            tickTouchToPatch: p95(touchDeltas)
          },
          counts: {
            shopCommits: this.shopCommits.length, shopEmits: this.shopEmits.length, shopRollbacks: this.shopRollbacks.length,
            rtEvents: this.rtEvents.length, remoteShopPaint: this.remoteShopPaint, remoteShopFallbackFull: this.remoteShopFallbackFull,
            remoteHavePaint: this.remoteHavePaint, haveSamples: this.haves.length
          },
          bootStableMs: this.bootStableMs, lastStableNLeft: this.lastStableNLeft,
          limits: this.limits
        };
      }
    };
    const P = window.mzShopPerf;
    window.mzShopPerfMarkBoot = () => { P.bootAt = Date.now(); };
    window.mzShopPerfMarkBootStable = () => {
      if (P.bootAt) P.bootStableMs = Date.now() - P.bootAt;
      P.bootAt = 0;
    };
    window.mzShopPerfMarkHaveVisual = (key, t0) => {
      P.haves.push({ key, visualAt: t0, phase: "visual" });
    };
    window.mzShopPerfMarkHaveLocal = (key, t0, res) => {
      const row = P.haves[P.haves.length - 1];
      const t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (row && row.key === key) { row.localMs = t1 - t0; row.local = !!(res && res.ok); row.cloudQueued = res && res.cloud; }
    };
    window.mzShopPerfMarkHaveCloud = (key, t0, cloudRes) => {
      const row = P.haves[P.haves.length - 1];
      const t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (row && row.key === key) { row.cloudMs = t1 - t0; row.cloud = cloudRes && cloudRes.cloud; }
    };
    window.mzShopPerfMarkHaveRollback = (key, res) => {
      P.shopRollbacks.push({ key, at: Date.now(), reason: res && res.reason });
    };
    window.mzShopPerfMarkShopCommit = (id, t0, res, meta) => {
      const t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      P.shopCommits.push({ id, ms: t1 - t0, ok: !!(res && res.ok), deferred: !!(res && res.deferred), immediate: !!(meta && meta.immediate) });
    };
    window.mzShopPerfMarkShopEmit = (id, payload) => {
      P.shopEmits.push({ id, at: Date.now(), payload });
    };
    window.mzShopPerfMarkShopRollback = (id, why) => {
      P.shopRollbacks.push({ id, at: Date.now(), why });
    };
    window.mzShopPerfMarkRt = (kind) => {
      P.rtEvents.push({ kind, at: (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now() });
    };
    console.info("[mz_shop_perf] Actif. summary() — pas de latence Realtime inter-appareils.");
  }
} catch (e) {}
