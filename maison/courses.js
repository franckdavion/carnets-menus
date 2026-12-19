"use strict";
/* Maisonnée › Courses : la liste de courses du Carnet de menus, avec ses fonctions
   (jours couverts, rayons et quantités, « j'ai déjà », articles en plus, recettes hors menu,
   cocher au fil du magasin, courses terminées, vider la liste).
   Tout passe par le Carnet chargé en arrière-plan (repas.js) : mêmes calculs, mêmes données, même liste pour tout le foyer. */

let cxHaveOpen = false; // « Déjà à la maison » stays open while you put items back, until you close it
let cxClearAsk = false, cxFinishAsk = false, cxUndo = false;
let cxFinishInFlight = false, cxFinishUndoLock = false;
const CX_FINISH_BACKUP_KEY = "cx_finish_shop_backup";
function cxLedgerShopRev() {
  try {
    const o = JSON.parse(localStorage.getItem("cm_edit_ledger") || "{}");
    return o.shopRev == null ? null : Number(o.shopRev);
  } catch (e) { return null; }
}
function cxBackupShopRow(r) {
  if (!r || !r.name) return null;
  const key = typeof cmShopKey === "function" ? cmShopKey(r) : "";
  if (!key) return null;
  return {
    key,
    id: r.id || null,
    name: r.name,
    qty: r.qty || "",
    unit: r.unit || "",
    done: !!r.done,
    aisle: r.aisle || "",
    source: r.source || ""
  };
}
/** Union hydratation locale + registre : pas seulement la projection cxData. */
function cxFinishShopRowsForBackup() {
  const seen = new Map();
  const add = (r) => {
    const b = cxBackupShopRow(r);
    if (b && !seen.has(b.key)) seen.set(b.key, b);
  };
  const local = Array.isArray(S._shopServer) ? S._shopServer : (Array.isArray(S.shop) ? S.shop : []);
  local.forEach(add);
  try {
    const ledger = typeof cmShopServerList === "function" ? cmShopServerList() : null;
    if (Array.isArray(ledger)) ledger.forEach(add);
    else if (ledger && typeof ledger === "object") Object.values(ledger).forEach(add);
  } catch (e) {}
  return [...seen.values()];
}
function cxLiveShopByKey(rows) {
  const m = cxShopRowsByKey(rows || []);
  for (const r of rows || []) {
    if (r && r.id) m.set("__id:" + String(r.id), r);
  }
  return m;
}
function cxCurShopRow(byKey, want) {
  if (!want) return null;
  let cur = byKey.get(want.key);
  if (cur && cur.id) return cur;
  if (want.id) {
    const hit = byKey.get("__id:" + String(want.id));
    if (hit) return hit;
  }
  return cur || null;
}
function cxReadFinishShopBackup() {
  try {
    const raw = localStorage.getItem(CX_FINISH_BACKUP_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !Array.isArray(o.rows)) return null;
    return o;
  } catch (e) { return null; }
}
async function cxCaptureFinishShopBackup() {
  if ((typeof mzMode === "function" && mzMode() === "demo") || !(typeof S !== "undefined" && S.hh)) {
    return { ok: true, skipped: true, reason: "demo" };
  }
  const prev = cxReadFinishShopBackup();
  if (prev && prev.token && !prev.restoredAt && Date.now() - (prev.at || 0) < 4000) {
    return { ok: true, reused: true, n: prev.rows.length };
  }
  const rows = cxFinishShopRowsForBackup();
  const snap = {
    at: Date.now(),
    token: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()),
    hhId: S.hh && S.hh.id,
    shopRev: cxLedgerShopRev() ?? (S.hh && S.hh.shopping_rev),
    rows
  };
  try { localStorage.setItem(CX_FINISH_BACKUP_KEY, JSON.stringify(snap)); } catch (e) {}
  return { ok: true, n: rows.length, token: snap.token };
}
function cxProtectShopDuringRestore(ms) {
  const dur = ms == null ? 120000 : Number(ms);
  try { LS.set("cm_shop_edit", Date.now() + dur); } catch (e) {}
  try {
    cev(`(()=>{const until=Date.now()+${dur};try{localStorage.setItem("cx_finish_restore_until",String(until));}catch(e){}if(typeof markShopEdit==="function")markShopEdit();})()`);
  } catch (e) {}
}
function cxClearFinishShopBackup() {
  try { localStorage.removeItem(CX_FINISH_BACKUP_KEY); } catch (e) {}
}
function cxShopRowsByKey(rows) {
  const m = new Map();
  for (const r of rows || []) {
    if (!r) continue;
    const k = typeof cmShopKey === "function" ? cmShopKey(r) : "";
    if (k) m.set(k, r);
  }
  return m;
}
async function cxRestoreFinishShopBackup() {
  if (cxFinishUndoLock) return { ok: false, skipped: true, reason: "busy" };
  const snap = cxReadFinishShopBackup();
  if (!snap || !snap.rows.length) return { ok: false, reason: "no_backup" };
  if (snap.restoredAt) return { ok: true, idempotent: true, reason: "already_restored" };
  if ((typeof mzMode === "function" && mzMode() === "demo") || typeof mzCommitShopChange !== "function" || !(typeof S !== "undefined" && S.hh)) {
    return { ok: false, reason: "not_cloud" };
  }
  if (snap.hhId && S.hh && S.hh.id && String(snap.hhId) !== String(S.hh.id)) {
    return { ok: false, reason: "wrong_household" };
  }
  cxFinishUndoLock = true;
  let restored = 0, failed = 0, noop = 0;
  try {
    cxProtectShopDuringRestore(120000);
    let live = Array.isArray(S._shopServer) ? S._shopServer.slice() : (S.shop || []).slice();
    try {
      const ledger = typeof cmShopServerList === "function" ? cmShopServerList() : null;
      if (Array.isArray(ledger) && ledger.length) {
        const keys = new Set(live.map(r => (r && cmShopKey(r)) || ""));
        for (const r of ledger) {
          const k = r && cmShopKey(r);
          if (k && !keys.has(k)) live.push(r);
        }
      }
    } catch (e) {}
    let byKey = cxLiveShopByKey(live);
    for (const want of snap.rows) {
      const key = want.key;
      if (!key) continue;
      let cur = cxCurShopRow(byKey, want);
      const targetDone = !!want.done;
      if (!cur || !cur.id) {
        const row = { name: want.name, qty: want.qty, unit: want.unit, aisle: want.aisle || "Divers", done: targetDone, source: want.source || key };
        if (want.id) row.id = want.id;
        const res = await mzCommitShopChange(null, row, ["name", "qty", "unit", "done", "aisle", "source"], { immediate: true });
        if (res && res.ok) restored++;
        else failed++;
        if (res && res.ok && typeof mzShopRowOnServer === "function") {
          const srv = mzShopRowOnServer(res, key);
          if (srv) {
            const nk = cmShopKey(srv);
            byKey.set(nk, srv);
            if (srv.id) byKey.set("__id:" + String(srv.id), srv);
          }
        }
        continue;
      }
      const fields = [];
      const next = Object.assign({}, cur);
      if (!!cur.done !== targetDone) { next.done = targetDone; fields.push("done"); }
      if (String(cur.qty || "") !== String(want.qty || "")) { next.qty = want.qty || ""; fields.push("qty"); }
      if (String(cur.unit || "") !== String(want.unit || "")) { next.unit = want.unit || ""; fields.push("unit"); }
      if (String(cur.name || "") !== String(want.name || "")) { next.name = want.name; fields.push("name"); }
      if (!fields.length) { noop++; continue; }
      const res = await mzCommitShopChange(cur, next, fields, { immediate: true });
      if (res && res.ok) restored++; else failed++;
    }
    if (typeof cmCommitShop === "function" && sb && S.hh) {
      const batch = await cmCommitShop(sb, S.hh.id);
      if (typeof mzApplyShopCommit === "function") mzApplyShopCommit(batch);
      if (!batch || !batch.ok) failed += 1;
    }
    if (failed === 0) {
      snap.restoredAt = Date.now();
      try { localStorage.setItem(CX_FINISH_BACKUP_KEY, JSON.stringify(snap)); } catch (e) {}
    }
    return { ok: failed === 0, restored, failed, noop, total: snap.rows.length, retry: failed > 0 };
  } catch (e) {
    return { ok: false, restored, failed: failed + 1, error: (e && e.message) || "restore" };
  } finally {
    cxFinishUndoLock = false;
  }
}
function cxFinishUndoMessage(res) {
  if (!res) return "Courses remises comme avant.";
  if (res.idempotent) return "Restauration déjà effectuée.";
  if (res.reason === "no_backup") {
    return (typeof isLinked === "function" && isLinked())
      ? "Menu restauré. Aucune copie locale de secours — la liste repose sur le snapshot serveur."
      : "Courses remises comme avant.";
  }
  if (res.ok && res.failed === 0) return "Menu et liste (secours local) restaurés.";
  if (res.retry) return "Menu restauré. Réseau ou conflit : réessayez « Annuler » pour terminer la restauration.";
  if (res.restored > 0) return `Menu restauré. ${res.restored} ligne(s) rétablie(s) via secours local${res.failed ? `, ${res.failed} en attente` : ""}.`;
  return "Menu restauré. Secours local incomplet — vérifiez la synchronisation.";
}
function cxFinishMenuSnapshot() {
  try {
    const o = cj(`(()=>({
      checked: menu.checked || {},
      bought: menu.bought || {},
      missed: menu.missed || {},
      extras: menu.extras || [],
      trips: menu.trips || [],
      shopDays: menu.shopDays,
      shopBoughtUntil: menu.shopBoughtUntil
    }))()`);
    return o && typeof o === "object" ? o : {};
  } catch (e) { return {}; }
}
function cxCarnetHasLastFinish() {
  try {
    if (typeof CK === "undefined" || !CK.ready || typeof cev !== "function") return false;
    return !!cev("(()=>typeof lastFinish==='string'&&lastFinish.length>0)()");
  } catch (e) { return false; }
}
async function cxApplyServerFinishMenu(snap, opts) {
  if (!snap || typeof snap !== "object") {
    return { ok: false, menu: false, reason: "no_snapshot" };
  }
  const maxMs = opts && opts.maxMs != null ? Number(opts.maxMs) : 8000;
  const step = opts && opts.step != null ? Number(opts.step) : 200;
  const deadline = Date.now() + Math.max(step, maxMs);
  let lastReason = "carnet_unavailable";
  while (Date.now() < deadline) {
    if (typeof CK !== "undefined" && CK.ready && CK.frame && typeof cev === "function") {
      try {
        const ok = cev(`(()=>{if(typeof maisonneeRestoreFinishMenu!=="function")return false;return !!maisonneeRestoreFinishMenu(${JSON.stringify(snap)});})()`);
        if (ok) return { ok: true, menu: true, source: "server_snapshot" };
        lastReason = "restore_fn_failed";
        return { ok: false, menu: false, reason: lastReason };
      } catch (e) {
        lastReason = (e && e.message) || "eval_failed";
        return { ok: false, menu: false, reason: lastReason };
      }
    }
    await new Promise(r => setTimeout(r, step));
    lastReason = "carnet_unavailable";
  }
  return { ok: false, menu: false, reason: lastReason };
}
function cxFinishUndoMessageParts(server, menuRes, local) {
  const shopOk = !!(server && server.ok);
  const menuOk = !!(menuRes && menuRes.ok && menuRes.menu);
  const parts = [];
  if (server && server.reason === "ambiguous_token") {
    return "Annulation suspendue : un snapshot plus récent existe sur le serveur. Utilisez « Annuler » sans autre finalisation entre-temps, ou resynchronisez.";
  }
  if (server && server.reason === "no_token") {
    return local && local.ok
      ? "Liste locale rétablie. Aucun snapshot serveur actif."
      : "Aucun snapshot de courses actif à annuler.";
  }
  if (server && server.error === "expired") {
    parts.push("Snapshot serveur expiré (> 7 j).");
  } else if (server && !shopOk && server.error) {
    parts.push("Liste cloud non restaurée (" + (server.error || "erreur") + ").");
  } else if (shopOk) {
    if (server.idempotent) parts.push("Liste cloud : restauration déjà effectuée.");
    else {
      const nIns = server.inserted || 0;
      const nUpd = server.updated || 0;
      const conflicts = Array.isArray(server.conflicts) ? server.conflicts.length : 0;
      if (server.partial || conflicts > 0) {
        parts.push(`Liste cloud partielle (${nIns} ajoutée(s), ${nUpd} mise(s) à jour, ${conflicts} conflit(s) non écrasés).`);
      } else {
        parts.push(`Liste cloud restaurée (${nIns} ajoutée(s), ${nUpd} mise(s) à jour).`);
      }
    }
  }
  if (menuOk) {
    parts.push(menuRes.source === "local_lastFinish"
      ? "Menu Carnet restauré depuis cet appareil."
      : "Menu Carnet restauré depuis le snapshot serveur.");
  } else if (shopOk && server && server.menu_snapshot && Object.keys(server.menu_snapshot).length) {
    parts.push("Menu Carnet non restauré — ouvrez Repas/Carnet puis réessayez « Annuler ».");
  } else if (!menuOk && cxCarnetHasLastFinish()) {
    parts.push("Menu Carnet : restauration locale non confirmée.");
  }
  if (local && local.ok && !shopOk) {
    parts.push(cxFinishUndoMessage(local));
  }
  if (!parts.length) return cxFinishUndoMessage(local) || "Annulation terminée.";
  return parts.join(" ");
}
function cxFinishUndoMessageServer(server, menuRes, local) {
  return cxFinishUndoMessageParts(server, menuRes, local);
}
async function cxEnsureCarnetShopRow(hit) {
  if (!hit || hit.kind !== "carnet" || !hit.key) return null;
  if (hit.row && hit.row.id) return hit.row;
  const demo = (typeof mzMode === "function" && mzMode() === "demo") || (typeof repasDemoMode === "function" && repasDemoMode());
  if (demo || !mzCloudActive() || typeof mzCommitShopChange !== "function" || !(typeof S !== "undefined" && S.hh)) return null;
  const src = "carnet:" + hit.key;
  let row = (S.shop || []).find(r => r && String(r.source || "") === src);
  if (row && row.id) return row;
  const aisle = hit.r || "Divers";
  const line = { name: String(hit.name || "").trim() || hit.key, qty: "", unit: "", aisle, done: false, source: src };
  const res = await mzCommitShopChange(null, line, ["name", "qty", "unit", "done", "aisle", "source"], { immediate: true });
  if (!res || !res.ok) return null;
  row = (S.shop || []).find(r => r && String(r.source || "") === src);
  return row && row.id ? row : null;
}
async function cxEnsureManualShopRow(hit) {
  if (!hit || hit.kind !== "manual" || !hit.name) return null;
  if (hit.row && hit.row.id) return hit.row;
  if (!mzCloudActive() || typeof mzCommitShopChange !== "function") return null;
  const nk = cxNk(hit.name);
  let row = (S.shop || []).find(r => r && cxNk(r.name) === nk && !String(r.source || "").startsWith("carnet:"));
  if (row && row.id) return row;
  const line = { name: String(hit.name).trim(), qty: "", unit: "", aisle: "Divers", done: false, source: "x" };
  const res = await mzCommitShopChange(null, line, ["name", "qty", "unit", "done", "aisle", "source"], { immediate: true });
  if (!res || !res.ok) return null;
  row = (S.shop || []).find(r => r && cxNk(r.name) === nk && !String(r.source || "").startsWith("carnet:"));
  return row && row.id ? row : null;
}
// run one of the Carnet's own buttons (same code as a tap in the Carnet)
function cxStateClass(st){return ({"Proposé":"proposed","Gardé":"saved","En courses":"shopping","Courses faites":"purchased","Terminé":"completed"})[st]||"proposed";}
function cxStateLabel(st){return ({"Proposé":"👨‍🍳 Proposé","Gardé":"✓ Gardé","En courses":"🛒 En courses","Courses faites":"🧺 Acheté","Terminé":"⚑ Terminé"})[st]||"👨‍🍳 Proposé";}
function cclick(d) {
  const doc = CK.frame.contentDocument, b = doc.createElement("button");
  b.type = "button"; b.style.display = "none";
  for (const [k, v] of Object.entries(d)) b.dataset[k] = v;
  doc.body.appendChild(b); b.click(); b.remove();
}
const cxRemoved = new Map();
const cxTouched = new Map();
function cxNk(s) { return String(s || "").trim().toLowerCase(); }
/* Vidage volontaire : retirer chaque ligne cloud (y compris extras « x »), puis shopHold côté Carnet. */
async function mzVoluntaryShopClear() {
  if (typeof mzMode === "function" && mzMode() === "demo") {
    cclick({ act: "shopClearYes" });
    if (typeof S !== "undefined" && Array.isArray(S.shop)) {
      S.shop = [];
      if (typeof saveLocal === "function") saveLocal();
    }
    return { ok: true, demo: true };
  }
  const rows = ((typeof S !== "undefined" && S.shop) || []).slice();
  let bad = false;
  for (const row of rows) {
    if (!row || row.removed) continue;
    try {
      const res = typeof mzCommitShopChange === "function"
        ? await mzCommitShopChange(row, null, ["removed"])
        : await mzDropShopExtra(row.name);
      if (res && res.ok === false) bad = true;
    } catch (_) { bad = true; }
  }
  cclick({ act: "shopClearYes" });
  try {
    cev("if(typeof saveMenu==='function')saveMenu();");
    const p = CK.frame && CK.frame.contentWindow && CK.frame.contentWindow.eval("(async()=>{if(typeof pontSync==='function')await pontSync();})()");
    if (p && typeof p.then === "function") await Promise.race([p, new Promise(ok => setTimeout(ok, 8000))]);
  } catch (_) {}
  if (typeof mzApplyShopCommit === "function" && typeof cmCommitShop === "function" && sb && S.hh) {
    try {
      const res = await cmCommitShop(sb, S.hh.id);
      if (res && res.ok && typeof mzApplyShopCommit === "function") mzApplyShopCommit(res);
    } catch (_) {}
  } else if (typeof mzRefreshShopOverlay === "function") mzRefreshShopOverlay();
  if (typeof maisonneeHomePaint === "function") maisonneeHomePaint();
  return { ok: !bad };
}
window.mzVoluntaryShopClear = mzVoluntaryShopClear;
async function mzDropShopExtra(name) {
  const trimmed = String(name || "").trim();
  const k = cxNk(trimmed);
  if (!k) return { ok: false, message: "Nom vide" };
  if (typeof mzMode === "function" && mzMode() === "demo") {
    if (typeof S !== "undefined" && Array.isArray(S.shop)) {
      S.shop = S.shop.filter(r => !(r && cxNk(r.name) === k && !String(r.source || "").startsWith("carnet:")));
      if (typeof saveLocal === "function") saveLocal();
    }
    return { ok: true, demo: true };
  }
  try {
    if (CK && CK.ready) {
      try {
        cev(`(()=>{const t=${JSON.stringify(trimmed)};if(typeof shopNoteExtra==="function")shopNoteExtra(t,true);})()`);
      } catch (_) {}
    }
    if (typeof loadSb === "function") await loadSb();
    const hid = typeof S !== "undefined" && S.hh && S.hh.id;
    const row = ((typeof S !== "undefined" && S.shop) || []).find(r => {
      const src = String(r && r.source || "");
      return r && cxNk(r.name) === k && !src.startsWith("carnet:") && !src.startsWith("menu:");
    });
    if (typeof mzCommitShopChange !== "function") {
      return { ok: false, message: "Synchronisation des courses indisponible" };
    }
    const res = await mzCommitShopChange(row || { name: trimmed, source: "x" }, null, ["removed"]);
    if (!res || !res.ok) {
      if (res && res.message) console.warn("mzDropShopExtra", res.message);
      return res || { ok: false, message: "Suppression non enregistrée" };
    }
    if (typeof mzApplyShopCommit === "function") mzApplyShopCommit(res);
    if (hid && sb && typeof cmCommitShop === "function" && typeof cmHasShopPending === "function" && cmHasShopPending()) {
      const commit = await cmCommitShop(sb, hid);
      if (typeof mzApplyShopCommit === "function") mzApplyShopCommit(commit);
      if (!commit || !commit.ok) {
        return { ok: false, message: (commit && commit.message) || "Suppression non confirmée par le serveur" };
      }
    }
    if (CK && CK.ready) {
      try {
        cev(`(async()=>{if(typeof saveMenu==='function')saveMenu();if(typeof cloudNow==='function')await cloudNow();else if(typeof cloudPush==='function')cloudPush();})()`);
      } catch (_) {}
    }
    return res;
  } catch (e) {
    console.warn("mzDropShopExtra", e);
    return { ok: false, message: (e && e.message) || "Suppression impossible" };
  }
}
function cxSweepLocal() {
  const now = Date.now();
  for (const [k, t] of cxRemoved) if (t < now) cxRemoved.delete(k);
  for (const [k, t] of cxTouched) if (t < now) cxTouched.delete(k);
}
/**
 * Miroir one-way menu.checked pour le calcul d'ingrédients Carnet (shopping()).
 * SoT coches = shopping_items.done. E4.1 : conserve une écriture miroir (pas lecture seule) —
 * shopping() lit menu.checked ; sans ce miroir les coches Maisonnée n'affectent pas le calcul.
 * Ce n'est pas une 2e SoT Courses (UI Maisonnée = S.shop). No-op si CK absente.
 */
function cxSyncCarnetChecked(key, on) {
  if (!key || !(typeof CK !== "undefined" && CK && CK.ready)) return;
  try {
    cev(`(()=>{const k=${JSON.stringify(key)},on=${!!on};menu.checked=menu.checked||{};if(on)menu.checked[k]=true;else{delete menu.checked[k];if(menu.checkedQty)delete menu.checkedQty[k];}if(typeof touchMenuMapKey==="function")touchMenuMapKey("checked",k,on);if(typeof markShopEdit==="function")markShopEdit();})()`);
  } catch (_) {}
}
const CX_STABLE_COUNTS_KEY = "cx_last_stable_counts_v1";
const CX_DEGRADED_LS_KEY = "cx_degraded_courses_v1";
const CX_BOOT_ESCAPE_MS = 15000;
window.cxCoursesBootAt = window.cxCoursesBootAt || 0;
function cxLoadLastStableCounts() {
  try {
    const o = JSON.parse(sessionStorage.getItem(CX_STABLE_COUNTS_KEY) || "null");
    if (o && typeof o.nLeft === "number" && o.nLeft >= 0) return o;
  } catch (_) {}
  return null;
}
function cxRememberStableCounts(nLeft, total) {
  try {
    sessionStorage.setItem(CX_STABLE_COUNTS_KEY, JSON.stringify({ nLeft, total, at: Date.now() }));
  } catch (_) {}
}
function cxCoursesStableReady(cloudShopGate) {
  if (typeof cloudShopGate === "undefined") {
    cloudShopGate = typeof mzCloudActive === "function" && mzCloudActive()
      && typeof isLinked === "function" && isLinked()
      && (!CK.shopSynced || CK.shopSyncErr || (typeof mzShopCloudPending === "function" && mzShopCloudPending()));
  }
  return !!(CK && CK.ready && CK.shopLive && !cloudShopGate);
}
function cxCoursesBootTimedOut() {
  if (!window.cxCoursesBootAt) return false;
  return Date.now() - window.cxCoursesBootAt >= CX_BOOT_ESCAPE_MS;
}
function cxCoursesDegradedOn() {
  try { return sessionStorage.getItem(CX_DEGRADED_LS_KEY) === "1"; } catch (_) { return false; }
}
function cxCoursesSetDegraded(on) {
  try {
    if (on) sessionStorage.setItem(CX_DEGRADED_LS_KEY, "1");
    else sessionStorage.removeItem(CX_DEGRADED_LS_KEY);
  } catch (_) {}
}
function cxCoursesDegradedListReady() {
  return cxCoursesDegradedOn() && !!(CK && CK.ready && CK.shopLive);
}
function cxCoursesBootShell(trips, opts) {
  opts = opts || {};
  const last = cxLoadLastStableCounts();
  const hint = last
    ? `<p class="muted small" role="status">Dernière liste connue sur cet appareil : ${last.nLeft} article${last.nLeft > 1 ? "s" : ""} à prendre (non confirmée tant que la sync n'est pas terminée).</p>`
    : `<p class="muted small" role="status">Préparation de la liste de courses…</p>`;
  const timed = cxCoursesBootTimedOut();
  const escape = `<div class="card" style="margin-top:12px" role="status"><p class="muted small">${timed ? "La synchronisation prend plus de temps que prévu." : "Vous pouvez attendre la fin de la synchronisation ou utiliser une liste provisoire."}</p>
    <div class="btns" style="margin-top:8px"><button type="button" class="btn" data-act="cxBootRetry">↻ Réessayer la synchronisation</button>
    <button type="button" class="btn" data-act="cxBootDegraded">${cxCoursesDegradedOn() ? "Actualiser la liste provisoire" : "Afficher une liste provisoire"}</button></div>
    <p class="muted small" style="margin-top:8px"><a class="btn linkbtn" href="${typeof CARNET_URL !== "undefined" ? CARNET_URL : "#"}">📖 Ouvrir le Carnet</a></p></div>`;
  const degradedWarn = opts.degraded
    ? `<div class="card warn" role="status"><strong>Liste provisoire</strong><p class="small">Synchronisation du carnet incomplète : les quantités et coches peuvent différer du foyer. Le chiffre affiché n'est pas définitif.</p></div>`
    : "";
  return hint + escape + degradedWarn + cxHistTile(trips);
}
/** Masquage « J'ai déjà » : source de vérité = shopping_items.have_until (S.shop / overlay). */
function cxShopHaveActiveForKey(key) {
  const k = String(key || "");
  if (!k) return null;
  if (typeof mzShopHaveForCarnetKey === "function") {
    const cloud = mzShopHaveForCarnetKey(k);
    if (cloud === true) return true;
    if (cloud === false) return false;
  }
  try {
    const rows = typeof cxOverlayShop === "function" ? cxOverlayShop()
      : ((typeof S !== "undefined" && Array.isArray(S.shop)) ? S.shop : []);
    const row = rows.find(r => r && String(r.source || "") === "carnet:" + k);
    if (row && typeof mzShopHaveActive === "function") return !!mzShopHaveActive(row);
    if (row) {
      const u = row.have_until;
      if (u == null || u === "") return false;
      const t = Date.parse(u);
      return !Number.isNaN(t) && t >= Date.now();
    }
  } catch (_) {}
  return null;
}
function cxItemHiddenByHaveKey(key) {
  if (!key) return false;
  if (CK && CK.ready) {
    const touch = cxMenuMapTouchActive("have", key);
    if (touch === true) return true;
    if (touch === false) return false;
  }
  const shopHave = cxShopHaveActiveForKey(key);
  if (shopHave === true) return true;
  if (shopHave === false) return false;
  if (!(CK && CK.ready)) return false;
  try { return !!cj(`(()=>{const i=${JSON.stringify({ key: String(key) })};return typeof isHave==="function"&&isHave(i);})()`); } catch (_) { return false; }
}
function cxHaveFailureMessage(res) {
  const r = res && typeof res === "object" ? res : {};
  if (r.reason === "cloud_first" || r.reason === "save_blocked") return "Enregistrement refusé : vérifiez la connexion ou réessayez.";
  if (r.reason === "storage") return "Mémoire du téléphone pleine : impossible d'enregistrer sur cet appareil.";
  if (r.reason === "verify" || r.reason === "save_failed") return "L'action n'a pas été enregistrée localement. Réessayez.";
  if (r.reason === "not_ready") return "Action impossible : le carnet n'est pas prêt. Réessayez dans un instant.";
  return "Impossible d'enregistrer « J'ai déjà » sur le carnet.";
}
function cxHaveSuccessMessage(res) {
  const r = res && typeof res === "object" ? res : {};
  if (r.cloud === "confirmed") return "Retiré de la liste et synchronisé sur le carnet partagé.";
  if (r.cloud === "queued" || r.cloud === "pending") return "Retiré sur cet appareil. Synchronisation du carnet en cours…";
  if (r.cloud === "offline") return "Retiré sur cet appareil. Synchronisation quand le réseau reviendra.";
  if (r.local) return "Retiré de la liste sur cet appareil.";
  return "Retiré de la liste : vous l'avez déjà.";
}
async function cevAsync(expr) {
  if (!CK.frame?.contentWindow) return null;
  try {
    const p = CK.frame.contentWindow.eval(expr);
    if (p && typeof p.then === "function") return await p;
    return p;
  } catch (e) { return { ok: false, reason: "eval", message: String(e && e.message || e) }; }
}
function cxTodayYmd() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + m + "-" + day;
}
/** Date limite « J'ai déjà » sans dépendre de l'iframe (shopDays parent → today). */
function cxHaveUntilYmd() {
  if (CK && CK.ready) {
    try {
      const v = cj(`typeof haveUntil==="function"?haveUntil():(typeof ymd==="function"?ymd(new Date()):null)`);
      if (v && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return String(v);
    } catch (_) {}
  }
  try {
    const days = (typeof S !== "undefined" && S.carnetPlan && Array.isArray(S.carnetPlan.shopDays))
      ? S.carnetPlan.shopDays : null;
    if (days && days.length) {
      const sorted = days.map(d => String(d || "").slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      if (sorted.length) return sorted[sorted.length - 1];
    }
  } catch (_) {}
  return cxTodayYmd();
}
/**
 * Miroir one-way menu.have (compat anciens clients) — jamais source de vérité.
 * Uniquement si CK est prête ; have_until reste la vérité Courses.
 */
function cxMirrorHaveMenuCompat(key, undo, ymdUntil) {
  if (!(CK && CK.ready) || !key) return;
  try {
    cev(`(()=>{
      const k=${JSON.stringify(String(key))},undo=${!!undo},u=${JSON.stringify(ymdUntil || null)};
      const before=Object.assign({},menu.have||{});
      menu.have=Object.assign({},menu.have||{});
      if(undo){delete menu.have[k];if(typeof touchMenuMapKey==="function")touchMenuMapKey("have",k,false);}
      else if(u){menu.have[k]=u;if(typeof touchMenuMapKey==="function")touchMenuMapKey("have",k,true);
        for(const x in menu.have)if(menu.have[x]<ymd(new Date()))delete menu.have[x];}
      if(typeof cmNoteField==="function")cmNoteField("have",before,menu.have);
      if(typeof saveMenu==="function")saveMenu(0);
    })()`);
  } catch (_) {}
}
async function cxSetHaveUntilCloud(key, undo) {
  const k = String(key || "");
  if (!k) return { ok: false, reason: "no_key" };
  const ymdUntil = undo ? null : cxHaveUntilYmd();

  if (typeof mzShopSetHaveUntil === "function") {
    let hit = cxShopRowForRef("k:" + k);
    if (!hit || !hit.row || !hit.row.id) {
      const name = (hit && hit.name) || k;
      await cxEnsureCarnetShopRow(hit || { kind: "carnet", key: k, name });
    }
    const res = await mzShopSetHaveUntil(k, ymdUntil);
    if (res && res.ok !== false) {
      /* E4 : plus de miroir menu.have après RPC réussie — have_until seul SoT. */
      return Object.assign({ ymd: ymdUntil }, res);
    }
    if (res && res.reason === "no_row" && CK && CK.ready) {
      try {
        if (undo) cclick({ act: "haveUndo", k });
        else cclick({ act: "haveIt", k });
        return { ok: true, local: true, reason: "menu_fallback_no_row" };
      } catch (_) {}
    }
    return res || { ok: false, reason: "rpc" };
  }

  if (CK && CK.ready) {
    try {
      if (undo) cclick({ act: "haveUndo", k });
      else cclick({ act: "haveIt", k });
      return { ok: true, local: true, reason: "menu_only" };
    } catch (_) {
      return { ok: false, reason: "ck_click" };
    }
  }
  return { ok: false, reason: "no_rpc_no_ck" };
}
/** Mutation menu.have — secours offline uniquement (vérité = have_until quand RPC dispo). */
function cxMutateHave(key, undo) {
  if (!CK.ready || !key) return { ok: false, reason: "not_ready" };
  try {
    const res = cev(`(()=>{
      const k=${JSON.stringify(String(key))},undo=${!!undo};
      if(!k)return {ok:false,reason:"bad_key"};
      if(typeof mzCloudFirst!=="undefined"&&mzCloudFirst&&!mzCloudFirst.canWriteMetier())return {ok:false,reason:"cloud_first"};
      const before=Object.assign({},menu.have||{});
      menu.have=Object.assign({},menu.have||{});
      if(undo){
        delete menu.have[k];
        if(typeof touchMenuMapKey==="function")touchMenuMapKey("have",k,false);
      }else{
        const u=typeof haveUntil==="function"?haveUntil():ymd(new Date());
        menu.have[k]=u;
        if(typeof touchMenuMapKey==="function")touchMenuMapKey("have",k,true);
        for(const x in menu.have)if(menu.have[x]<ymd(new Date()))delete menu.have[x];
      }
      if(typeof cmNoteField==="function")cmNoteField("have",before,menu.have);
      const saveRes=typeof saveMenu==="function"?saveMenu():{ok:false,reason:"save_failed"};
      if(!saveRes||saveRes.ok!==true)return Object.assign({ok:false,reason:(saveRes&&saveRes.reason)||"save_failed"},saveRes||{});
      const active=!undo;
      const hasKey=!!(menu.have&&menu.have[k]);
      if(active!==hasKey)return {ok:false,reason:"verify"};
      return {ok:true,local:true,cloud:(saveRes.cloud||"none"),until:menu.have[k]||null,undo};
    })()`);
    if (res && typeof res === "object") return res;
    return { ok: false, reason: "save_failed" };
  } catch (_) { return { ok: false, reason: "eval" }; }
}
/**
 * « J'ai déjà » → shopping_items.have_until via ledger/RPC.
 * Ne dépend plus de CK.ready. Offline : intention ledger (pending) + overlay local.
 */
async function cxPushHaveMenuCloud(key, undo) {
  if (typeof mzMode === "function" && mzMode() === "demo") return { cloud: "demo" };
  if (typeof mzShopSetHaveUntil !== "function") {
    if (CK && CK.ready) {
      const res = await cxSetHaveUntilCloud(key, undo);
      if (res && res.ok !== false) return { cloud: "local", reason: res.reason || "menu_only" };
      return { cloud: "failed", reason: (res && res.reason) || "menu_only" };
    }
    return { cloud: "skipped", reason: "no_rpc" };
  }
  const res = await cxSetHaveUntilCloud(key, undo);
  if (res && res.local) return { cloud: "local", reason: res.reason };
  if (res && res.ok !== false) {
    const offline = typeof mzCloudActive === "function" && !mzCloudActive();
    if (offline) return { cloud: "queued", rpc: true, offline: true };
    if (res.pending || res.queued) return { cloud: "queued", rpc: true };
    return { cloud: "confirmed", rpc: true };
  }
  return { cloud: "failed", reason: (res && res.reason) || "rpc", message: res && res.message };
}
function cxPaintCoursesStats(nLeft, nDone, nTotal, nSel) {
  const root = document.querySelector("#view");
  if (!root) return;
  const stats = root.querySelector(".cx-ultimate-stats");
  if (stats) {
    const str = stats.querySelectorAll("strong");
    if (str[0]) str[0].textContent = String(nLeft);
    if (str[1]) str[1].textContent = String(nDone);
    if (str[2] && nSel != null) str[2].textContent = String(nSel);
  }
  const prog = root.querySelector(".cx-ultimate-progress span");
  if (prog && nTotal) prog.style.width = Math.round(nDone / nTotal * 100) + "%";
  const jump = root.querySelector(".cx-jump span");
  if (jump) {
    jump.textContent = nTotal
      ? (nLeft ? `${nLeft} article${nLeft > 1 ? "s" : ""} à prendre` : "tout est dans le caddie ✓")
      : "liste vide";
  }
  const listH = root.querySelector(".cx-list-h span");
  if (listH && nTotal) {
    listH.textContent = nLeft ? `${nLeft} à prendre` + (nDone ? ` · ${nDone} dans le caddie` : "") : "tout est pris" + (nDone ? ` · ${nDone} dans le caddie` : "");
  }
  const cxProg = root.querySelector(".cx-progress");
  if (cxProg && nTotal) {
    const lab = cxProg.querySelector(".cx-progress-label");
    if (lab) {
      const st = lab.querySelector("strong");
      const sp = lab.querySelector("span");
      if (st) st.textContent = `🛒 ${nDone} acheté${nDone > 1 ? "s" : ""}`;
      if (sp) sp.textContent = `${nLeft} restant${nLeft > 1 ? "s" : ""} · ${nTotal} au total`;
    }
    const tr = cxProg.querySelector(".cx-progress-track span");
    if (tr) tr.style.width = Math.round(nDone / nTotal * 100) + "%";
  }
}
function cxUpsertHavePanelRow(key, name, qt, remove) {
  let det = document.getElementById("cxHave");
  if (remove) {
    if (!det) return;
    det.querySelectorAll(`button[data-act="cxHaveUndo"][data-v="${CSS.escape(String(key))}"]`).forEach(b => b.closest(".cx-item")?.remove());
    const n = det.querySelectorAll(".cx-item").length;
    const sum = det.querySelector("summary");
    if (sum) sum.textContent = n ? `Déjà à la maison (${n})` : "Déjà à la maison";
    if (!n && det.open) det.open = false;
    return;
  }
  if (!det) {
    const anchor = document.querySelector("#cxList");
    if (!anchor) return;
    det = document.createElement("details");
    det.className = "card";
    det.id = "cxHave";
    det.style.marginTop = "16px";
    det.open = true;
    det.innerHTML = `<summary class="muted">Déjà à la maison (1)</summary>
      <div style="display:flex;justify-content:flex-end;margin-top:6px"><button type="button" class="btn ghost" data-act="cxHaveClose" aria-label="Refermer la liste">✕ Refermer</button></div>
      <div class="list" style="margin-top:8px"></div>`;
    anchor.parentNode?.insertBefore(det, anchor.nextSibling);
    cxHaveOpen = true;
  } else det.open = true;
  const list = det.querySelector(".list");
  if (!list || list.querySelector(`button[data-v="${CSS.escape(String(key))}"]`)) return;
  const row = document.createElement("div");
  row.className = "cx-item";
  row.innerHTML = `<span class="nm muted">${esc(name || "")}</span><span class="q">${esc(qt || "")}</span><span style="display:flex;flex-direction:column;gap:6px;flex:none"><button type="button" class="cx-have" data-act="cxHaveUndo" data-v="${esc(String(key))}">Remettre</button><button type="button" class="cx-have" data-act="cxHaveDrop" data-v="${esc(String(key))}">Retirer</button></span>`;
  list.appendChild(row);
  const sum = det.querySelector("summary");
  const n = list.querySelectorAll(".cx-item").length;
  if (sum) sum.textContent = `Déjà à la maison (${n})`;
}
function cxFindShopCartList() {
  const root = document.querySelector("#view");
  if (!root) return null;
  for (const h of root.querySelectorAll("p.group-h")) {
    if (!/Dans le caddie/i.test(h.textContent || "")) continue;
    const n = h.nextElementSibling;
    if (n && n.classList && n.classList.contains("list")) return n;
  }
  return null;
}
function cxShopRowForBtn(btn) {
  return btn && btn.closest ? btn.closest(".cx-item") : null;
}
function cxRelocateShopRow(row, ref, wantDone) {
  if (!row || !ref) return true;
  const cart = cxFindShopCartList();
  const inCart = !!(cart && cart.contains(row));
  if (!!wantDone === inCart) return true;
  if (wantDone) {
    if (!cart) return false;
    cart.appendChild(row);
    return true;
  }
  const foldList = row.closest(".cx-fold-body")?.querySelector(".list");
  if (foldList) {
    foldList.appendChild(row);
    return true;
  }
  const anchor = document.getElementById("cxList");
  if (!anchor) return false;
  let wrap = anchor.nextElementSibling;
  if (!wrap || !wrap.classList?.contains("list")) {
    wrap = document.createElement("div");
    wrap.className = "list cx-remote-todo-fallback";
    anchor.insertAdjacentElement("afterend", wrap);
  }
  wrap.appendChild(row);
  return true;
}
function cxApplyRemoteHavePaint() {
  if (typeof screen === "undefined" || screen !== "app" || view !== "courses") return false;
  let moved = 0;
  /* Peinture depuis S.shop / overlay — indépendante de CK.ready. */
  try {
    const rows = typeof cxOverlayShop === "function" ? cxOverlayShop()
      : ((typeof S !== "undefined" && Array.isArray(S.shop)) ? S.shop : []);
    for (const r of rows) {
      const src = String(r && r.source || "");
      if (!src.startsWith("carnet:")) continue;
      const key = src.slice(7);
      const hide = typeof mzShopHaveActive === "function" ? !!mzShopHaveActive(r)
        : (() => {
          const u = r.have_until;
          if (u == null || u === "") return false;
          const t = Date.parse(u);
          return !Number.isNaN(t) && t >= Date.now();
        })();
      cxApplyHaveVisual(key, hide);
      if (hide) {
        moved++;
        cxUpsertHavePanelRow(key, r.name || key, r.qty || "", false);
      } else {
        cxUpsertHavePanelRow(key, "", "", true);
      }
    }
  } catch (_) {}
  if (CK && CK.ready && (cxCoursesStableReady() || cxCoursesDegradedListReady())) {
    let D;
    try { D = cxData(); } catch (_) { D = null; }
    if (D) {
      for (const i of D.items || []) {
        if (!i || !i.key) continue;
        const hide = cxItemHiddenByHaveKey(i.key);
        cxApplyHaveVisual(i.key, hide);
        if (hide) moved++;
        const haveEntry = (D.have || []).find(h => h && h.key === i.key);
        if (hide && haveEntry) cxUpsertHavePanelRow(i.key, i.n || haveEntry.n, i.qt || haveEntry.qt, false);
      }
    }
  }
  if (typeof window.mzShopPerf === "object") window.mzShopPerf.remoteHavePaint = (window.mzShopPerf.remoteHavePaint || 0) + 1;
  return moved > 0;
}
if (typeof window !== "undefined") window.cxApplyRemoteHavePaint = cxApplyRemoteHavePaint;
function cxApplyRemoteShopPaint() {
  if (typeof screen === "undefined" || screen !== "app" || view !== "courses") return false;
  if (!cxCoursesStableReady() && !cxCoursesDegradedListReady()) return false;
  let D;
  try { D = cxData(); } catch (_) { return false; }
  if (!D) return false;
  const items = Array.isArray(D.items) ? D.items : [];
  const extras = Array.isArray(D.extras) ? D.extras : [];
  let needFull = false;
  const applyRef = (ref, on) => {
    const qRef = ref.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const btns = document.querySelectorAll(`button[data-act="cxTick"][data-v="${qRef}"]`);
    if (!btns.length) { needFull = true; return; }
    btns.forEach(btn => {
      const row = cxShopRowForBtn(btn);
      const wasOn = btn.getAttribute("aria-pressed") === "true";
      cxApplyTickVisual(btn, ref, !!on);
      if (!!on !== wasOn && row && !cxRelocateShopRow(row, ref, !!on)) needFull = true;
    });
  };
  for (const i of items) applyRef("k:" + i.key, !!i.on);
  /* Ajoutés à la main : retrouvés par leur nom, et leur repère remis à jour. */
  for (const x of extras) {
    const name = cxRowName(x.t);
    const btns = Array.from(document.querySelectorAll('button[data-act="cxTick"][data-v^="x:"]'))
      .filter(b => b.closest(".cx-item")?.dataset.mzShopName === name);
    if (!btns.length) { needFull = true; continue; }
    btns.forEach(btn => {
      const ref = "x:" + x.ix, row = cxShopRowForBtn(btn);
      const wasOn = btn.getAttribute("aria-pressed") === "true";
      btn.dataset.v = ref;
      cxApplyTickVisual(btn, ref, !!x.on);
      if (!!x.on !== wasOn && row && !cxRelocateShopRow(row, ref, !!x.on)) needFull = true;
    });
  }
  cxApplyRemoteHavePaint();
  if (needFull) {
    if (typeof window.mzShopPerf === "object") window.mzShopPerf.remoteShopFallbackFull++;
    return false;
  }
  const todo = items.filter(i => !i.on && !cxItemHiddenByHaveKey(i.key));
  const todoX = extras.filter(x => !x.on);
  const doneN = items.filter(i => i.on).length + extras.filter(x => x.on).length;
  const total = items.length + extras.length;
  const nLeft = todo.length + todoX.length;
  cxPaintCoursesStats(nLeft, doneN, total, (D.days || []).filter(x => x.on).length);
  if (cxCoursesStableReady()) cxRememberStableCounts(nLeft, total);
  if (typeof window.mzShopPerf === "object") {
    window.mzShopPerf.remoteShopPaint = (window.mzShopPerf.remoteShopPaint || 0) + 1;
    if (typeof window.mzShopPerfMarkRt === "function") window.mzShopPerfMarkRt("shop_paint");
  }
  return true;
}
if (typeof window !== "undefined") window.cxApplyRemoteShopPaint = cxApplyRemoteShopPaint;
function cxApplyHaveVisual(key, isHave) {
  if (!key) return;
  const ref = "k:" + key;
  const escRef = ref.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  document.querySelectorAll(`.cx-item`).forEach(row => {
    const tick = row.querySelector(`button[data-act="cxTick"][data-v="${escRef}"]`);
    if (!tick) return;
    row.hidden = !!isHave;
    const hb = row.querySelector(".cx-have");
    if (hb) hb.hidden = !!isHave;
  });
  if (isHave) cxHaveOpen = true;
}
function cxRefTouched(ref) {
  const t = cxTouched.get(ref);
  return !!(t && t > Date.now());
}
function cxMenuMapTouchActive(field, key) {
  try {
    return cj(`(()=>{if(typeof menuMapTouchSnap!=="function")return null;const e=menuMapTouchSnap()[${JSON.stringify(String(field) + ":" + String(key))}];if(!e||Date.now()-e.at>90000)return null;return !!e.active;})()`);
  } catch (_) { return null; }
}
function cxShopEditingNow() {
  try { return !!cj(`typeof cmShopEditingNow==="function"&&cmShopEditingNow()`); } catch (_) { return false; }
}
/** Fusion menu.checked vs shopping_items.done (ligne cloud). Conflit hors garde 45s → done gagne. */
function cxMergeCloudChecked(menuOn, shopOn, rowId) {
  const menu = !!menuOn;
  const shop = !!shopOn;
  const guard = rowId && typeof window.mzShopDoneLocalGuard === "function" && window.mzShopDoneLocalGuard(rowId);
  if (guard) return shop || menu;
  if (menu === shop) return shop;
  return shop;
}
function cxCoursesShopFlushRollback(rollbacks, opts) {
  if (!Array.isArray(rollbacks)) return;
  for (const rb of rollbacks) {
    const src = String(rb.source || "");
    if (!src.startsWith("carnet:")) continue;
    const key = src.slice(7);
    const ref = "k:" + key;
    const on = !!rb.done;
    try { cxSyncCarnetChecked(key, on); } catch (_) {}
    try { cxTouched.delete(ref); } catch (_) {}
    if (typeof document !== "undefined") {
      const qRef = ref.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      document.querySelectorAll(`button[data-act="cxTick"][data-v="${qRef}"]`).forEach(btn => {
        cxApplyTickVisual(btn, ref, on);
      });
    }
  }
  if (opts && opts.fromServer && typeof softRender === "function") softRender();
}
if (typeof window !== "undefined") window.mzCoursesShopFlushRollback = cxCoursesShopFlushRollback;
function cxApplyTickVisual(btn, ref, on) {
  if (!btn || !ref) return;
  const row = btn.closest(".cx-item");
  const next = !!on;
  const labelBase = (row?.querySelector(".cx-name")?.textContent || "").trim();
  btn.setAttribute("aria-pressed", String(next));
  btn.setAttribute("aria-label", (next ? "Retirer du caddie" : "Dans le caddie") + (labelBase ? " : " + labelBase : ""));
  if (row) {
    row.classList.toggle("done", next);
    if (!next && String(ref).startsWith("k:") && !row.querySelector(".cx-have")) {
      const key = ref.slice(2);
      const haveBtn = document.createElement("button");
      haveBtn.type = "button";
      haveBtn.className = "cx-have";
      haveBtn.dataset.act = "cxHave";
      haveBtn.dataset.v = key;
      haveBtn.textContent = "J'ai déjà";
      row.appendChild(haveBtn);
    }
    if (next) {
      const have = row.querySelector(".cx-have");
      if (have) have.remove();
    }
  }
}
/* Articles saisis à la main : la position dans la liste change (autre téléphone, synchro).
   Le geste suit le NOM affiché sur la ligne, jamais une position périmée. */
const cxRowName = s => String(s || "").trim().toLocaleLowerCase("fr");
function cxExtraIxFor(el) {
  const name = el && el.closest(".cx-item")?.dataset.mzShopName;
  if (!name) return -1;
  let extras = [];
  try { extras = cxData().extras || []; } catch (_) {}
  if (extras.length) {
    const hit = extras.find(x => cxRowName(x.t) === name);
    return hit ? hit.ix : -1;
  }
  return cxShopManualOverlayRows().findIndex(r => cxRowName(r.name) === name);
}
function cxOptimisticTick(btn, ref) {
  if (!btn || !ref) return null;
  const prevOn = btn.getAttribute("aria-pressed") === "true";
  const nextDone = !prevOn;
  cxApplyTickVisual(btn, ref, nextDone);
  const refStr = String(ref);
  cxTouched.set(refStr, Date.now() + 8e3);
  if (typeof window.mzShopPerf === "object") {
    window.mzShopPerf.ticks.push({ phase: "touch", ref: refStr, t: (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now() });
  }
  return { prevOn, nextDone };
}
/** Résout une ligne Courses depuis S.shop (vérité) ; cxData/CK optionnels. */
function cxShopManualOverlayRows() {
  const shop = (typeof S !== "undefined" && Array.isArray(S.shop)) ? S.shop : [];
  return shop.filter(r => {
    if (!r || !r.name) return false;
    const src = String(r.source || "");
    return !src.startsWith("carnet:") && !src.startsWith("menu:");
  });
}
function cxShopRowForRef(ref, D) {
  if (!ref) return null;
  const shop = (typeof S !== "undefined" && Array.isArray(S.shop)) ? S.shop : [];
  if (String(ref).startsWith("k:")) {
    const key = ref.slice(2);
    let name = key;
    let on = false;
    try {
      if (D == null && typeof CK !== "undefined" && CK && CK.ready) {
        try { D = cxData(); } catch (_) { D = null; }
      }
      if (D && Array.isArray(D.items)) {
        const item = D.items.find(i => i && i.key === key);
        if (item) {
          name = item.n || key;
          on = !!item.on;
        }
      }
    } catch (_) {}
    const row = shop.find(r => r && String(r.source || "") === "carnet:" + key) || null;
    if (row) {
      on = !!row.done;
      name = row.name || name;
    }
    return { ref, kind: "carnet", key, on, row, name };
  }
  if (String(ref).startsWith("x:")) {
    const ix = Number(ref.slice(2));
    let x = null;
    try {
      if (D == null && typeof CK !== "undefined" && CK && CK.ready) {
        try { D = cxData(); } catch (_) { D = null; }
      }
      if (D && Array.isArray(D.extras) && D.extras[ix]) x = D.extras[ix];
    } catch (_) {}
    if (!x) {
      const extras = cxShopManualOverlayRows();
      const row = extras[ix];
      if (!row) return null;
      return { ref, kind: "manual", on: !!row.done, row, name: row.name };
    }
    let row = x.id && shop.find(r => r && r.id === x.id) || null;
    if (!row) {
      const nk = cxNk(x.t || x.name);
      row = shop.find(r => r && cxNk(r.name) === nk && !String(r.source || "").startsWith("carnet:") && !String(r.source || "").startsWith("menu:")) || null;
    }
    return { ref, kind: "manual", on: !!(x.on != null ? x.on : (row && row.done)), row, name: x.t || x.name || (row && row.name) };
  }
  return null;
}
function cxRollbackTick(btn, ref, prevOn, hit) {
  cxApplyTickVisual(btn, ref, prevOn);
  try { cxTouched.delete(String(ref)); } catch (_) {}
  if (hit && hit.kind === "carnet" && hit.key) {
    try { cxSyncCarnetChecked(hit.key, prevOn); } catch (_) {}
    cxPatchShopDone(ref);
  } else if (hit && hit.row && hit.row.id && typeof S !== "undefined" && Array.isArray(S.shop)) {
    for (const r of S.shop) if (r && r.id === hit.row.id) r.done = prevOn;
    cxPatchShopDone(ref);
  }
}
async function cxTickShop(ref, tickCtx, btn) {
  const prevOn = tickCtx && Object.prototype.hasOwnProperty.call(tickCtx, "prevOn") ? !!tickCtx.prevOn : null;
  const nextDone = tickCtx && Object.prototype.hasOwnProperty.call(tickCtx, "nextDone") ? !!tickCtx.nextDone : null;
  let hit = cxShopRowForRef(ref);
  if (!hit) return null;
  if (nextDone === null) return null;
  if (btn && (!hit.name || hit.name === hit.key)) {
    try {
      const domName = btn.closest(".cx-item")?.querySelector(".cx-name")?.textContent?.trim();
      if (domName) hit.name = domName;
    } catch (_) {}
  }
  /* Miroir menu.checked seulement si CK prête — ne bloque jamais la coche cloud. */
  if (hit.kind === "carnet" && hit.key) cxSyncCarnetChecked(hit.key, nextDone);
  if (!hit.row || !hit.row.id) {
    if (hit.kind === "carnet") hit.row = await cxEnsureCarnetShopRow(hit);
    else if (hit.kind === "manual") hit.row = await cxEnsureManualShopRow(hit);
  }
  if (!hit.row || !hit.row.id) {
    if (hit.kind === "carnet" && hit.key && prevOn !== null) cxSyncCarnetChecked(hit.key, prevOn);
    return null;
  }
  const demo = (typeof mzMode === "function" && mzMode() === "demo") || (typeof repasDemoMode === "function" && repasDemoMode());
  if (demo) {
    for (const r of S.shop) if (r && r.id === hit.row.id) r.done = nextDone;
    if (hit.kind === "carnet") cxSyncCarnetChecked(hit.key, nextDone);
    else if (typeof CK !== "undefined" && CK && CK.ready) {
      try { cclick({ act: "storeTick", s: ref }); } catch (_) {}
    }
    return true;
  }
  if (typeof patch === "function") {
    /* E3 : done manuels = shopping_items uniquement (plus de double-write menu.extras). */
    const ok = await patch("shop", hit.row.id, { done: nextDone });
    if (!ok) {
      cxRollbackTick(btn, ref, prevOn, hit);
      return false;
    }
    return true;
  }
  if (prevOn !== null) cxRollbackTick(btn, ref, prevOn, hit);
  return false;
}
function cxPatchShopDone(ref, forcedOn) {
  if (typeof S === "undefined" || !Array.isArray(S.shop)) return;
  try {
    const hit = cxShopRowForRef(ref);
    let on = forcedOn;
    if (on === undefined) {
      on = !!(hit && hit.row ? hit.row.done : hit && hit.on);
      if (hit && hit.kind === "carnet" && hit.key && typeof CK !== "undefined" && CK && CK.ready && CK.shopLive) {
        try { on = !!cj(`!!(menu.checked||{})[${JSON.stringify(hit.key)}]`); } catch (_) {}
      }
    }
    if (hit && hit.row && hit.row.id) {
      for (const r of S.shop) if (r && r.id === hit.row.id) r.done = !!on;
      return;
    }
    if (String(ref || "").startsWith("k:")) {
      const key = ref.slice(2);
      for (const r of S.shop) if (r && String(r.source || "") === "carnet:" + key) r.done = !!on;
    }
  } catch (e) {}
}
function cxFinishCartSnapshot() {
  try {
    const D = cxData();
    if (!D) return [];
    const cart = [];
    for (const i of D.items || []) {
      if (!i) continue;
      cart.push({ kind: "carnet", key: i.key, name: i.n, done: !!i.on, qty: i.qt, r: i.r });
    }
    for (const x of D.extras || []) {
      if (!x || !x.t) continue;
      cart.push({ kind: "manual", name: x.t, done: !!x.on, id: x.id, r: x.r });
    }
    return cart;
  } catch (_) { return []; }
}
function cxPrepareFinishInCarnet(cart) {
  if (!CK.ready || !cart || !cart.length) return;
  try { cev(`(()=>{if(typeof maisonneePrepareFinishFromParent==="function")maisonneePrepareFinishFromParent(${JSON.stringify(cart)});})()`); } catch (_) {}
}
function cxResetShopExtra(name) {
  const k = cxNk(name);
  if (!k || typeof S === "undefined" || !Array.isArray(S.shop)) return;
  for (const r of S.shop) {
    const src = String(r.source || "");
    if (!src.startsWith("carnet:") && !src.startsWith("menu:") && cxNk(r.name) === k) r.done = false;
  }
}
function cxEnsureShopExtras() {
  /* E3 : liste manuels = S.shop ⊕ registre. menu.extras = lecture compat seulement. */
  cxSweepLocal();
}
function cxOverlayShop() {
  const raw = (typeof S !== "undefined" && Array.isArray(S.shop)) ? S.shop : [];
  return typeof cmOverlayShopRows === "function" ? cmOverlayShopRows(raw) : raw.slice();
}
function cxNormTrips(trips) {
  return (Array.isArray(trips) ? trips : []).filter(t => t && t.d).map(t => ({
    d: t.d,
    got: (t.got || []).map(g => ({ n: g.n || "", q: g.q || "", r: g.r || "Divers" })),
    miss: Array.isArray(t.miss) ? t.miss : []
  }));
}
function cxHistTile(trips) {
  const n = (Array.isArray(trips) ? trips : []).length;
  return `<div class="mz-shop-hist"><button type="button" class="btn mz-shop-hist-open" data-act="cxHist">${n ? `📋 Courses précédentes (${n})` : "📋 Courses précédentes"}</button></div>`;
}
function cxData() {
  cxEnsureShopExtras();
  const overlay = cxOverlayShop();
  const D = cj(`(()=>{const all=shopDates(),selK=visibleShopDates().map(x=>x.key);
    const days=all.map(x=>({key:x.key,lab:dayShort(x),on:selK.includes(x.key),full:x.locked===x.n,any:x.locked>0,n:x.n}));
    const plan=visibleShopDates().map(x=>({key:x.key,lab:x.dn+" "+x.d.getDate(),w:ymd(mondayOf(x.d)),meals:MEALS.map(([m,lab])=>{const k=slotKey(x.dn,m),s=x.wk[k];
      return s&&recipes[s.id]?{k,id:s.id,m:lab,name:recipes[s.id].name,n:s.n||menu.people||4,lock:!!s.lock,state:["Proposé","Gardé","En courses","Courses faites","Terminé"].includes(s.mealState)?s.mealState:(s.lock?"En courses":s.keep?"Gardé":"Proposé")}:null;}).filter(Boolean)})).filter(d=>d.meals.length);
    const allShop=shopping(true,{settle:false});
    const items=allShop.filter(i=>typeof isHave!=="function"||!isHave(i)).map(i=>({key:i.key,n:(menu.shopNameOverrides||{})[i.key]||i.n,qt:fmt(i.q,i.u)||"",r:typeof shopResolveAisle==="function"?shopResolveAisle(i.n,i.r):(RAYONS.includes(i.r)?i.r:"Divers"),from:i.from||[],on:!!menu.checked[i.key],miss:(m=>m>=ymd(addDays(new Date(),-14))?m:"")((menu.missed||{})[i.key]||"")}));
    const extras=(menu.extras||[]).map((x,ix)=>({ix,t:x.t,on:!!x.done,miss:x.missed||""}));
    const xr=Object.entries(menu.shopExtra||{}).filter(([id])=>recipes[id]).map(([id,n])=>({id,n,name:recipes[id].name,dup:validatedUses(id).length>0}));
    const have=allShop.filter(i=>typeof isHave==="function"&&isHave(i)).map(i=>({key:i.key,n:(menu.shopNameOverrides||{})[i.key]||i.n,qt:fmt(i.q,i.u)||""})).sort((a,b)=>a.n.localeCompare(b.n,"fr"));
    const trips=(menu.trips||[]).map(t=>({d:t.d,got:(t.got||[]).map(g=>({n:g.n||"",q:g.q||"",r:g.r||"Divers"})),miss:Array.isArray(t.miss)?t.miss:[]}));
    return {days,plan,items,extras,xr,have,trips,duplicateWarnings:shoppingDuplicateWarnings(),learn:menu.rayonLearn||{},order:menu.rayonOrder||[]};})()`);
  if (D && !(D.trips || []).length) D.trips = cxNormTrips(S.carnetPlan && S.carnetPlan.trips);
  if (D) {
    const bySrc = {};
    for (const r of overlay) {
      const src = String(r.source || "");
      if (src.startsWith("carnet:")) bySrc[src.slice(7)] = !!r.done;
    }
    /* Compléter le panneau have depuis S.shop (have_until) même si shopping()/isHave est incomplet. */
    try {
      const shopHave = [];
      for (const r of overlay) {
        const src = String(r && r.source || "");
        if (!src.startsWith("carnet:")) continue;
        if (typeof mzShopHaveActive === "function" ? !mzShopHaveActive(r) : !(r.have_until)) continue;
        const key = src.slice(7);
        shopHave.push({ key, n: r.name || key, qt: r.qty || "" });
      }
      if (shopHave.length) {
        const byKey = {};
        for (const h of (D.have || [])) if (h && h.key) byKey[h.key] = h;
        for (const h of shopHave) byKey[h.key] = Object.assign({}, byKey[h.key] || {}, h);
        D.have = Object.keys(byKey).map(k => byKey[k]).sort((a, b) => String(a.n || "").localeCompare(String(b.n || ""), "fr"));
      }
    } catch (_) {}
    if (Array.isArray(D.items)) {
      D.items = D.items.filter(i => i && !cxItemHiddenByHaveKey(i.key));
      for (const i of D.items) {
        if (!i) continue;
        const ref = "k:" + i.key;
        const menuOn = !!i.on;
        const shopOn = bySrc[i.key];
        const mapTouch = cxMenuMapTouchActive("checked", i.key);
        const crow = overlay.find(r => r && String(r.source || "") === "carnet:" + i.key);
        i.cloud = !!(crow && crow.id);
        if (mapTouch !== null) i.on = mapTouch;
        else if (cxRefTouched(ref)) {
          try { i.on = !!cj(`!!(menu.checked||{})[${JSON.stringify(i.key)}]`); } catch (_) { i.on = menuOn; }
        }         else if (cxShopEditingNow()) i.on = menuOn;
        else if (i.cloud && Object.prototype.hasOwnProperty.call(bySrc, i.key)) {
          i.on = cxMergeCloudChecked(menuOn, shopOn, crow && crow.id);
        } else if (menuOn) i.on = true;
        else if (Object.prototype.hasOwnProperty.call(bySrc, i.key)) i.on = shopOn;
      }
    }
    D.extras = overlay.filter(r => {
      const src = String(r.source || "");
      return r && r.name && !src.startsWith("carnet:") && !src.startsWith("menu:");
    }).map((r, ix) => ({ ix, t: r.name, on: !!r.done, miss: "", id: r.id, r: r.aisle || "Divers", cloud: !!r.id }));
  }
  return D;
}
/* Même logique que l’écran Courses (cxData) : projection Carnet + overlay cloud, pas S.shop brut. */
function cxTodoCount() {
  if (typeof mzCloudActive === "function" && mzCloudActive()
    && typeof isLinked === "function" && isLinked()) {
    if (typeof CK !== "undefined") {
      if (CK.err) return null;
      if (!CK.ready || !CK.shopLive) return null;
      if (CK.shopSyncErr) return null;
      if (typeof mzShopCloudPending === "function" && mzShopCloudPending()) return null;
    }
  }
  if (typeof cxCarnetShopUi === "function" && !cxCarnetShopUi()) {
    if (typeof mzCloudActive === "function" && mzCloudActive()) return null;
    return Array.isArray(S.shop) ? S.shop.filter(x => x && !x.done).length : 0;
  }
  if (!CK.ready || !CK.shopLive) return null;
  try {
    const D = cxData();
    if (!D) return null;
    const left = (Array.isArray(D.items) ? D.items.filter(i => !i.on).length : 0)
      + (Array.isArray(D.extras) ? D.extras.filter(x => !x.on).length : 0);
    return left;
  } catch (_) { return null; }
}
window.cxTodoCount = cxTodoCount;
/* rayons: every item in the aisle where it is found in the shop, in the order of « my » shop.
   An item typed by hand finds its aisle by its name; moved once by hand, it stays there next time (menu.rayonLearn,
   shared with the household like the rest of the carnet). The order of the aisles is menu.rayonOrder. */
const CX_RAYONS = [...(window.MAISON_SHOP_AISLES || ["Fruits & légumes", "Boulangerie", "Boucherie & poisson", "Crémerie", "Épicerie", "Surgelés", "Boissons", "Hygiène & maison", "Divers"])];
const CX_GUESS = [
  [/(?:^|[^a-zà-ÿœ])(?:pile|ampoule|lessive|adoucissant|liquide vaisselle|pastille|éponge|eponge|essuie|sopalin|papier toilette|pq|mouchoir|sac poubelle|sacs poubelle|javel|nettoyant|détergent|detergent|savon|gel douche|shampo|dentifrice|brosse à dents|rasoir|déodorant|deodorant|coton|couche|lingette|serviette|tampon|aluminium|film|allumette|bougie|insecticide|croquette|litière|litiere)/i, "Hygiène & maison"],
  [/(?:^|[^a-zà-ÿœ])(?:eau|jus|soda|coca|limonade|sirop|bière|biere|vin|champagne|cidre|café|cafe|thé|the |tisane|infusion|lait d'avoine|lait de soja)/i, "Boissons"],
  [/(?:^|[^a-zà-ÿœ])(?:pain|baguette|brioche|croissant|pain de mie|biscotte|tortilla|wrap)/i, "Boulangerie"],
  [/(?:^|[^a-zà-ÿœ])(?:surgel|glace|frites|poêlée|poelee|pizza surg)/i, "Surgelés"],
  [/(?:^|[^a-zà-ÿœ])(?:fromage râpé|fromage rape|râpé|rape)/i, "Crémerie"],
  [/(?:^|[^a-zà-ÿœ])(?:riz|pâtes|pates|farine|sucre|sel|poivre|huile|vinaigre|moutarde|ketchup|mayonnaise|conserve|boîte|boite|biscuit|gâteau|gateau|chocolat|céréale|cereale|confiture|miel|levure|bouillon|épice|epice|lentille|pois chiche|haricot|semoule|quinoa|chips|compote|sauce|olive|thon en boîte)/i, "Épicerie"]
];
function cxGuess(name, learn) {
  const k = String(name || "").trim().toLowerCase();
  if (learn && learn[k] && CX_RAYONS.includes(learn[k])) return learn[k];
  const g = CX_GUESS.find(([re]) => re.test(" " + k));
  if (g) return g[1];
  try { const r = cev(`(()=>{const n=${JSON.stringify(k)};const g=GUESS.find(([re])=>re.test(n));return g?g[1]:""})()`); if (r) return r; } catch (_) {}
  return "Divers";
}
const cxOrder = order => [...(order || []).filter(r => CX_RAYONS.includes(r)), ...CX_RAYONS.filter(r => !(order || []).includes(r))];

/* Export lecture seule vers Notes (Web Share / presse-papiers) — ne modifie ni shop ni le registre. */
function cxNotesExportUpperAisle(ry) {
  return String(ry || "Divers").toLocaleUpperCase("fr-FR");
}
function cxNotesExportLine(name, qty) {
  const label = String(name || "").trim();
  if (!label) return "";
  const q = String(qty || "").trim();
  return q ? `- [ ] ${label} (${q})` : `- [ ] ${label}`;
}
function cxNotesExportLines(D) {
  if (!D) return [];
  const learn = D.learn || {};
  const items = (Array.isArray(D.items) ? D.items : []).map(i => Object.assign({}, i));
  const extras = (Array.isArray(D.extras) ? D.extras : []).map(x => Object.assign({}, x));
  for (const i of items) i.r = learn[String(i.n || "").trim().toLowerCase()] || i.r || "Divers";
  for (const x of extras) x.r = learn[String(x.t || "").trim().toLowerCase()] || x.r || cxGuess(x.t, learn);
  const todo = items.filter(i => i && !i.on);
  const todoX = extras.filter(x => x && !x.on);
  const byRayon = new Map();
  const add = (ry, name, qt) => {
    const r = ry || "Divers";
    if (!byRayon.has(r)) byRayon.set(r, []);
    byRayon.get(r).push({ name: String(name || "").trim(), qt: String(qt || "").trim() });
  };
  for (const i of todo) add(i.r, i.n, i.qt);
  for (const x of todoX) add(x.r, x.t, x.qt || "");
  const out = [];
  for (const ry of cxOrder(D.order)) {
    const its = byRayon.get(ry);
    if (!its || !its.length) continue;
    its.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    out.push({ type: "heading", text: cxNotesExportUpperAisle(ry) });
    for (const it of its) {
      const line = cxNotesExportLine(it.name, it.qt);
      if (line) out.push({ type: "item", text: line });
    }
    out.push({ type: "blank" });
  }
  return out;
}
function cxNotesExportText(D) {
  const lines = cxNotesExportLines(D);
  const parts = [];
  let buf = [];
  const flush = () => { if (buf.length) { parts.push(buf.join("\n")); buf = []; } };
  for (const l of lines) {
    if (l.type === "blank") flush();
    else if (l.text) buf.push(l.text);
  }
  flush();
  return parts.join("\n\n");
}
function cxNotesExportData() {
  try {
    if (typeof CK !== "undefined" && CK.ready && typeof cxData === "function") return cxData();
  } catch (_) {}
  try {
    const overlay = typeof cxOverlayShop === "function" ? cxOverlayShop() : [];
    let learn = {};
    try { learn = cj("(menu && menu.rayonLearn) || {}") || {}; } catch (_) {}
    const items = [];
    const extras = [];
    for (const r of overlay) {
      if (!r || r.removed || r.done) continue;
      const src = String(r.source || "");
      const qty = String(r.qty || "").trim() || [r.qty, r.unit].filter(Boolean).join(" ").trim();
      if (src.startsWith("carnet:")) {
        items.push({
          n: r.name,
          qt: qty,
          on: false,
          r: r.aisle || "Divers",
          key: src.slice(7)
        });
      } else if (r.name) {
        extras.push({ t: r.name, on: false, r: r.aisle || cxGuess(r.name, learn), qt: qty });
      }
    }
    if (!items.length && !extras.length) return null;
    let order = [];
    try { order = cj("(menu && menu.rayonOrder) || []") || []; } catch (_) {}
    return { items, extras, order, learn };
  } catch (_) { return null; }
}
async function cxShareNotesExport() {
  const D = cxNotesExportData();
  const text = cxNotesExportText(D);
  const iosHint = "Dans Notes : collez si besoin, puis utilisez « Convertir en liste à cocher ». Les « [ ] » ne deviennent pas toujours de vraies cases automatiquement.";
  if (!text) {
    if (typeof toast === "function") toast("Rien à exporter : liste vide ou tout est déjà dans le caddie.");
    return;
  }
  const title = "Courses Maisonnée";
  let shopBefore = null;
  try {
    if (typeof S !== "undefined" && Array.isArray(S.shop)) shopBefore = JSON.stringify(S.shop);
  } catch (_) {}
  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ title, text });
      let shopAfter = null;
      try {
        if (typeof S !== "undefined" && Array.isArray(S.shop)) shopAfter = JSON.stringify(S.shop);
      } catch (_) {}
      if (shopBefore !== null && shopAfter !== null && shopBefore !== shopAfter) console.warn("cxShareNotesExport : la liste a changé (inattendu)");
      if (typeof toast === "function") toast("Liste partagée.");
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      if (typeof toast === "function") toast("Liste copiée — ouvrez Notes et collez. " + iosHint);
      return;
    }
  } catch (_) {}
  openSheet("Exporter vers Notes", `<p class="muted small">${esc(iosHint)}</p><pre class="cx-notes-pre" style="white-space:pre-wrap;font:inherit;margin:12px 0;padding:12px;border-radius:12px;background:rgba(0,0,0,.25)">${esc(text)}</pre>
    <div class="sheet-sticky btns"><button type="button" class="btn primary" data-act="closeSheet">Fermer</button></div>`);
}
window.cxNotesExportText = cxNotesExportText;
window.cxNotesExportLines = cxNotesExportLines;
let cxOrderDraft = null;
function cxOrderSheet() {
  const l = cxOrderDraft;
  openSheet("Ordre des rayons", `<p class="muted small" style="margin:6px 0 10px">Rangez les rayons dans l'ordre où vous les traversez dans votre magasin : la liste suivra cet ordre.</p>
    <div class="list">${l.map((r, i) => `<div class="cx-item"><span class="nm"><strong>${i + 1}.</strong> ${esc(r)}</span>
      <button type="button" class="cx-x" data-act="cxOrdMove" data-v="${i}" data-d="-1" ${i ? "" : "disabled"} aria-label="Monter ${esc(r)}">▲</button>
      <button type="button" class="cx-x" data-act="cxOrdMove" data-v="${i}" data-d="1" ${i < l.length - 1 ? "" : "disabled"} aria-label="Descendre ${esc(r)}">▼</button></div>`).join("")}</div>
    <div class="sheet-sticky btns"><button class="btn primary" data-act="cxOrdSave" style="flex:1">Enregistrer</button><button class="btn" data-act="cxOrdReset">Ordre habituel</button></div>`);
}
function cxMoveSheet(name, cur) {
  openSheet("Ranger dans quel rayon ?", `<p style="margin:6px 0 10px"><strong>${esc(name)}</strong><br><span class="muted small">Retenu pour la prochaine fois, pour tout le foyer.</span></p>
    <div class="chips">${CX_RAYONS.map(r => `<button type="button" class="chip" data-act="cxMoveTo" data-n="${esc(name)}" data-v="${esc(r)}" aria-pressed="${r === cur}">${esc(r)}</button>`).join("")}</div>`);
}
function cxFromHtml(from) {
  if (!from || !from.length) return "";
  const bits = from.map(f => {
    if (typeof f === "string") return `<span>${esc(f)}</span>`;
    const lab = [f.name, [f.day, f.moment].filter(Boolean).join(" "), f.qt].filter(Boolean).join(" — ");
    if (f.week && f.slot) {
      return `<button type="button" class="cx-from-meal" data-act="cxMeal" data-w="${esc(f.week)}" data-v="${esc(f.slot)}">${esc(lab)}</button>`;
    }
    return `<span>${esc(lab)}</span>`;
  }).filter(Boolean);
  return bits.length ? `<span class="cx-from">Pour : ${bits.join(" · ")}</span>` : "";
}
const cxShort = d => { try { return new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }); } catch (_) { return d; } };
const cxHistLabel = d => { try { return new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); } catch (_) { return d; } };
function cxHistSheet(i) {
  let trips = [];
  try { if (CK.ready) trips = (cxData() || {}).trips || []; } catch (_) { trips = []; }
  if (!trips.length) trips = cxNormTrips(typeof S !== "undefined" && S.carnetPlan && S.carnetPlan.trips);
  if (i == null || i === "") {
    openSheet("Courses précédentes", trips.length
      ? `<p class="muted small" style="margin:4px 0 10px">Les sorties enregistrées quand vous tapez « Courses terminées ». Consulter ne change pas la liste actuelle.</p>
        <div class="list">${trips.map((t, ti) => ({ t, ti })).sort((x, y) => String(y.t.d).localeCompare(String(x.t.d))).map(({ t, ti }) => `<button type="button" class="cx-item cx-hist-row" data-act="cxHistSee" data-i="${ti}">
          <span class="nm"><strong>${esc(cxHistLabel(t.d))}</strong><span class="cx-from">${t.got.length} article${t.got.length > 1 ? "s" : ""} acheté${t.got.length > 1 ? "s" : ""}${t.miss.length ? ` · ${t.miss.length} non coché${t.miss.length > 1 ? "s" : ""}` : ""}</span></span>
        </button>`).join("")}</div>`
      : `<p class="muted">Aucune sortie enregistrée pour l’instant. Terminez une liste une première fois pour la retrouver ici.</p>`);
    return;
  }
  const t = trips[Number(i)];
  if (!t) { cxHistSheet(); return; }
  const rays = CX_RAYONS.slice();
  const blocks = rays.map(ry => {
    const its = t.got.filter(x => x.r === ry);
    if (!its.length) return "";
    return `<p class="group-h">${esc(ry)}</p><div class="list">${its.map(x => `<div class="cx-item"><span class="nm">${esc(x.n)}</span>${x.q ? `<span class="q">${esc(x.q)}</span>` : ""}</div>`).join("")}</div>`;
  }).join("");
  openSheet(cxHistLabel(t.d), `<p class="muted small" style="margin:4px 0 8px">${t.got.length} article${t.got.length > 1 ? "s" : ""} acheté${t.got.length > 1 ? "s" : ""}. Lecture seule.</p>
    ${blocks || `<p class="muted">Aucun article acheté ce jour-là.</p>`}
    ${t.miss.length ? `<p class="muted small" style="margin-top:12px">Non coché : ${esc(t.miss.join(", "))}</p>` : ""}
    <div class="sheet-sticky btns"><button class="btn" type="button" data-act="cxHist">← Toutes les sorties</button>
      <button class="btn primary" type="button" data-act="cxHistReuse" data-i="${Number(i)}">Remettre dans la liste</button></div>`);
}

// Préférences d'affichage locales uniquement : ne modifient jamais les données de courses.
// Icônes purement décoratives : les noms, l’ordre et les règles des rayons restent inchangés.
function cxRayonIcon(name) {
  const n = String(name || "").toLocaleLowerCase("fr");
  if (/fruit|légume|legume/.test(n)) return "🥕";
  if (/boucher|poisson|viande|charcut/.test(n)) return "🥩";
  if (/crèmer|cremer|laitage|frais/.test(n)) return "🧀";
  if (/épicer|epicer/.test(n)) return "🥫";
  if (/surgel/.test(n)) return "❄️";
  if (/hygi|maison|entretien/.test(n)) return "🧴";
  if (/boulanger|pain/.test(n)) return "🥖";
  if (/boisson/.test(n)) return "🥤";
  return "📦";
}
// Affichage uniquement : réutiliser les emojis du catalogue, y compris les choix personnalisés.
function cxProductEmoji(name) {
  return window.IngredientEmoji?.html?.(name) || "🛒";
}

const cxFoldStorageKey = "maisonnee_courses_rayons_ouverts_v1";
let cxFoldState = (() => { try { return JSON.parse(sessionStorage.getItem(cxFoldStorageKey) || "{}"); } catch (_) { return {}; } })();
function cxFoldSave() { try { sessionStorage.setItem(cxFoldStorageKey, JSON.stringify(cxFoldState)); } catch (_) {} }
const shopViewBase = shopView;
function cxShopResetBanner() {
  if (typeof mzShopResetError !== "string" || !mzShopResetError) return "";
  return `<div class="card warn"><p>${esc(mzShopResetError)}</p><button type="button" class="btn" data-act="cxRetryShopReset">Réessayer le nettoyage</button></div>`;
}
function cxShopPendingTransmitBanner() {
  if (typeof cmHasShopPending !== "function" || !cmHasShopPending()) return "";
  if (typeof cmShopTransmitReady === "function" && !cmShopTransmitReady()) {
    return `<div class="card warn" role="status"><p>Un article ajouté manuellement est en attente : terminez le nettoyage de cet appareil pour l'enregistrer sur le serveur.</p></div>`;
  }
  if (!navigator.onLine) {
    return `<div class="card warn" role="status"><p>Des articles ajoutés manuellement sont en attente. Reconnectez-vous pour les enregistrer.</p></div>`;
  }
  return `<div class="card warn" role="status"><p>Des articles ajoutés manuellement ne sont pas encore enregistrés sur le serveur.</p><button type="button" class="btn" data-act="cxResumeShopPending">Envoyer maintenant</button></div>`;
}
function cxCoursesBanners() {
  return cxShopResetBanner() + cxShopPendingTransmitBanner();
}
function cxCarnetShopUi() {
  try { if (typeof repasDemoMode === "function" && repasDemoMode()) return true; } catch (e) {}
  return typeof mzCloudActive === "function" && mzCloudActive()
    && typeof isLinked === "function" && isLinked();
}
function cxShopHoldResumeHtml() {
  if (typeof mzShopGenerationHeld !== "function" || !mzShopGenerationHeld()) return "";
  return `<div class="card"><p>La liste est vide volontairement. Les ingrédients des repas ne sont pas recalculés.</p><button type="button" class="btn" data-act="cxResumeShop">Recalculer les ingrédients des repas</button></div>`;
}
const CX_DIAG_BTN = `<button type="button" class="btn ghost small" onclick="window.mzDiagShow&&window.mzDiagShow()">Diagnostic</button>`;
function cxShopCloudStatusHtml() {
  if (typeof mzShopCloudInitPending === "function" && mzShopCloudInitPending()) {
    return `<div class="card muted" role="status"><p>Initialisation du carnet partagé… <span class="small">La liste locale reste utilisable si elle est déjà sur cet iPhone.</span></p>${CX_DIAG_BTN}</div>`;
  }
  if (typeof CK !== "undefined" && CK.shopCloudPhase === "sync" && !CK.shopSyncErr) {
    return `<div class="card muted" role="status"><p>Synchronisation du carnet partagé…</p>${CX_DIAG_BTN}</div>`;
  }
  if (typeof mzShopCloudPending === "function" && mzShopCloudPending()) {
    return `<div class="card muted" role="status"><p>Synchronisation du carnet partagé…</p></div>`;
  }
  if (typeof CK !== "undefined" && CK.shopSyncErr) {
    return `<div class="card warn" role="status"><p>${esc(CK.shopSyncErr)}</p><button type="button" class="btn" data-act="cxRetryCarnetSync">Réessayer la synchronisation</button>${CX_DIAG_BTN}</div>`;
  }
  if (typeof CK !== "undefined" && CK.ready && !CK.shopLive) {
    return `<div class="card muted" role="status"><p>Calcul de la liste de courses…</p></div>`;
  }
  return "";
}
VIEWS.courses = function () {
  if (!cxCarnetShopUi()) return cxCoursesBanners() + shopViewBase();
  carnetBoot();
  try { if (CK.ready && typeof window.mzCarnetSeedOwner === "function") window.mzCarnetSeedOwner(); } catch (e) {}
  if (CK.err) return cxCoursesBanners() + `<div class="card warn"><strong>Liste du Carnet indisponible.</strong><span class="small">${esc(CK.err)}</span></div>` + shopViewBase();
  const cloudShopGate = typeof mzCloudActive === "function" && mzCloudActive()
    && typeof isLinked === "function" && isLinked()
    && (!CK.shopSynced || CK.shopSyncErr || (typeof mzShopCloudPending === "function" && mzShopCloudPending()));
  const stable = cxCoursesStableReady(cloudShopGate);
  const degradedMode = !stable && cxCoursesDegradedListReady();
  let cxDegradedLead = "";
  if (!stable) {
    if (!window.cxCoursesBootAt) {
      window.cxCoursesBootAt = Date.now();
      if (typeof window.mzShopPerfMarkBoot === "function") window.mzShopPerfMarkBoot();
    }
  } else {
    if (window.cxCoursesBootAt && typeof window.mzShopPerfMarkBootStable === "function") {
      window.mzShopPerfMarkBootStable();
    }
    window.cxCoursesBootAt = 0;
    cxCoursesSetDegraded(false);
  }
  if (!stable && !degradedMode) {
    const trips = (typeof mzShopGenerationHeld === "function" && mzShopGenerationHeld()) ? [] : cxNormTrips(S.carnetPlan && S.carnetPlan.trips);
    return cxCoursesBanners() + cxShopCloudStatusHtml() + cxShopHoldResumeHtml() + cxCoursesBootShell(trips, { degraded: false });
  }
  if (degradedMode) {
    const trips = (typeof mzShopGenerationHeld === "function" && mzShopGenerationHeld()) ? [] : cxNormTrips(S.carnetPlan && S.carnetPlan.trips);
    cxDegradedLead = cxCoursesBanners() + cxShopCloudStatusHtml() + cxShopHoldResumeHtml() + cxCoursesBootShell(trips, { degraded: true });
  }
  let D; try { D = cxData(); } catch (e) {
    if (degradedMode) return cxDegradedLead + shopViewBase();
    return shopViewBase();
  }
  try {
    const until = (S.carnetPlan && S.carnetPlan.shopBoughtUntil) || "";
    if (until && D && D.plan) {
      for (const d of D.plan) {
        for (const m of d.meals) {
          if (m.state !== "Courses faites") continue;
          const when = typeof slotWhenKey === "function" ? slotWhenKey(d.w, m.k) : "";
          if (when && typeof whenLte === "function" && !whenLte(when, until)) m.state = "Gardé";
        }
      }
    }
  } catch (_) {}
  const tick = i => `<span class="box">${I.tick}</span>`;
  const row = (i, ref) => `<div class="cx-item ${i.on ? "done" : ""}" data-mz-shop-name="${esc(String(i.n || i.t || "").trim().toLocaleLowerCase("fr"))}">
      <button type="button" class="cx-tick" data-act="cxTick" data-v="${esc(ref)}" aria-pressed="${i.on}" aria-label="${i.on ? "Retirer du caddie" : "Dans le caddie"} : ${esc(i.n || i.t)}">${tick(i)}</button>
      <span class="nm"><button type="button" class="cx-emoji-edit" data-act="cxEmojiEdit" data-n="${esc(i.n || i.t)}" aria-label="Changer l’emoji de ${esc(i.n || i.t)}" title="Changer l’emoji"><span class="cx-ingredient-emoji" aria-hidden="true">${cxProductEmoji(i.n || i.t)}</span></button><button type="button" class="cx-name" data-act="cxMove" data-ref="${esc(ref)}" data-n="${esc(i.n || i.t)}" data-r="${esc(i.r || "")}" title="Appui long : modifier · appui court : rayon">${esc(i.n || i.t)}</button>${cxFromHtml(i.from)}</span>
      ${i.qt ? `<span class="q">${esc(i.qt)}</span>` : ""}
      ${i.on ? "" : ref.startsWith("k:") ? `<button type="button" class="cx-have" data-act="cxHave" data-v="${esc(i.key)}">J'ai déjà</button>` : `<button type="button" class="cx-x" data-act="cxRmX" data-v="${i.ix}" aria-label="Retirer ${esc(i.t)}">✕</button>`}
    </div>`;
  for (const i of D.items) i.r = D.learn[String(i.n).trim().toLowerCase()] || i.r;
  for (const x of D.extras) x.r = cxGuess(x.t, D.learn);
  const todo = D.items.filter(i => !i.on), todoX = D.extras.filter(x => !x.on);
  const done = [...D.items.filter(i => i.on).map(i => row(i, "k:" + i.key)), ...D.extras.filter(x => x.on).map(x => row(x, "x:" + x.ix))];
  const total = D.items.length + D.extras.length;
  const sel = D.days.filter(x => x.on);
  const nLeft = todo.length + todoX.length;
  const countSuffix = degradedMode ? " (provisoire)" : "";
  let out = (degradedMode ? cxDegradedLead : (cxCoursesBanners() + cxShopHoldResumeHtml())) + `<button type="button" class="cx-jump" data-act="cxJump">🛒 Ma liste de courses<span>${total ? (nLeft ? `${nLeft} article${nLeft > 1 ? "s" : ""} à prendre${countSuffix}` : "tout est dans le caddie ✓") : "liste vide"}</span><i aria-hidden="true">↓</i></button>`;
  out += `<div class="cx-ultimate-stats" aria-label="Résumé des courses"><div><strong>${nLeft}</strong><span>À prendre</span></div><div><strong>${done.length}</strong><span>Dans le panier</span></div><div><strong>${sel.length}</strong><span>Jours sélectionnés</span></div></div>
    <div class="cx-ultimate-progress"><span style="width:${total ? Math.round(done.length / total * 100) : 0}%"></span></div>
    <div class="cx-ultimate-actions"><button class="btn primary" type="button" data-act="cxJump">🛒 Mode magasin</button><button class="btn" type="button" data-act="cxAddFocus">＋ Ajouter un article</button><button class="btn" type="button" data-act="cxExportNotes" title="Liste par rayons, cases à cocher (texte)">📝 Vers Notes</button><a class="btn" href="${CARNET_URL}">📖 Ouvrir le Carnet</a></div>
    <details class="card cx-ultimate-help"><summary>ⓘ Aide et états des repas</summary><p class="muted small">Touchez un plat pour choisir une action. Touchez son état pour ouvrir la fiche du repas.</p><div class="cx-state-legend">${["Proposé","Gardé","En courses","Courses faites","Terminé"].map(st=>`<span class="r-meal-badge ${cxStateClass(st)}">${cxStateLabel(st)}</span>`).join("")}</div></details>
    `;

  if(D.duplicateWarnings&&D.duplicateWarnings.length) out += `<details class="card" style="margin-top:12px"><summary>⚠️ ${D.duplicateWarnings.length} doublon${D.duplicateWarnings.length>1?"s":""} possible${D.duplicateWarnings.length>1?"s":""} à vérifier</summary><p class="muted small">Ces articles se ressemblent. Aucun regroupement ni achat n'a été modifié automatiquement.</p>${D.duplicateWarnings.map(g=>`<p class="small">${g.map(esc).join(" / ")}</p>`).join("")}</details>`;
  out += `<p class="group-h">Courses pour</p>${D.days.length ? `<div class="chips">${D.days.map(x => `<button type="button" class="chip" data-act="cxDay" data-v="${esc(x.key)}" aria-pressed="${x.on}">${x.on ? esc(x.lab) : esc(x.lab) + " · " + x.n + " repas"}</button>`).join("")}</div>
    <div class="btns" style="margin-top:8px"><button class="linkbtn small" data-act="cxDaysAll">Tous les jours</button><button class="linkbtn small" data-act="cxDaysNone">Aucun</button></div>`
    : `<p class="muted small">Aucun repas prévu dans les 3 prochaines semaines.</p>`}
    <p class="muted small" style="margin:8px 2px 0">${sel.length ? `${sel.length} jour${sel.length > 1 ? "s" : ""} · ` : ""}${total} article${total > 1 ? "s" : ""}${done.length ? ` · ${done.length} dans le caddie` : ""}. Touchez un jour pour voir ses repas et choisir ce qui part dans les courses.</p>
    ${D.plan.length ? `<p class="group-h">Au menu ces jours-là</p><div class="cx-ultimate-days">${D.plan.map(d => `<section class="cx-ultimate-day"><h3>${esc(d.lab)} <small>${d.meals.length} repas</small></h3>${d.meals.map(m=>`<div class="cx-ultimate-meal"><button type="button" class="cx-ultimate-meal-name" data-act="cxMealActions" data-w="${esc(d.w)}" data-v="${esc(m.k)}" data-name="${esc(m.name)}" data-n="${m.n}" data-meal="${esc(m.m)}"><span class="cx-ultimate-meal-time">${/midi/i.test(m.m)?"☀️":"🌙"} ${esc(m.m)}</span><strong>${esc(m.name)}</strong><small>👥 ${m.n} pers. · Options ›</small></button><button type="button" class="r-meal-badge ${cxStateClass(m.state)}" data-act="cxMeal" data-w="${esc(d.w)}" data-v="${esc(m.k)}">${cxStateLabel(m.state)}</button></div>`).join("")}</section>`).join("")}</div>` : ""}
    <form data-form="cxAdd" class="inline" style="margin-top:14px" autocomplete="off">
      <input class="input" id="cxIn" name="name" aria-label="Article à ajouter" placeholder="Ajouter : lait, piles, pain…" enterkeyhint="done">
      <button class="btn ink" type="submit">Ajouter</button>
      <div class="chips cx-sugg" id="cxSugg"></div><p class="muted small cx-said" id="cxSaid" role="status">${esc(cxSayText)}</p></form>
    <div class="btns mz-shop-catalogue-access" style="margin-top:8px"><button type="button" class="btn block mz-shop-cat-open" data-act="catOpen" data-v="fav">⭐ Catalogue et favoris</button></div>`;
  if (cxUndo) out += `<div class="card" style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:10px"><span>Courses terminées.</span><button class="btn" data-act="cxFinishUndo">Annuler</button></div>`;
  if (D.xr.length) out += `<p class="group-h">Recettes ajoutées hors menu</p><div class="list">${D.xr.map(x => `<div class="cx-item"><span class="nm">${esc(x.name)}${x.dup ? `<span class="cx-from">déjà au menu validé : pas compté deux fois</span>` : ""}</span><span class="q">${x.n} pers.</span><button type="button" class="cx-x" data-act="cxRmR" data-v="${esc(x.id)}" aria-label="Retirer ${esc(x.name)}">✕</button></div>`).join("")}</div>`;
  if (total) out += `<div class="cx-progress" role="status" aria-label="Progression des courses : ${done.length} sur ${total} articles achetés">
    <div class="cx-progress-label"><strong>🛒 ${done.length} acheté${done.length > 1 ? "s" : ""}</strong><span>${nLeft} restant${nLeft > 1 ? "s" : ""} · ${total} au total</span></div>
    <div class="cx-progress-track"><span style="width:${Math.round(done.length / total * 100)}%"></span></div>
  </div>`;
  out += `<h2 class="cx-list-h" id="cxList">🛒 Liste de courses${total ? `<span>${nLeft ? nLeft + " à prendre" : "tout est pris"}${done.length ? " · " + done.length + " dans le caddie" : ""}</span>` : ""}</h2>`;
  if (!total) out += `<div class="empty" style="margin-top:16px"><strong>La liste est vide.</strong>${sel.length ? "Envoyez des repas de ces jours aux courses depuis Repas, ou ajoutez des articles ci-dessus." : "Choisissez ci-dessus les jours pour lesquels vous faites les courses."}</div>`;
  if (todo.length + todoX.length) out += `<div class="btns mz-shop-rayon-order" style="margin-top:14px"><button class="linkbtn small" data-act="cxOrder">Ordre des rayons</button><button class="linkbtn small" data-act="cxExportNotes">📝 Exporter vers Notes</button></div>`;
  for (const ry of cxOrder(D.order)) {
    const l = todo.filter(i => i.r === ry).sort((a, b) => a.n.localeCompare(b.n, "fr")), lx = todoX.filter(x => x.r === ry).sort((a, b) => a.t.localeCompare(b.t, "fr"));
    if (!l.length && !lx.length) continue;
    const opened = cxFoldState[ry] !== false;
    out += `<section class="cx-fold ${opened ? "is-open" : ""}" data-cx-rayon="${esc(ry)}">
      <div class="cx-rayon cx-fold-head"><button type="button" class="cx-fold-toggle" data-act="cxFold" data-v="${esc(ry)}" aria-expanded="${opened}" aria-controls="cx-fold-${cxOrder(D.order).indexOf(ry)}"><span class="cx-rayon-icon" aria-hidden="true">${cxRayonIcon(ry)}</span><strong>${esc(ry)}</strong><span class="cx-fold-count">${l.length + lx.length} à prendre</span><span class="cx-fold-arrow" aria-hidden="true">⌄</span></button></div>
      <div class="cx-fold-body" id="cx-fold-${cxOrder(D.order).indexOf(ry)}" ${opened ? "" : "hidden"}>${l.length ? `<div class="cx-fold-actions"><button type="button" class="linkbtn small" data-act="cxHaveRayon" data-v="${esc(ry)}">J'ai tout ce rayon</button></div>` : ""}<div class="list">${l.map(i => row(i, "k:" + i.key)).join("")}${lx.map(x => row(x, "x:" + x.ix)).join("")}</div></div>
    </section>`;
  }
  if (total && !todo.length && !todoX.length) out += `<div class="empty" style="margin-top:16px"><strong>Tout est dans le caddie !</strong></div>`;
  if (done.length) {
    out += `<p class="group-h">Dans le caddie (${done.length})</p><div class="list">${done.join("")}</div>`;
    const left = todo.length + todoX.length;
    out += cxFinishAsk
      ? `<div class="card" style="margin-top:12px"><strong>${done.length} article${done.length > 1 ? "s" : ""} acheté${done.length > 1 ? "s" : ""}</strong>${left ? `, ${left} non coché${left > 1 ? "s" : ""} (${left > 1 ? "ils restent" : "il reste"} dans la liste)` : ""}. Terminer les courses ?
          <div class="btns"><button class="btn primary" data-act="cxFinishYes">Oui, terminer</button><button class="btn" data-act="cxFinishNo">Pas encore</button></div></div>`
      : `<div class="btns"><button class="btn primary block" data-act="cxFinish">Courses terminées</button></div>
         <p class="muted small" style="margin-top:6px">Ce qui est coché sort de la liste. Le reste est gardé pour la prochaine fois.</p>`;
  }
  if (D.have.length) out += `<details class="card" id="cxHave" style="margin-top:16px" ${cxHaveOpen ? "open" : ""}><summary class="muted">Déjà à la maison (${D.have.length})</summary>
    <div style="display:flex;justify-content:flex-end;margin-top:6px"><button type="button" class="btn ghost" data-act="cxHaveClose" aria-label="Refermer la liste">✕ Refermer</button></div><div class="list" style="margin-top:8px">${D.have.map(i => `<div class="cx-item"><span class="nm muted">${esc(i.n)}</span><span class="q">${esc(i.qt)}</span><span style="display:flex;flex-direction:column;gap:6px;flex:none"><button type="button" class="cx-have" data-act="cxHaveUndo" data-v="${esc(i.key)}">Remettre</button><button type="button" class="cx-have" data-act="cxHaveDrop" data-v="${esc(i.key)}">Retirer</button></span></div>`).join("")}</div></details>`;
  if (total || D.xr.length) out += cxClearAsk
    ? `<div class="card warn" style="margin-top:16px"><span>Vider toute la liste ? Les repas restent au menu, à renvoyer aux courses.</span><div class="btns"><button class="btn danger" data-act="cxClearYes">Oui, vider</button><button class="btn" data-act="cxClearNo">Non</button></div></div>`
    : `<div class="btns" style="margin-top:16px"><button class="btn" data-act="cxClear">🗑️ Vider la liste</button></div>`;
  out += cxHistTile(D.trips);
  if (stable) {
    cxRememberStableCounts(nLeft, total);
    if (typeof window.mzShopPerf === "object") {
      window.mzShopPerf.lastStablePaint = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      window.mzShopPerf.lastStableNLeft = nLeft;
    }
  }
  return out;
};

document.addEventListener("toggle", e => { if (e.target.id === "cxHave") cxHaveOpen = e.target.open; }, true);
// « Courses pour » : a day's summary first (same rules as the Carnet: dayApply)
let cxDayK = null, cxDaySel = {};
function cxDaySheet(d, fresh) {
  const x = cj(`(()=>{const x=dayInfo(${JSON.stringify(d)});if(!x)return null;const inList=selectedShopDates().some(y=>y.key===x.key);
    return{key:x.key,title:(t=>t.charAt(0).toUpperCase()+t.slice(1))(x.d.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long"})),w:ymd(mondayOf(x.d)),inList,
      meals:MEALS.map(([m,lab])=>{const k=slotKey(x.dn,m),s=x.wk[k];return s&&recipes[s.id]?{k,lab,name:recipes[s.id].name,n:s.n||menu.people,lock:!!s.lock}:null;}).filter(Boolean)};})()`);
  if (!x) return;
  if (fresh) { cxDayK = d; cxDaySel = {}; for (const m of x.meals) cxDaySel[m.k] = x.inList ? m.lock : true; }
  const ks = Object.keys(cxDaySel).filter(k => cxDaySel[k] !== false);
  const n = cev(`dayIngCount(dayInfo(${JSON.stringify(d)}),${JSON.stringify(ks)})`);
  const sc = $("#sheet").open ? $("#sheet").scrollTop : 0;
  openSheet(x.title, `<p class="muted small" style="margin:4px 0 8px">${x.inList ? "Ce jour est dans la liste de courses." : "Ce qui est prévu ce jour-là : choisissez ce qui part dans les courses."}</p>
    ${x.meals.length ? `<div class="list">${x.meals.map(m => { const on = cxDaySel[m.k] !== false;
      return `<div class="cx-item"><span class="nm"><span class="cx-from" style="margin:0">${esc(m.lab)}</span><strong>${esc(m.name)}</strong> <span class="muted small">· ${m.n} pers.</span><br><button type="button" class="linkbtn small" data-act="cxDsSee" data-w="${esc(x.w)}" data-k="${esc(m.k)}">voir / changer</button></span>
        <button type="button" class="cx-have ${on ? "on" : ""}" data-act="cxDsTog" data-k="${esc(m.k)}" aria-pressed="${on}">${on ? "✓ Dans les courses" : "Pas cette fois"}</button></div>`; }).join("")}</div>` : `<p class="muted">Aucun repas prévu ce jour.</p>`}
    <div class="sheet-sticky btns" style="flex-direction:column;align-items:stretch">
      <button class="btn primary" data-act="cxDsApply" ${ks.length || x.inList ? "" : "disabled"}>${x.inList ? "Mettre à jour" : "🛒 Ajouter ce jour aux courses"} · ${ks.length} repas, ${n} ingrédient${n > 1 ? "s" : ""}</button>
      ${x.inList ? `<button class="btn ghost" data-act="cxDsRemove">Retirer ce jour des courses</button>` : ""}</div>`);
  if (!fresh) $("#sheet").scrollTop = sc;
}

/* Renommage du mode magasin : appui long, sans toucher aux identifiants
   d'achats, coches, quantités ou ingrédients des recettes. */
let cxRenameState=null;
function cxRenameOpen(button){
  if(!CK.ready||view!=="courses")return;
  const ref=String(button?.dataset?.ref||""),D=cxData();
  const item=ref.startsWith("k:")?D.items.find(i=>"k:"+i.key===ref):
    ref.startsWith("x:")?D.extras[Number(ref.slice(2))]:null;
  if(!item)return;
  const name=String(item.n||item.t||"").trim();
  const rayon=ref.startsWith("k:")?(D.learn[name.toLowerCase()]||item.r||"Divers"):cxGuess(name,D.learn);
  cxRenameState={ref,name,rayon};
  openSheet("Modifier l’article",
    '<p class="muted small">Seul le nom de la liste sera modifié. Le rayon et la coche sont conservés.</p>'+
    '<form data-form="cxRename" autocomplete="off"><label class="field">'+
    '<span class="label">Nom de l’article</span><input class="input cx-rename-input" name="name" required maxlength="120" enterkeyhint="done" value="'+esc(name)+'"></label>'+
    '<div class="btns"><button type="submit" class="btn primary">Enregistrer</button>'+
    '<button type="button" class="btn" data-act="closeSheet">Annuler</button></div></form>');
  const input=document.querySelector('#sheet form[data-form="cxRename"] input[name="name"]');
  if(input)try{input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length)}catch(_){}
}
/* Toute la ligne de l'article réagit, sauf la coche et les petits boutons. */
mzAppuiLong({cible:e=>{
  if(view!=="courses")return null;
  const row=e.target?.closest?.(".mz-shop-store:not(.mz-shop-offline) .cx-item");if(!row)return null;
  const bouton=e.target.closest("button, a, input, select");
  if(bouton&&!bouton.matches(".cx-name"))return null;
  /* Rename carnet (k:) nécessite CK ; manuels (x:) E3 via S.shop même sans iframe. */
  const ref=row.querySelector(".cx-name[data-ref]")?.getAttribute("data-ref")||"";
  return !ref||(ref.startsWith("k:")&&!(typeof CK!=="undefined"&&CK&&CK.ready))?null:row;
},ouvrir:row=>cxRenameOpen(row.querySelector(".cx-name[data-ref]"))});
document.addEventListener("submit",async e=>{
  const form=e.target.closest?.('form[data-form="cxRename"]');if(!form)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!cxRenameState)return;
  const ckReady=!!(typeof CK!=="undefined"&&CK&&CK.ready);
  const {ref,name:expected,rayon}=cxRenameState;
  const name=String(new FormData(form).get("name")||"").replace(/\s+/g," ").trim().slice(0,120);
  if(!name){toast("Le nom ne peut pas être vide.");return}
  if(name===expected){cxRenameState=null;closeSheet();return}
  /* E3 : rename manuel → shopping_items / ledger (plus menu.extras SoT). */
  if(String(ref).startsWith("x:")){
    const hit=cxShopRowForRef(ref);
    if(!hit||cxNk(hit.name)!==cxNk(expected)){toast("Cet article a changé. Réessaie sur son nouveau nom.");return}
    let row=hit.row;
    if((!row||!row.id)&&typeof cxEnsureManualShopRow==="function")row=await cxEnsureManualShopRow(hit);
    if(!row||!row.id||typeof patch!=="function"){toast("Modification impossible : article cloud introuvable.");return}
    const ok=await patch("shop",row.id,{name});
    if(!ok){toast("Modification non enregistrée sur le serveur.");return}
    if(rayon&&ckReady){
      try{cev(`(()=>{menu.rayonLearn=Object.assign({},menu.rayonLearn);const k=${JSON.stringify(name.trim().toLowerCase())};if(!menu.rayonLearn[k])menu.rayonLearn[k]=${JSON.stringify(rayon)};saveMenu();})()`);}catch(_){}
    }
    cxRenameState=null;closeSheet();
    const y=window.scrollY;render();requestAnimationFrame(()=>window.scrollTo(0,y));
    toast("Nom modifié dans la liste de courses.");
    return;
  }
  if(!ckReady){toast("Le Carnet charge encore…");return}
  let result;
  try{
    result=cev("(()=>{const ref="+JSON.stringify(ref)+",next="+JSON.stringify(name)+
      ",expected="+JSON.stringify(expected)+",rayon="+JSON.stringify(rayon)+";"+
      "const learn=()=>{if(!rayon)return;menu.rayonLearn=Object.assign({},menu.rayonLearn);"+
      "const k=next.trim().toLowerCase();if(!menu.rayonLearn[k])menu.rayonLearn[k]=rayon;};"+
      "if(ref.startsWith('k:')){const key=ref.slice(2);const found=shopping().find(i=>String(i.key)===key);"+
      "if(!found)return {ok:false};const shown=(menu.shopNameOverrides||{})[key]||found.n;"+
      "if(shown!==expected)return {ok:false};menu.shopNameOverrides=Object.assign({},menu.shopNameOverrides);"+
      "if(next===found.n)delete menu.shopNameOverrides[key];else menu.shopNameOverrides[key]=next;"+
      "learn();saveMenu();return {ok:true};}"+
      "return {ok:false};})()");
  }catch(err){toast("Modification impossible : "+(err?.message||"erreur inconnue"));return}
  if(!result?.ok){toast("Cet article a changé. Réessaie sur son nouveau nom.");return}
  cxRenameState=null;closeSheet();
  const y=window.scrollY;render();requestAnimationFrame(()=>window.scrollTo(0,y));
  toast("Nom modifié dans la liste de courses.");
},true);
document.querySelector("#sheet")?.addEventListener("close",()=>{cxRenameState=null});

const CX_ACTS = ["cxHaveDrop", "cxBootRetry", "cxBootDegraded", "cxRetryCarnetSync", "cxRetryShopReset", "cxResumeShop", "cxResumeShopPending", "cxEmojiEdit", "cxAddFocus", "cxExportNotes", "cxMealActions", "cxActionRecipe", "cxActionMeal", "cxActionChange", "cxFold", "cxDsTog", "cxDsSee", "cxDsApply", "cxDsRemove", "cxMealLock", "cxMeal", "cxRecipe", "cxHaveClose", "cxMove", "cxMoveTo", "cxOrder", "cxOrdMove", "cxOrdSave", "cxOrdReset", "cxTick", "cxHave", "cxHaveRayon", "cxHaveUndo", "cxRmX", "cxRmR", "cxDay", "cxDaysAll", "cxDaysNone", "cxHist", "cxHistSee", "cxHistReuse", "cxFinish", "cxFinishYes", "cxFinishNo", "cxFinishUndo", "cxClear", "cxClearYes", "cxClearNo"];
/** Actions Courses indépendantes de l'iframe Carnet (vérité shopping_items). */
const CX_ACTS_WITHOUT_CK = ["cxExportNotes", "cxHave", "cxHaveUndo", "cxHaveRayon", "cxHaveClose", "cxTick", "cxBootRetry", "cxBootDegraded"];
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b || !CX_ACTS.includes(b.dataset.act)) return;
  const ckReady = !!(typeof CK !== "undefined" && CK && CK.ready);
  if (!ckReady && !CX_ACTS_WITHOUT_CK.includes(b.dataset.act)) return;
  const a = b.dataset.act, v = b.dataset.v;
  let msg = "";
  let cxSkipSoftRender = false;
  switch (a) {
    case "cxBootRetry": {
      window.cxCoursesBootAt = Date.now();
      if (typeof mzCarnetRetryShopSync === "function") void mzCarnetRetryShopSync();
      else if (typeof carnetBoot === "function") carnetBoot(true);
      if (typeof mzCarnetRetryShopSync !== "function" && typeof loadCloud === "function" && S.hh) void loadCloud(S.hh.id);
      msg = "Nouvelle tentative de synchronisation…";
      break;
    }
    case "cxBootDegraded": {
      cxCoursesSetDegraded(true);
      window.cxCoursesBootAt = Date.now();
      msg = "Affichage d'une liste provisoire (non confirmée).";
      break;
    }
    case "cxAddFocus": { const target=document.getElementById("cxIn"); if(target){target.scrollIntoView({behavior:"smooth",block:"center"});target.focus();} return; }
    case "cxExportNotes": await cxShareNotesExport(); return;
    case "cxMealActions": {
      const w=b.dataset.w,k=b.dataset.v;
      openSheet(b.dataset.name, `<p class="muted small">${esc(b.dataset.meal)} · ${esc(b.dataset.n)} personnes</p><div class="cx-ultimate-menu"><button class="btn" data-act="cxActionRecipe" data-w="${esc(w)}" data-v="${esc(k)}">📖 Voir la recette complète</button><button class="btn" data-act="cxActionMeal" data-w="${esc(w)}" data-v="${esc(k)}">✏️ Modifier ce repas / son état</button><button class="btn" data-act="cxActionRecipe" data-w="${esc(w)}" data-v="${esc(k)}">🥕 Modifier les ingrédients ou créer une variante dans la recette</button><button class="btn" data-act="cxActionChange" data-w="${esc(w)}" data-v="${esc(k)}">🔄 Changer de repas</button><a class="btn" href="${CARNET_URL}">📚 Ouvrir le Carnet de menus</a></div>`);
      return;
    }
    case "cxActionRecipe": closeSheet(); rWeek=b.dataset.w; rRecipeSheet(v); return;
    case "cxActionMeal": closeSheet(); rWeek=b.dataset.w; mealSlotSheet(v); return;
    case "cxActionChange": closeSheet(); rWeek=b.dataset.w; rPick = { k: v, role: "main", q: "" }; rPickSheet(); return;
    case "cxFold": {
      cxFoldState[v] = cxFoldState[v] === false;
      cxFoldSave();
      const section = b.closest(".cx-fold"), body = section && section.querySelector(".cx-fold-body");
      if (section && body) { const opened = cxFoldState[v]; section.classList.toggle("is-open", opened); body.hidden = !opened; b.setAttribute("aria-expanded", String(opened)); }
      return;
    }
    case "cxHaveClose": cxHaveOpen = false; break;
    case "cxMealLock": {
      cev(`curWeek=${JSON.stringify(b.dataset.w)}`);
      const cur = mealState(cj(`((menu.weeks||{})[${JSON.stringify(b.dataset.w)}]||{})[${JSON.stringify(v)}]`));
      if (cur === "Courses faites" || cur === "Terminé") { rWeek = b.dataset.w; mealSlotSheet(v); return; }
      const next = cur === "En courses" ? "Gardé" : "En courses";
      const note = await writeMealStatus(v, next);
      if (!note) break;
      cev("saveMenu()");
      msg = note;
      break;
    }
    case "cxMeal": rWeek = b.dataset.w; mealSlotSheet(v); return;
    case "cxRecipe": rWeek = b.dataset.w; rRecipeSheet(v); return;
    case "cxEmojiEdit": {
      const name = b.dataset.n;
      if (window.IngredientEmoji?.pick) {
        window.IngredientEmoji.pick(name, () => {
          // Actualise uniquement les icônes visibles, sans recalculer ni toucher aux courses.
          document.querySelectorAll('.cx-emoji-edit[data-n]').forEach(button => {
            if (window.IngredientEmoji.normalize(button.dataset.n) !== window.IngredientEmoji.normalize(name)) return;
            const icon = button.querySelector('.cx-ingredient-emoji');
            if (icon) icon.innerHTML = cxProductEmoji(name);
          });
        });
      }
      return;
    }
    case "cxMove": cxMoveSheet(b.dataset.n, b.dataset.r); return;
    case "cxMoveTo": cev(`(()=>{menu.rayonLearn=Object.assign({},menu.rayonLearn,{[${JSON.stringify(String(b.dataset.n).trim().toLowerCase())}]:${JSON.stringify(v)}});saveMenu();})()`); closeSheet(); msg = `Rangé dans « ${v} ».`; break;
    case "cxOrder": cxOrderDraft = cxOrder(cxData().order); cxOrderSheet(); return;
    case "cxOrdMove": { const i = +v, j = i + +b.dataset.d, l = cxOrderDraft; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; const sc = $("#sheet").scrollTop; cxOrderSheet(); $("#sheet").scrollTop = sc; return; }
    case "cxOrdSave": cev(`menu.rayonOrder=${JSON.stringify(cxOrderDraft)};saveMenu()`); closeSheet(); msg = "Ordre des rayons enregistré."; break;
    case "cxOrdReset": cev(`delete menu.rayonOrder;saveMenu()`); closeSheet(); msg = "Ordre habituel des rayons."; break;
    case "cxTick": {
      let ref = String(v || "");
      if (ref.startsWith("x:")) {
        const ix = cxExtraIxFor(b);
        if (ix < 0) { if (typeof render === "function") render(); return; }
        ref = "x:" + ix;
        b.dataset.v = ref;
      }
      const tickCtx = cxOptimisticTick(b, ref);
      if (ref.startsWith("x:")) {
        let extraName = null;
        try {
          if (ckReady) {
            const extra = (cxData().extras || [])[Number(ref.slice(2))];
            if (extra && extra.t) extraName = extra.t;
          }
        } catch (_) {}
        if (!extraName) {
          const hitX = cxShopRowForRef(ref);
          if (hitX && hitX.name) extraName = hitX.name;
        }
        if (extraName) cxTouched.set("x:" + cxNk(extraName), Date.now() + 8e3);
      }
      /* L'appareil est à jour dès l'appel : l'article change de place sans attendre la réponse du serveur. */
      const envoi = tickCtx ? cxTickShop(ref, tickCtx, b) : null;
      if (envoi && ckReady && typeof softRender === "function") softRender();
      let ticked = envoi ? await envoi : null;
      if (ticked === null && ref.startsWith("k:") && tickCtx) {
        const hit = cxShopRowForRef(ref);
        if (hit) {
          if (!hit.name || hit.name === hit.key) {
            const domName = b.closest(".cx-item")?.querySelector(".cx-name")?.textContent?.trim();
            if (domName) hit.name = domName;
          }
          await cxEnsureCarnetShopRow(hit);
        }
        ticked = await cxTickShop(ref, tickCtx, b);
      }
      if (ticked === null && tickCtx) {
        if (ckReady) {
          cxRollbackTick(b, ref, tickCtx.prevOn, cxShopRowForRef(ref));
          try { cclick({ act: "storeTick", s: ref }); } catch (_) {}
          cxPatchShopDone(ref);
          if (CK.shopLive && typeof mzIsCloud === "function" && mzIsCloud() && !repasDemoMode()) {
            msg = ref.startsWith("k:")
              ? "Coché sur cet appareil. La synchronisation cloud nécessite d’abord une ligne serveur (recalcul ou réseau)."
              : "Coché localement. Synchronisation cloud en attente.";
          }
        } else {
          /* Sans CK : conserver l'optimiste ; intention locale sur S.shop si ligne connue. */
          cxPatchShopDone(ref, tickCtx.nextDone);
          msg = "Coché sur cet appareil. Synchronisation cloud en attente (Carnet non prêt).";
          cxSkipSoftRender = true;
        }
      } else if (ticked === false) {
        msg = "Modification non enregistrée sur le serveur.";
      }
      if (typeof window.mzShopPerf === "object") {
        const row = window.mzShopPerf.ticks[window.mzShopPerf.ticks.length - 1];
        if (row && row.ref === ref) row.afterPatch = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      }
      if (ticked && cxCoursesStableReady()) {
        try {
          const D2 = cxData();
          const todo = (D2.items || []).filter(i => !i.on).length + (D2.extras || []).filter(x => !x.on).length;
          const doneN = (D2.items || []).filter(i => i.on).length + (D2.extras || []).filter(x => x.on).length;
          const tot = (D2.items || []).length + (D2.extras || []).length;
          cxPaintCoursesStats(todo, doneN, tot, (D2.days || []).filter(x => x.on).length);
          cxRememberStableCounts(todo, tot);
        } catch (_) {}
      }
      /* L'article coché passe tout de suite dans « Dans le caddie » (et en revient s'il est décoché). */
      cxSkipSoftRender = !ckReady;
      break;
    }
    case "cxHave": {
      const rowEl = b.closest(".cx-item");
      const rowName = rowEl?.querySelector(".cx-name")?.textContent?.trim() || "";
      const rowQt = rowEl?.querySelector(".q")?.textContent?.trim() || "";
      const tVisual0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      cxApplyHaveVisual(v, true);
      cxUpsertHavePanelRow(v, rowName, rowQt, false);
      if (typeof window.mzShopPerfMarkHaveVisual === "function") window.mzShopPerfMarkHaveVisual(v, tVisual0);
      const tCloud0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      let cloudRes;
      if (typeof mzShopSetHaveUntil === "function") {
        cloudRes = await cxPushHaveMenuCloud(v, false);
      } else if (CK && CK.ready) {
        const resHave = cxMutateHave(v, false);
        if (!resHave.ok) {
          cxApplyHaveVisual(v, false);
          cxUpsertHavePanelRow(v, "", "", true);
          msg = cxHaveFailureMessage(resHave);
          break;
        }
        cloudRes = await cxPushHaveMenuCloud(v, false);
        Object.assign(cloudRes || {}, resHave);
      } else {
        cloudRes = { cloud: "failed", reason: "no_rpc_no_ck", message: "Registre Courses indisponible." };
      }
      if (typeof window.mzShopPerfMarkHaveCloud === "function") window.mzShopPerfMarkHaveCloud(v, tCloud0, cloudRes);
      if (cloudRes && (cloudRes.cloud === "confirmed" || cloudRes.cloud === "queued" || cloudRes.cloud === "local" || cloudRes.cloud === "offline")) {
        msg = cxHaveSuccessMessage(cloudRes);
        cxSkipSoftRender = true;
        try { if (typeof cxApplyRemoteHavePaint === "function") cxApplyRemoteHavePaint(); } catch (_) {}
      } else {
        cxApplyHaveVisual(v, false);
        cxUpsertHavePanelRow(v, "", "", true);
        msg = (cloudRes && cloudRes.message) || "« J'ai déjà » non enregistré — réessayez.";
      }
      break;
    }
    case "cxHaveRayon": {
      const ry = v;
      let keys = [];
      if (CK && CK.ready) {
        try {
          keys = cj(`(()=>{
            const ry=${JSON.stringify(ry)};
            return shopping().filter(i=>((menu.rayonLearn||{})[norm(i.n)]||(RAYONS.includes(i.r)?i.r:"Divers"))===ry&&!menu.checked[i.key]&&(typeof isHave!=="function"||!isHave(i))).map(i=>i.key);
          })()`) || [];
        } catch (_) { keys = []; }
      }
      if (!keys.length) {
        try {
          const rows = typeof cxOverlayShop === "function" ? cxOverlayShop() : (S.shop || []);
          keys = rows.filter(r => {
            if (!r || !String(r.source || "").startsWith("carnet:")) return false;
            if (typeof mzShopHaveActive === "function" && mzShopHaveActive(r)) return false;
            if (r.done) return false;
            const aisle = r.aisle || "Divers";
            return aisle === ry;
          }).map(r => String(r.source).slice(7));
        } catch (_) { keys = []; }
      }
      for (const k of keys) {
        cxApplyHaveVisual(k, true);
        await cxSetHaveUntilCloud(k, false);
      }
      cxHaveOpen = true;
      try { if (typeof cxApplyRemoteHavePaint === "function") cxApplyRemoteHavePaint(); } catch (_) {}
      msg = `Rayon « ${ry} » retiré : vous avez déjà tout.`;
      break;
    }
    case "cxHaveUndo": {
      cxApplyHaveVisual(v, false);
      cxUpsertHavePanelRow(v, "", "", true);
      let cloudUndo;
      if (typeof mzShopSetHaveUntil === "function") {
        cloudUndo = await cxPushHaveMenuCloud(v, true);
      } else if (CK && CK.ready) {
        const resUndo = cxMutateHave(v, true);
        if (!resUndo.ok) {
          cxApplyHaveVisual(v, true);
          msg = cxHaveFailureMessage(resUndo);
          break;
        }
        cloudUndo = await cxPushHaveMenuCloud(v, true);
      } else {
        cloudUndo = { cloud: "failed", reason: "no_rpc_no_ck", message: "Remise en liste impossible." };
      }
      if (cloudUndo && (cloudUndo.cloud === "confirmed" || cloudUndo.cloud === "queued" || cloudUndo.cloud === "local" || cloudUndo.cloud === "offline")) {
        msg = "Article remis dans la liste.";
        cxSkipSoftRender = true;
        try { if (typeof cxApplyRemoteHavePaint === "function") cxApplyRemoteHavePaint(); } catch (_) {}
      } else {
        cxApplyHaveVisual(v, true);
        msg = (cloudUndo && cloudUndo.message) || "Remise en liste impossible — réessayez.";
      }
      break;
    }
    case "cxHaveDrop": {
      /* « Retirer » : l'article n'est plus à acheter pour les repas prévus (compté comme couvert) ; un futur repas le redemandera. */
      if (b.dataset.ask !== "1") { b.dataset.ask = "1"; b.textContent = "Confirmer"; cxSkipSoftRender = true; break; }
      const row = ((typeof S !== "undefined" && S.shop) || []).find(r => r && String(r.source || "") === "carnet:" + v);
      cev(`(()=>{const k=${JSON.stringify(v)},i=shopping(true,{settle:false}).find(x=>x.key===k);if(i)eraseItem(i);if(menu.have){menu.have=Object.assign({},menu.have);delete menu.have[k];}saveMenu();})()`);
      const res = row && typeof mzCommitShopChange === "function" ? await mzCommitShopChange(row, null, ["removed"], { immediate: true }) : { ok: true };
      /* La suppression ne doit pas interdire l'article aux prochains repas : « couvert » suffit à le tenir hors de la liste. */
      if (!res || (res.ok !== false && !res.pending)) {
        if (typeof cmShopAllowRestore === "function") cmShopAllowRestore("carnet:" + v);
        cev(`(()=>{if(typeof cmShopAllowRestore==="function"){cmShopAllowRestore(${JSON.stringify("carnet:" + v)});saveMenu();}})()`);
      }
      if (typeof mzRefreshShopOverlay === "function") mzRefreshShopOverlay();
      cxUpsertHavePanelRow(v, "", "", true);
      msg = res && res.ok === false ? "Retrait noté, pas encore synchronisé." : "Article retiré de la liste.";
      break;
    }
    case "cxRmX": {
      try {
        const extra = (cxData().extras || [])[cxExtraIxFor(b)];
        const t = extra && extra.t;
        if (t) {
          const k = cxNk(t);
          cxRemoved.set(k, Date.now() + 7 * 864e5);
          const shopRes = await mzDropShopExtra(t);
          if (typeof mzRefreshShopOverlay === "function") mzRefreshShopOverlay();
          if (shopRes && !shopRes.ok) msg = "Suppression non enregistrée : " + (shopRes.message || "réessayez.");
          else msg = "Article retiré de la liste.";
        }
      } catch (err) {
        msg = "Suppression impossible : " + ((err && err.message) || err);
      }
      break;
    }
    case "cxRmR": cclick({ act: "shopRm", id: v }); break;
    case "cxDay": cclick({ act: "shopDay", d: v }); break;
    case "cxDsTog": cxDaySel[b.dataset.k] = cxDaySel[b.dataset.k] === false; cxDaySheet(cxDayK, false); return;
    case "cxDsSee": rWeek = b.dataset.w; mealSlotSheet(b.dataset.k); return;
    case "cxDsApply": case "cxDsRemove": {
      const add = a === "cxDsApply";
      msg = cev(`(()=>{dayK=${JSON.stringify(cxDayK)};daySel=${JSON.stringify(cxDaySel)};const r=dayApply(${add});saveMenu();return r;})()`);
      closeSheet(); break; }
    case "cxDaysAll": cclick({ act: "shopDaysAll" }); break;
    case "cxDaysNone": cclick({ act: "shopDaysNone" }); break;
    case "cxHist": cxHistSheet(); return;
    case "cxHistSee": cxHistSheet(b.dataset.i); return;
    case "cxHistReuse": cclick({ act: "tripReuse", i: b.dataset.i }); closeSheet(); msg = "Articles remis dans la liste actuelle."; break;
    case "cxFinish": cxFinishAsk = true; break;
    case "cxFinishNo": cxFinishAsk = false; break;
    case "cxFinishYes": {
      if (cxFinishInFlight) break;
      cxFinishInFlight = true;
      try {
        const begin = typeof mzShopFinishBegin === "function"
          ? await mzShopFinishBegin(cxFinishMenuSnapshot())
          : { ok: false, error: "no_rpc" };
        if (!begin.ok && !begin.skipped) {
          cxFinishAsk = false;
          msg = "Impossible d'enregistrer la sauvegarde serveur. Les courses ne sont pas finalisées — réessayez.";
          break;
        }
        cxProtectShopDuringRestore(180000);
        await cxCaptureFinishShopBackup();
        cxPrepareFinishInCarnet(cxFinishCartSnapshot());
        let finishRes = { ok: true };
        try {
          const run = typeof cevAsync === "function" ? cevAsync : null;
          finishRes = run
            ? await run(`(async()=>typeof finishTrip==="function"?await finishTrip():{ok:false,message:"finishTrip absent"})()`)
            : await cev(`(async()=>typeof finishTrip==="function"?await finishTrip():{ok:false,message:"finishTrip absent"})()`);
        } catch (e) {
          finishRes = { ok: false, message: (e && e.message) || "finalisation" };
        }
        cxFinishAsk = false;
        if (!finishRes || finishRes.ok !== true) {
          cxUndo = false;
          msg = (finishRes && finishRes.message)
            || "Impossible de finaliser les courses sur le serveur — rien n'a été archivé localement. Réessayez.";
          if (begin.ok && begin.finish_token) {
            msg += " Une sauvegarde serveur a été créée : utilisez « Annuler » si l'écran a changé.";
          }
          break;
        }
        cxUndo = true;
        let doneMeals = Array.from(finishRes.meals || [], String).filter(Boolean);
        /* Si l'iframe n'a pas renvoyé les ids, les lire depuis les slots tout juste marqués. */
        if (!doneMeals.length) {
          try {
            const run = typeof cevAsync === "function" ? cevAsync : (expr => Promise.resolve(cev(expr)));
            const fallback = await run(`(()=>{const out=[],now=Date.now();
              for(const[wk,slots]of Object.entries(menu.weeks||{}))for(const[k,s]of Object.entries(slots||{})){
                if(!s||s.__removed)continue;
                if((s.mealState==="Courses faites"||s.shopBought)&&s.stAt&&now-Number(s.stAt)<180000)out.push(wk+"|"+k);
              }return out;})()`);
            if (Array.isArray(fallback)) doneMeals = fallback.map(String).filter(Boolean);
          } catch (_) {}
        }
        try { localStorage.setItem("mz_finish_meals", JSON.stringify(doneMeals)); } catch (_) {}
        if (typeof mzFinishMealRows === "function") {
          const mealWrite = await mzFinishMealRows(doneMeals, "Courses faites");
          if (mealWrite && mealWrite.ok === false && mealWrite.failed) {
            console.warn("mzFinishMealRows partial", mealWrite);
          }
        }
        if (typeof loadCloud === "function") setTimeout(() => { try { loadCloud({ quiet: true }); } catch (_) {} }, 1200);
        msg = begin.skipped ? (finishRes.message || "Courses terminées (mode démo).") : (finishRes.message || "Courses terminées.");
      } finally { cxFinishInFlight = false; }
      break;
    }
    case "cxFinishUndo": {
      if (cxFinishUndoLock) { msg = "Restauration déjà en cours…"; break; }
      cxFinishUndoLock = true;
      try {
        cxUndo = false;
        cxProtectShopDuringRestore(120000);
        const server = typeof mzShopFinishUndo === "function" ? await mzShopFinishUndo() : { ok: false, reason: "no_rpc" };
        let menuRes = { ok: false, menu: false, reason: "skipped" };
        if (server && server.ok && server.menu_snapshot && typeof server.menu_snapshot === "object" && Object.keys(server.menu_snapshot).length) {
          menuRes = await cxApplyServerFinishMenu(server.menu_snapshot);
        }
        try {
          const back = JSON.parse(localStorage.getItem("mz_finish_meals") || "[]");
          if (typeof mzFinishMealRows === "function") await mzFinishMealRows(back, "En courses");
          localStorage.removeItem("mz_finish_meals");
        } catch (_) {}
        if (!menuRes.ok && cxCarnetHasLastFinish()) {
          cclick({ act: "finishUndo" });
          menuRes = { ok: true, menu: true, source: "local_lastFinish" };
        }
        let local = null;
        if (!server || !server.ok || server.reason === "ambiguous_token") {
          if (!server || !server.ok) local = await cxRestoreFinishShopBackup();
        } else if (server.partial) {
          await cxRestoreFinishShopBackup();
        }
        if (typeof loadCloud === "function") setTimeout(() => { try { loadCloud({ quiet: true }); } catch (_) {} }, 800);
        msg = cxFinishUndoMessageParts(server, menuRes, local);
      } finally { cxFinishUndoLock = false; }
      break;
    }
    case "cxRetryCarnetSync": {
      if (typeof mzCarnetRetryShopSync === "function") await mzCarnetRetryShopSync();
      msg = (typeof CK !== "undefined" && CK.shopSynced) ? "Carnet synchronisé." : (CK.shopSyncErr || "Nouvelle tentative de synchronisation…");
      break;
    }
    case "cxRetryShopReset": {
      const ran = typeof mzApplyCoursesReset === "function" && mzApplyCoursesReset();
      if (ran && typeof mzTransmitShopPendingAfterReset === "function") await mzTransmitShopPendingAfterReset();
      msg = (typeof mzShopResetError === "string" && mzShopResetError) || (ran ? "Nettoyage des courses terminé sur cet appareil." : "Nettoyage déjà effectué.");
      break;
    }
    case "cxResumeShopPending": {
      if (typeof mzTransmitShopPendingAfterReset === "function") {
        const tx = await mzTransmitShopPendingAfterReset();
        msg = tx && tx.ok
          ? "Articles en attente envoyés."
          : (typeof mzShopResetError === "string" && mzShopResetError) || "L'envoi n'a pas abouti.";
      }
      break;
    }
    case "cxResumeShop": if (typeof mzResumeShopGeneration === "function") mzResumeShopGeneration(); msg = "Les ingrédients des repas seront à nouveau calculés."; break;
    case "cxClear": cxClearAsk = true; break;
    case "cxClearNo": cxClearAsk = false; break;
    case "cxClearYes": {
      cxClearAsk = false;
      const cleared = await mzVoluntaryShopClear();
      msg = cleared && cleared.ok === false
        ? "Liste vidée localement ; une partie n'a pas été synchronisée. Réessayez."
        : "Liste vidée.";
      break;
    }
  }
  if (!cxSkipSoftRender) {
    if (typeof softRender === "function") softRender();
    else if (typeof render === "function") render();
  }
  if (msg) toast(msg, null, null, null, "courses");
});
/** Article manuel présent dans l'overlay cloud (hors lignes repas Carnet/menu). */
function cxManualInOverlay(name) {
  const n = cxNk(name);
  return cxOverlayShop().some(r => r && cxNk(r.name) === n && !String(r.source || "").startsWith("carnet:") && !String(r.source || "").startsWith("menu:"));
}
function cxManualShopKey(name) {
  return typeof cmShopKey === "function" ? cmShopKey({ name, source: "x" }) : ("x:" + cxNk(name));
}
/** Ligne manuelle confirmée sur le snapshot serveur (ledger / S._shopServer), pas seule l'intention overlay. */
function cxManualConfirmedOnServer(name) {
  const key = cxManualShopKey(name);
  if (!key) return false;
  const ledger = typeof cmShopServerList === "function" ? (cmShopServerList() || []) : [];
  if (ledger.some(r => r && r.id && typeof cmShopKey === "function" && cmShopKey(r) === key)) return true;
  const srv = (typeof S !== "undefined" && Array.isArray(S._shopServer)) ? S._shopServer : [];
  return srv.some(r => r && r.id && typeof cmShopKey === "function" && cmShopKey(r) === key);
}
/** Intentions shop / cloud pas encore entièrement flushées (≠ succès confirmé). */
function cxShopSyncPending() {
  return (typeof cmHasShopUnsent === "function" && cmHasShopUnsent())
    || (typeof cmHasShopPending === "function" && cmHasShopPending())
    || (typeof mzShopCloudPending === "function" && mzShopCloudPending());
}
function cxNetworkOffline() {
  try { return typeof navigator !== "undefined" && navigator.onLine === false; } catch (_) { return false; }
}
/**
 * État d'affichage après add() : confirmed | pending | absent | fail
 * (tests Node : copier cette fonction dans courses-m61-logic.test.mjs)
 */
function cxAddOutcomeState(name, added) {
  if (!added || added.ok !== true) return "fail";
  if (cxNetworkOffline() || cxShopSyncPending()) return "pending";
  if (cxManualConfirmedOnServer(name)) {
    return cxManualInOverlay(name) ? "confirmed" : "absent";
  }
  return cxManualInOverlay(name) ? "pending" : "absent";
}
function cxSetAddFormDisabled(disabled) {
  const form = document.querySelector("form[data-form=cxAdd]");
  if (!form) return;
  const btn = form.querySelector('button[type="submit"]');
  const inp = form.querySelector("#cxIn");
  if (btn) btn.disabled = !!disabled;
  if (inp) inp.disabled = !!disabled;
  form.querySelectorAll('[data-act="cxSug"]').forEach(b => { b.disabled = !!disabled; });
}
let cxAddArticleBusy = false;
/** Relecture ciblée shopping_items (mzPollShopAdds) + sync Carnet ; pas de loadCloud complet. */
async function cxRealignListAfterAdd() {
  const result = { shopPull: null, carnet: null, messages: [] };
  if (typeof mzRefreshShopOverlay === "function") mzRefreshShopOverlay();
  if (typeof mode !== "undefined" && mode === "cloud" && typeof S !== "undefined" && S.hh) {
    if (cxNetworkOffline()) {
      result.shopPull = { ok: false, code: "offline" };
      result.messages.push("Hors ligne : l'article sera synchronisé à la reconnexion.");
    } else if (typeof mzPollShopAdds === "function") {
      try {
        await mzPollShopAdds();
        result.shopPull = { ok: true };
      } catch (e) {
        console.warn("Courses m6.1 : relecture shopping_items", e);
        result.shopPull = { ok: false, code: "network", message: (e && e.message) || "lecture impossible" };
        result.messages.push("Impossible de relire la liste sur le serveur. Touchez ↻ Réessayer la synchronisation.");
      }
    } else {
      result.shopPull = { ok: false, code: "unavailable" };
      result.messages.push("Relecture serveur indisponible sur cet appareil — réessayez dans un instant.");
    }
  }
  if (typeof mzCarnetRetryShopSync === "function" && !cxNetworkOffline()) {
    try {
      await mzCarnetRetryShopSync();
      result.carnet = { ok: true };
    } catch (e) {
      console.warn("Courses m6.1 : synchronisation Carnet", e);
      result.carnet = { ok: false, code: "carnet" };
      result.messages.push("La liste des repas n'a pas fini de se synchroniser (les ingrédients peuvent être incomplets).");
    }
  }
  if (typeof mzRefreshShopOverlay === "function") mzRefreshShopOverlay();
  return result;
}
function cxAnnounceAddOutcome(name, aisle, state, realign) {
  const extra = (realign && realign.messages && realign.messages[0]) || "";
  if (state === "confirmed") {
    const msg = "✓ « " + name + " » enregistré sur le foyer · " + aisle;
    cxSay(msg);
    toast(msg, null, null, null, "courses");
    return;
  }
  if (state === "pending") {
    const msg = "« " + name + " » en attente de synchronisation — pas encore confirmé sur le serveur.";
    cxSay(msg);
    toast(msg, null, null, null, "courses");
    return;
  }
  if (state === "absent") {
    const msg = "« " + name + " » non visible après vérification — touchez ↻ Réessayer la synchronisation."
      + (extra ? " " + extra : "");
    cxSay(msg);
    toast(msg, null, null, null, "courses");
    return;
  }
}
/* m6.1 : anti double-clic, relecture ciblée, erreurs explicites, « enregistré » = serveur confirmé. */
async function cxAddArticle(t) {
  if (cxAddArticleBusy) {
    toast("Ajout déjà en cours…", null, null, null, "courses");
    return;
  }
  cxAddArticleBusy = true;
  cxSetAddFormDisabled(true);
  try {
    const field = () => document.getElementById("cxIn");
    if (cxManualInOverlay(t)) {
      const msg = "« " + t + " » est déjà dans la liste (article saisi à la main) — le compteur ne change pas.";
      cxSay(msg);
      toast(msg, null, null, null, "courses");
      return;
    }
    let st;
    try {
      st = cj(`(()=>{const v=${JSON.stringify(t)},n=(typeof norm==="function"?norm(v):v.trim().toLowerCase());try{if(shopping().some(i=>i&&i.n&&(typeof norm==="function"?norm(i.n):i.n.trim().toLowerCase())===n))return "meal";}catch(e){}return ""})()`);
    } catch (_) { st = ""; }
    if (st === "meal") {
      const msg = "« " + t + " » est déjà sur la liste via un repas en courses — pas de doublon ajouté.";
      cxSay(msg);
      toast(msg, null, null, null, "courses");
      return;
    }
    if (typeof add !== "function") {
      toast("Connexion requise pour ajouter un article.", null, null, null, "courses");
      return;
    }
    cxTouched.set("x:" + cxNk(t), Date.now() + 8e3);
    cxResetShopExtra(t);
    const payload = typeof catShopPayload === "function" ? catShopPayload(t) : { name: t, qty: "", unit: "", done: false, aisle: cxGuess(t), source: "x" };
    const pendingAdd = add("shop", payload);
    const i = field(); if (i) i.value = "";
    render();
    const again = field(); if (again) again.focus({ preventScroll: true });
    cxSuggest("");
    const added = await pendingAdd;
    if (!added || added.ok !== true) {
      const back = field(); if (back && !back.value) back.value = t;
      const errMsg = (added && added.message)
        || (added === null ? "Connexion ou cloud requis pour ajouter un article." : "« " + t + " » n'a pas été ajouté — vérifiez la connexion ou réessayez.");
      cxSay(errMsg);
      toast(errMsg, null, null, null, "courses");
      if (typeof softRender === "function") softRender();
      else render();
      return;
    }
    const realign = await cxRealignListAfterAdd();
    let outcome = cxAddOutcomeState(t, added);
    if (realign.shopPull && realign.shopPull.ok === false && outcome === "confirmed") outcome = "pending";
    cxAnnounceAddOutcome(t, payload.aisle, outcome, realign);
    if (typeof softRender === "function") softRender();
    else render();
  } catch (e) {
    console.warn("Courses m6.1 : cxAddArticle", e);
    toast("Ajout interrompu — réessayez.", null, null, null, "courses");
    const back = document.getElementById("cxIn");
    if (back && t && !back.value) back.value = t;
    if (typeof softRender === "function") softRender();
    else render();
  } finally {
    cxAddArticleBusy = false;
    cxSetAddFormDisabled(false);
  }
}
let cxSayT = null, cxSayText = "";
function cxSay(text) {
  cxSayText = text;
  const el = document.getElementById("cxSaid"); if (el) el.textContent = text;
  clearTimeout(cxSayT);
  cxSayT = setTimeout(() => { cxSayText = ""; const x = document.getElementById("cxSaid"); if (x) x.textContent = ""; }, 4000);
}
/* Produits du catalogue qui correspondent à la saisie (favoris d'abord), à ajouter d'un toucher. */
function cxSuggest(q) {
  const box = document.getElementById("cxSugg"); if (!box) return;
  let list = [];
  try {
    const terms = mzSearchTerms(q);
    if (terms.length && String(q).trim().length > 1) {
      const C = catData(), inList = new Set(C.inList), fav = new Set((C.fav || []).map(catNk)), seen = new Set();
      list = C.cats.flatMap(x => x[1]).filter(t => {
        const k = catNk(t); if (seen.has(k) || inList.has(k)) return false;
        seen.add(k);
        const hay = " " + mzSearchFold(t);
        return terms.every(w => hay.includes(" " + w));
      }).sort((a, b) => fav.has(catNk(b)) - fav.has(catNk(a)) || a.localeCompare(b, "fr")).slice(0, 6);
    }
  } catch (_) {}
  box.innerHTML = list.map(t => `<button type="button" class="chip" data-act="cxSug" data-v="${esc(t)}">+ ${esc(t)}</button>`).join("");
}
document.addEventListener("input", e => { if (e.target.id === "cxIn") cxSuggest(e.target.value); });
/* Toucher une suggestion ne doit pas refermer le clavier. */
document.addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest('[data-act="cxSug"]')) e.preventDefault(); });
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest('[data-act="cxSug"]');
  if (b && CK.ready) void cxAddArticle(b.dataset.v);
});
document.addEventListener("submit", async e => {
  const f = e.target.closest("form[data-form=cxAdd]"); if (!f || !CK.ready) return;
  e.preventDefault();
  const t = (new FormData(f).get("name") || "").toString().trim(); if (!t) return;
  await cxAddArticle(t);
});
/* Reprise d’app : gérée par app.js (visibility + mzScheduleCarnetRemoteSync), évite un carnetRefresh en doublon. */
if (view === "courses") render();

// Ma famille: how full this phone's storage is, with a button to make room
const foyerViewMem = VIEWS.foyer;
VIEWS.foyer = function () {
  const mo = lsSize() * 2 / 1e6; // characters are stored on 2 bytes
  return foyerViewMem() + `<h2>Mémoire sur ce téléphone</h2><div class="card"><span>${mo.toFixed(1).replace(".", ",")} Mo utilisés par le Carnet et Maisonnée${mo > 8 ? " : c'est presque plein." : "."}</span>
    <div class="btns"><button class="btn" data-act="memFree">Libérer de la place</button></div>
    <p class="muted small" style="margin:6px 0 0">Retire seulement ce qui se retrouve tout seul (anciennes copies, photos d'origine gardées pour recadrer, recherches de photos). Si la mémoire est pleine, l'appli ne peut plus garder votre connexion.</p></div>`;
};
document.addEventListener("click", e => {
  if (!e.target.closest("[data-act=memFree]")) return;
  const before = lsSize(); freeSpace(true); render();
  toast(`${((before - lsSize()) * 2 / 1e6).toFixed(1).replace(".", ",")} Mo libérés.`);
});

/* ---------- aller directement à la liste (au magasin) ---------- */
// ↓ bouton du haut, « ↑ Menus » pour remonter, et retour direct sur la liste si on l'avait quittée en étant dedans
let cxInList = null, cxJumpPending = view === "courses" && LS.get("mz_cx_inlist", false), cxPrevView = null;
const cxGoList = smooth => { const h = $("#cxList"); if (h) h.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }); };
function cxUpBtn() {
  let b = $("#cxUp");
  const h = view === "courses" && $("#cxList"), inList = !!h && h.getBoundingClientRect().top < 120;
  if (!b) { b = document.createElement("button"); b.id = "cxUp"; b.type = "button"; b.className = "cx-up"; b.dataset.act = "cxUp"; b.textContent = "↑ Menus"; document.body.appendChild(b); }
  b.hidden = !inList;
  if (view === "courses" && h && !cxJumpPending && cxInList !== inList) { cxInList = inList; LS.set("mz_cx_inlist", inList); }
}
afterRender = (orig => function () {
  orig();
  if (view === "courses" && cxPrevView !== "courses") cxJumpPending = LS.get("mz_cx_inlist", false);
  if (view !== "courses") cxJumpPending = false;
  cxPrevView = view;
  if (cxJumpPending && $("#cxList")) { cxJumpPending = false; setTimeout(() => { cxGoList(false); cxUpBtn(); }, 30); }
  cxUpBtn();
})(afterRender);
let cxUpScrollT = 0;
window.addEventListener("scroll", () => {
  if (cxUpScrollT) return;
  cxUpScrollT = requestAnimationFrame(() => { cxUpScrollT = 0; cxUpBtn(); });
}, { passive: true });
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act=cxJump],[data-act=cxUp]"); if (!b) return;
  if (b.dataset.act === "cxJump") cxGoList(true);
  else { window.scrollTo({ top: 0, behavior: "smooth" }); LS.set("mz_cx_inlist", false); }
});

// Le Carnet marque Acheté dès que le caddie couvre le repas, puis Maisonnée l'annonce sans question.
window.addEventListener("message", e => {
  if(e.origin!==location.origin||!CK.frame||e.source!==CK.frame.contentWindow)return;
  const data=e.data;
  if(!data||data.type!=="maisonnee-meals-bought"||!data.msg)return;
  if(typeof softRender==="function")softRender();
});

/* Ajout reçu pendant les courses : noms, liste mise à jour, et notification si l'iPhone les autorise. */
function mzPingCourses(body){
  /* Notifications Courses désactivées : la synchro cloud continue sans toast ni push. */
}
window.addEventListener('message', function(event){
  if(event.origin!==location.origin || !event.data || event.data.type!=='cm-courses-v96-new')return;
  /* Toasts / notifications / sauts de scroll Courses désactivés temporairement. */
});

/* V9.8 : navigation vers les articles reçus, sans toucher au moteur des courses. */
function mzFocusCourseItems() {
  if (view !== 'courses') return;
  const items = window.mzCourseTargets || [];
  if (!items.length) return;
  const keyOf = typeof mzShopNameKey === "function" ? mzShopNameKey : (s => String(s || "").trim().toLocaleLowerCase("fr"));
  const names = items.map(x => keyOf(x.name));
  const rows = [...document.querySelectorAll("[data-mz-shop-name]")];
  let matches = rows.filter(el => names.includes(keyOf(el.getAttribute("data-mz-shop-name"))));
  if (!matches.length) {
    matches = [...document.querySelectorAll(".shop-item, .cx-item")].filter(el => {
      const attr = el.getAttribute("data-mz-shop-name");
      if (attr && names.includes(keyOf(attr))) return true;
      const label = el.querySelector(".nm");
      return label && names.includes(keyOf(label.textContent));
    });
  }
  if (matches.length) {
    const first = matches[0];
    const fold = first.closest('.cx-fold');
    if (fold) {
      fold.classList.add('is-open');
      const body = fold.querySelector('.cx-fold-body'); if (body) body.hidden = false;
      const toggle = fold.querySelector('.cx-fold-toggle'); if (toggle) toggle.setAttribute('aria-expanded','true');
    }
    matches.forEach(el => { el.style.outline = '2px solid #38bdf8'; el.style.outlineOffset = '2px'; el.style.borderRadius = '12px'; setTimeout(() => { el.style.outline = ''; el.style.outlineOffset = ''; }, 9000); });
    first.scrollIntoView({behavior:'smooth',block:'center'});
  } else {
    const overlay = (typeof S !== "undefined" && Array.isArray(S.shop) ? S.shop : []).some(r => r && names.includes(keyOf(r.name)));
    const h = document.querySelector('#cxList'); if (h) h.scrollIntoView({behavior:'smooth',block:'start'});
    if (!overlay && typeof toast === 'function') {
      toast("L'article n'apparaît pas encore dans cet écran. La liste va se mettre à jour, ou rouvrez Courses.");
    }
  }
  window.mzCourseTargets = [];
}

/* Réglages de notifications déplacés depuis la cloche vers Ma famille. */
const mzFoyerSettingsBase = VIEWS.foyer;
VIEWS.foyer = function () { return mzFoyerSettingsBase() + `<h2>Réglages</h2><div class="card"><strong>Notifications</strong><p class="muted small">Autorisations, rappels et notifications push de cet appareil.</p><button class="btn" data-act="pushSettings">Configurer les notifications</button></div>`; };
