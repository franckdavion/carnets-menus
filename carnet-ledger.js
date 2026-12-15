/* Registre des modifications du menu partagé.
   Une intention est identifiée par id et gen. Une réponse ne retire que les
   intentions dont le gen est encore celui qui a été envoyé. Les conflits restent
   jusqu'à un choix explicite. Ce fichier ne parle pas à Supabase tout seul. */
(function (root) {
  "use strict";
  const KEY = "cm_edit_ledger";
  const SHOP_DENIED_KEY = "cm_shop_denied";
  const SHOP_PENDING_KEY = "cm_shop_pending";
  let quiet = false;
  let mem = null;

  function clone(v) {
    if (v == null) return v;
    return JSON.parse(JSON.stringify(v));
  }
  function same(a, b) {
    return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
  }
  function empty() {
    return { seq: 0, base: null, server: null, serverRev: null, serverAt: null, shopRev: null, shopServer: null, intents: [], resolved: [] };
  }
  function canWriteMetierNow() {
    return !(typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier());
  }
  function canNoteShopLedgerNow() {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    } catch (e) {}
    return canWriteMetierNow();
  }
  function load() {
    if (mem) return mem;
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) {
        mem = empty();
        restoreShopPendingIntents(mem);
        mem._shopPendingHydrated = true;
        return mem;
      }
      const o = JSON.parse(raw);
      const st = empty();
      st.seq = o.seq || 0;
      st.base = o.base || null;
      st.server = o.server || null;
      st.serverRev = o.serverRev == null ? null : o.serverRev;
      st.serverAt = o.serverAt || null;
      st.shopRev = o.shopRev == null ? null : o.shopRev;
      st.shopServer = o.shopServer || null;
      st.intents = [];
      st.resolved = Array.isArray(o.resolved) ? o.resolved : [];
      restoreShopPendingIntents(st);
      mem = st;
      return mem;
    } catch (e) {
      mem = empty();
      restoreShopPendingIntents(mem);
      return mem;
    }
  }
  function persistable(st) {
    const disk = clone(st) || empty();
    disk.intents = [];
    return disk;
  }
  function save(st) {
    mem = st;
    try { persistShopPendingIntents(st); } catch (e) {}
    try { localStorage.setItem(KEY, JSON.stringify(persistable(st))); } catch (e) {}
    try {
      const open = st.intents.some(i => i.status === "pending" || i.status === "conflict");
      if (typeof LS !== "undefined" && LS.set) LS.set("cm_cloud_dirty", open);
    } catch (e) {}
  }
  function liveMenu() {
    try {
      if (root && root.menu && typeof root.menu === "object") return root.menu;
    } catch (e) {}
    try {
      if (typeof menu !== "undefined" && menu && typeof menu === "object") return menu;
    } catch (e) {}
    return null;
  }
  function loadShopDeniedMap() {
    try {
      const o = JSON.parse(localStorage.getItem(SHOP_DENIED_KEY) || "{}");
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  function saveShopDeniedMap(map) {
    try { localStorage.setItem(SHOP_DENIED_KEY, JSON.stringify(map || {})); } catch (e) {}
  }
  function cmShopDeniedRecord(key, meta) {
    const k = String(key || "");
    if (!k) return;
    const d = loadShopDeniedMap();
    const prev = d[k] && typeof d[k] === "object" ? d[k] : { at: Number(d[k]) || 0 };
    d[k] = {
      at: Date.now(),
      rev: meta && meta.rev != null ? Number(meta.rev) : prev.rev,
      gen: (Number(prev.gen) || 0) + 1
    };
    saveShopDeniedMap(d);
    shopGoneMarkMenu(k);
  }
  function cmShopDeniedClear(key) {
    const k = String(key || "");
    if (!k) return;
    const d = loadShopDeniedMap();
    if (!(k in d)) return;
    delete d[k];
    saveShopDeniedMap(d);
    shopGoneClearMenu(k);
  }
  function cmShopDeniedHas(key) {
    const k = String(key || "");
    if (!k) return false;
    const hit = loadShopDeniedMap()[k];
    if (!hit) return false;
    if (typeof hit === "number") return hit > 0;
    return Number(hit.at) > 0;
  }
  function shopGoneMarkMenu(key) {
    const k = String(key || "");
    if (!k) return;
    try {
      const m = liveMenu();
      if (!m) return;
      m.shopGone = Object.assign({}, m.shopGone || {}, { [k]: Date.now() });
    } catch (e) {}
  }
  function shopGoneClearMenu(key) {
    const k = String(key || "");
    if (!k) return;
    try {
      const m = liveMenu();
      if (!m || !m.shopGone || !(k in m.shopGone)) return;
      const o = Object.assign({}, m.shopGone);
      delete o[k];
      m.shopGone = o;
    } catch (e) {}
  }
  function shopGoneHasKey(key) {
    const k = String(key || "");
    if (!k) return false;
    try {
      const gone = liveMenu() && liveMenu().shopGone;
      if (gone && Number(gone[k]) > 0) return true;
    } catch (e) {}
    return false;
  }
  function persistShopPendingIntents(st) {
    const settled = shopSettledList();
    const pending = (st.intents || []).filter(i => i && i.kind === "shop" && (i.status === "pending" || i.status === "conflict") && !shopIsSettled(i, settled));
    try {
      if (!pending.length) return;
      if (st) st._shopPendingTouched = true;
      localStorage.setItem(SHOP_PENDING_KEY, JSON.stringify(pending.map(clone)));
    } catch (e) {}
  }
  function cmClearShopPendingFile() {
    try { localStorage.removeItem(SHOP_PENDING_KEY); } catch (e) {}
  }
  /* Un conflit réglé est noté à part : sinon la copie du Carnet ouverte en arrière-plan le réécrivait,
     et il revenait au démarrage suivant. */
  const SHOP_SETTLED_KEY = "cm_shop_settled";
  const shopSig = i => [i && i.id, i && i.key, (i && i.client_op_id) || ""].join("|");
  function shopSettledList() {
    try { const l = JSON.parse(localStorage.getItem(SHOP_SETTLED_KEY) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function shopIsSettled(i, list) {
    return !!(i && i.status === "conflict" && list.indexOf(shopSig(i)) >= 0);
  }
  function forgetShopPending(done) {
    try {
      const sigs = done.map(shopSig);
      localStorage.setItem(SHOP_SETTLED_KEY, JSON.stringify(shopSettledList().concat(sigs).slice(-200)));
      const list = JSON.parse(localStorage.getItem(SHOP_PENDING_KEY) || "[]");
      if (!Array.isArray(list)) return;
      const left = list.filter(i => sigs.indexOf(shopSig(i)) < 0);
      if (left.length) localStorage.setItem(SHOP_PENDING_KEY, JSON.stringify(left));
      else localStorage.removeItem(SHOP_PENDING_KEY);
    } catch (e) {}
  }
  function restoreShopPendingIntents(st) {
    try {
      const raw = localStorage.getItem(SHOP_PENDING_KEY);
      st._shopPendingHydrated = true;
      if (!raw) return;
      const list = JSON.parse(raw);
      if (!Array.isArray(list) || !list.length) return;
      const ids = new Set((st.intents || []).map(i => i && i.id));
      const settled = shopSettledList();
      list.forEach(i => {
        if (!i || i.kind !== "shop" || !i.key || shopIsSettled(i, settled)) return;
        if (ids.has(i.id)) return;
        st.intents.push(clone(i));
        ids.add(i.id);
      });
    } catch (e) {}
  }
  function cmHonorShopGone(goneMap) {
    const gone = goneMap || (liveMenu() && liveMenu().shopGone) || {};
    const st = load();
    let dirty = false;
    Object.keys(gone).forEach(key => {
      if (!key || !(Number(gone[key]) > 0) || String(key).startsWith("carnet:")) return;
      (st.intents || []).forEach(i => {
        if (i.kind !== "shop" || i.status !== "pending" || i.key !== key) return;
        if (cmShopManualInsertIntent(i)) return;
        if (i.wanted && i.wanted.removed) return;
        if (i.wanted && i.wanted.restoreInsert) return;
        i.wanted = Object.assign({}, i.wanted || { name: String(key).replace(/^x:/, ""), source: "x" }, { removed: true });
        i.fields = ["removed"];
        i.gen = ++st.seq;
        i.client_op_id = cmNewUuid();
        dirty = true;
      });
    });
    if (dirty) save(st);
  }
  function cmShopAllowRestore(key) {
    if (!key) return;
    cmShopDeniedClear(key);
    extrasGoneClear(key);
    shopGoneClearMenu(key);
  }
  function cmNewUuid() {
    try {
      if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function shopHaveUntilCanon(v) {
    if (v == null || v === "") return null;
    const s = String(v).trim();
    if (!s) return null;
    /* Le serveur renvoie la même date écrite autrement (« +00:00 » au lieu de « .000Z ») : comparer l'instant. */
    const t = Date.parse(s);
    return Number.isNaN(t) ? s : new Date(t).toISOString();
  }
  function shopCanon(w) {
    if (!w || w.removed) return { removed: true, name: "", qty: "", unit: "", aisle: "Divers", done: false, source: "", have_until: null };
    return {
      removed: false,
      name: String(w.name || w.t || "").trim().toLowerCase(),
      qty: String(w.qty == null ? "" : w.qty).trim(),
      unit: String(w.unit == null ? "" : w.unit).trim(),
      aisle: String(w.aisle || "").trim() || "Divers",
      done: !!w.done,
      source: String(w.source || ""),
      have_until: shopHaveUntilCanon(w.have_until)
    };
  }
  function shopCanonSame(a, b) {
    return JSON.stringify(shopCanon(a)) === JSON.stringify(shopCanon(b));
  }
  function shopServerRowList(server) {
    if (server == null) return [];
    if (Array.isArray(server)) return server.filter(Boolean);
    if (typeof server !== "object") return [];
    return Object.keys(server).map(k => {
      const r = server[k];
      if (!r) return null;
      if (!r.k) return Object.assign({}, r, { k });
      return r;
    }).filter(Boolean);
  }
  function shopRowFromServer(server, intent) {
    const rows = server && typeof server === "object" ? server : {};
    const list = shopServerRowList(server);
    if (intent && intent.row_id) {
      const hit = list.find(r => r && String(r.id) === String(intent.row_id));
      if (hit) return clone(hit);
    }
    if (intent && intent.client_op_id) {
      const hit = list.find(r => r && r.client_op_id && r.client_op_id === intent.client_op_id);
      if (hit) return clone(hit);
    }
    if (intent && intent.key && !Array.isArray(rows) && rows[intent.key]) return clone(rows[intent.key]);
    if (intent && intent.key) {
      const hit = list.find(r => r && (r.k === intent.key || cmShopKey(r) === intent.key));
      if (hit) return clone(hit);
    }
    return null;
  }
  function cmShopServerAcksIntent(intent, server) {
    if (!intent || intent.kind !== "shop" || intent.status !== "pending") return false;
    const want = intent.wanted || {};
    if (want.removed) {
      if (cmShopManualInsertIntent(intent)) return false;
      if (!intent.before) return false;
      const hadServer = !!(intent.row_id || intent.before.id);
      const row = shopRowFromServer(server, intent);
      if (!hadServer && !row) return false;
      return !row || !!row.removed;
    }
    const row = shopRowFromServer(server, intent);
    if (!row || row.removed) return false;
    if (intent.row_id && row.id && String(intent.row_id) === String(row.id)) {
      return shopCanonSame(want, row);
    }
    if (!intent.before) {
      if (intent.client_op_id && row.client_op_id && intent.client_op_id === row.client_op_id) return true;
      return shopCanonSame(want, row) && !!row.id;
    }
    return shopCanonSame(want, row);
  }
  function cmShopIntentApplyServerAck(intent, row, shopRev) {
    if (!intent || intent.status !== "pending") return;
    if (row && row.id) intent.row_id = row.id;
    intent.status = "saved";
    if (intent.wanted && intent.wanted.removed) cmShopDeniedRecord(intent.key, { rev: shopRev });
    if (intent.wanted && intent.wanted.restoreInsert && !intent.before && row) {
      cmShopDeniedClear(intent.key);
      cmShopAllowRestore(intent.key);
    }
  }
  function cmPruneShopIntentStates(st) {
    st.intents = (st.intents || []).filter(i => i.status === "pending" || i.status === "conflict");
    if (!st.intents.some(i => i && i.kind === "shop" && (i.status === "pending" || i.status === "conflict"))) {
      cmClearShopPendingFile();
    }
  }
  function cmReconcilePendingShopWithServer(serverRows) {
    const st = load();
  if (serverRows != null) {
      if (Array.isArray(serverRows)) {
        const map = {};
        serverRows.forEach(r => {
          if (!r) return;
          const k = cmShopKey(r);
          if (k) map[k] = clone(r);
        });
        st.shopServer = map;
      } else st.shopServer = clone(serverRows);
    }
    const server = st.shopServer;
    if (!server) return { changed: false, pending: cmHasShopPending() };
    let changed = false;
    (st.intents || []).forEach(i => {
      if (i.kind !== "shop" || i.status !== "pending") return;
      if (!cmShopServerAcksIntent(i, server)) return;
      cmShopIntentApplyServerAck(i, shopRowFromServer(server, i), st.shopRev);
      changed = true;
    });
    if (changed) {
      cmPruneShopIntentStates(st);
      st._shopPendingTouched = true;
      save(st);
    }
    return { changed, pending: cmHasShopPending() };
  }
  /* Article rajouté APRÈS avoir été retiré (papier alu chaque semaine) : la marque « retiré » est plus ancienne
     que la ligne du serveur, elle ne vaut plus. Sinon un téléphone qui garde la marque efface le nouvel ajout. */
  const shopAliveSince = {};
  function shopTombAt(key) {
    const k = String(key || "");
    let at = 0;
    try {
      const hit = loadShopDeniedMap()[k];
      if (hit) at = Math.max(at, typeof hit === "object" ? Number(hit.at) || 0 : Number(hit) || 0);
    } catch (e) {}
    try {
      const m = liveMenu();
      if (m && m.shopGone) at = Math.max(at, Number(m.shopGone[k]) || 0);
      if (m && m.extrasGone && k.indexOf("x:") === 0) at = Math.max(at, Number(m.extrasGone[k.slice(2)]) || 0);
    } catch (e) {}
    return at;
  }
  function cmShopNoteServerRows(rows) {
    (Array.isArray(rows) ? rows : [rows]).forEach(r => {
      if (!r || !r.created_at) return;
      const k = cmShopKey(r), t = Date.parse(r.created_at);
      if (!k || String(k).startsWith("carnet:") || !(t > 0)) return;
      if (!(shopAliveSince[k] >= t)) shopAliveSince[k] = t;
    });
  }
  function shopReAddedAfterRemoval(key) {
    const t = shopAliveSince[String(key || "")];
    if (!(t > 0) || cmShopRemoved(key)) return false;
    const at = shopTombAt(key);
    return at > 0 && t > at + 10000;
  }
  function cmShopTombstoned(key) {
    if (!key) return false;
    /* Ingrédient d'un repas : seul un retrait pas encore envoyé le bloque. Ensuite c'est le menu qui décide
       (acheté, repas retiré) ; une interdiction gardée sans fin empêchait les repas suivants de le redemander. */
    if (String(key).startsWith("carnet:")) return cmShopRemoved(key);
    if (shopReAddedAfterRemoval(key)) return false;
    if (cmShopDeniedHas(key)) return true;
    if (shopGoneHasKey(key)) return true;
    if (typeof cmShopRemoved === "function" && cmShopRemoved(key)) return true;
    return extrasGoneHas(key);
  }
  function cmShopManualInsertIntent(i) {
    return !!(i && i.kind === "shop" && i.status === "pending" && !i.before && String(i.key || "").indexOf("x:") === 0);
  }
  function shopIntentIsFreshInsert(i) {
    if (!cmShopManualInsertIntent(i) || !i.wanted || i.wanted.removed) return false;
    if (i.wanted.restoreInsert) return true;
    if (cmShopDeniedHas(i.key) || shopGoneHasKey(i.key)) return false;
    return true;
  }
  function cmClearShopHoldForManualTransmit(batch) {
    if (!batch || !batch.some(i => cmShopManualInsertIntent(i))) return false;
    let cleared = false;
    try {
      if (typeof menu !== "undefined" && menu && menu.shopHold) {
        menu.shopHold = false;
        cleared = true;
        if (typeof saveMenu === "function") saveMenu();
      }
    } catch (e) {}
  if (!cleared && typeof mzResumeShopGeneration === "function") {
      try { mzResumeShopGeneration(); cleared = true; } catch (e) {}
    }
    return cleared;
  }
  function cmShopRestoreManualInsertIntent(i, st) {
    if (!cmShopManualInsertIntent(i) || !(i.wanted && i.wanted.removed)) return false;
    try { cmShopAllowRestore(i.key); } catch (e) {}
    i.wanted = Object.assign({}, i.wanted, { removed: false });
    i.fields = ["name", "qty", "unit", "done", "aisle", "source"];
    i.gen = ++st.seq;
    i.client_op_id = cmNewUuid();
    return true;
  }
  function rebaseShopIntents(st) {
    (st.intents || []).forEach(i => {
      if (i.kind !== "shop" || i.status !== "pending") return;
      if (cmShopTombstoned(i.key) && !(i.wanted && i.wanted.removed) && !(i.wanted && i.wanted.restoreInsert)) {
        if (cmShopManualInsertIntent(i)) {
          try { cmShopAllowRestore(i.key); } catch (e) {}
          return;
        }
        i.wanted = Object.assign({}, i.wanted || { name: String(i.key).replace(/^x:/, ""), source: "x" }, { removed: true });
        i.fields = ["removed"];
        i.gen = ++st.seq;
        i.client_op_id = cmNewUuid();
        return;
      }
      if (i.wanted && i.wanted.removed && shopIntentIsFreshInsert(i)) {
        try { cmShopAllowRestore(i.key); } catch (e) {}
        i.wanted = Object.assign({}, i.wanted, { removed: false });
        i.fields = ["name", "qty", "unit", "done", "aisle", "source"];
        i.gen = ++st.seq;
        i.client_op_id = cmNewUuid();
        return;
      }
      const row = shopRowFromServer(st.shopServer, i);
      if (i.wanted && i.wanted.removed && !row) {
        const hadServer = !!(i.row_id || (i.before && i.before.id));
        if (hadServer) i.status = "saved";
        return;
      }
      if (!row) {
        if (cmShopTombstoned(i.key) && !(i.wanted && i.wanted.restoreInsert) && !cmShopManualInsertIntent(i)) {
          i.status = "saved";
        }
        return;
      }
      if (cmShopServerAcksIntent(i, st.shopServer)) {
        cmShopIntentApplyServerAck(i, row, st.shopRev);
        return;
      }
      if (shopCanonSame(i.wanted, row)) {
        if (!shopIntentIsFreshInsert(i)) i.status = "saved";
        return;
      }
      if (i.projection && !i.before && i.wanted && !i.wanted.removed) {
        /* « Nouvel » article du recalcul qui existait déjà : on garde ce que la personne avait coché. */
        i.wanted = Object.assign({}, i.wanted, { done: !!row.done, have_until: row.have_until == null ? null : row.have_until });
        i.fields = (i.fields || []).filter(f => SHOP_USER_FIELDS.indexOf(f) < 0);
        if (shopCanonSame(i.wanted, row)) { i.status = "saved"; return; }
      }
      i.before = row;
      if (row && row.id) i.row_id = row.id;
    });
    st.intents = st.intents.filter(i => i.status === "pending" || i.status === "conflict");
  }
  function extrasGoneHas(key) {
    const k = String(key || "");
    if (k.indexOf("x:") !== 0) return false;
    const name = k.slice(2);
    if (!name) return false;
    try {
      const gone = liveMenu() && liveMenu().extrasGone;
      return !!(gone && gone[name]);
    } catch (e) { return false; }
  }
  function extrasGoneClear(key) {
    const k = String(key || "");
    if (k.indexOf("x:") !== 0) return;
    const name = k.slice(2);
    try {
      const m = liveMenu();
      if (!m || !m.extrasGone || !(name in m.extrasGone)) return;
      const o = Object.assign({}, m.extrasGone);
      delete o[name];
      m.extrasGone = o;
    } catch (e) {}
  }
  function cmHonorExtrasGone(goneMap) {
    const gone = goneMap || (liveMenu() && liveMenu().extrasGone) || {};
    const st = load();
  let dirty = false;
    Object.keys(gone).forEach(name => {
      if (!name || !(Number(gone[name]) > 0)) return;
      const key = "x:" + name;
      st.intents.forEach(i => {
        if (i.kind !== "shop" || i.status !== "pending") return;
        if (i.key !== key) return;
        if (cmShopManualInsertIntent(i)) return;
        if (i.wanted && i.wanted.removed) return;
        i.wanted = Object.assign({}, i.wanted || { name, source: "x" }, { removed: true });
        i.fields = ["removed"];
        i.gen = ++st.seq;
        i.client_op_id = cmNewUuid();
        dirty = true;
      });
      const open = st.intents.find(i => i.kind === "shop" && i.key === key && (i.status === "pending" || i.status === "conflict"));
      if (!open || (open.wanted && open.wanted.removed)) return;
      cmNoteShop(key, open.wanted, Object.assign({}, open.wanted || { name, source: "x" }, { removed: true }), ["removed"]);
    });
    if (dirty) save(st);
  }
  function envelope() {
    const m = liveMenu();
    return { menu: m ? clone(m) : { weeks: {} }, priv: {}, at: 0 };
  }
  function putSlot(env, week, key, value) {
    env.menu = env.menu || {};
    env.menu.weeks = env.menu.weeks || {};
    env.menu.weeks[week] = Object.assign({}, env.menu.weeks[week] || {});
    if (value == null) delete env.menu.weeks[week][key];
    else env.menu.weeks[week][key] = clone(value);
  }
  function putField(env, field, value) {
    env.menu = env.menu || {};
    env.menu[field] = clone(value);
  }
  function slotOf(env, week, key) {
    const weeks = env && env.menu && env.menu.weeks;
    return weeks && weeks[week] ? weeks[week][key] : null;
  }
  function markOpen(st) {
    const hit = st.intents.some(i => i.status === "pending" || i.status === "conflict");
    if (hit) {
      try { if (typeof LS !== "undefined" && LS.set) LS.set("cm_cloud_dirty", true); } catch (e) {}
    }
  }

  function dropSnap(snap) {
    if (!snap || !snap.length) return;
    const st = load();
    st.intents = st.intents.filter(i => !snap.some(s => s.id === i.id && s.gen === i.gen));
    if (!st.intents.some(i => i.kind !== "shop" && (i.status === "pending" || i.status === "conflict"))) st.base = null;
    save(st);
  }
  function cmPendingIntents() {
    return load().intents.filter(i => i.status === "pending" || i.status === "conflict").map(clone);
  }

  function cmNoteSlot(week, key, before, after) {
    if (quiet || !week || !key) return;
    if (!canWriteMetierNow()) return;
    if (same(before, after)) return;
    const st = load();
    const pending = st.intents.find(i => i.status === "pending" && i.kind === "slot" && i.week === week && i.key === key);
    if (pending) {
      pending.wanted = clone(after);
      pending.gen = ++st.seq;
      markOpen(st);
      save(st);
      return;
    }
    const conflict = st.intents.find(i => i.status === "conflict" && i.kind === "slot" && i.week === week && i.key === key);
    if (!st.base) st.base = envelope();
    if (conflict) putSlot(st.base, week, key, conflict.server);
    else if (!st.intents.some(i => i.week === week && i.key === key && i.status === "pending")) putSlot(st.base, week, key, before);
    const id = ++st.seq;
    st.intents.push({
      id: id, gen: id, kind: "slot", week: week, key: key,
      before: clone(conflict ? conflict.server : before),
      wanted: clone(after), status: "pending"
    });
    markOpen(st);
    save(st);
  }

  function cmNoteField(field, before, after) {
    if (quiet || !field) return;
    if (!canWriteMetierNow()) return;
    if (same(before, after)) return;
    const st = load();
    const pending = st.intents.find(i => i.status === "pending" && i.kind === "field" && i.field === field);
    if (pending) {
      pending.wanted = clone(after);
      pending.gen = ++st.seq;
      markOpen(st);
      save(st);
      return;
    }
    if (!st.base) st.base = envelope();
    putField(st.base, field, before);
    const id = ++st.seq;
    st.intents.push({
      id: id, gen: id, kind: "field", field: field,
      before: clone(before), wanted: clone(after), status: "pending"
    });
    markOpen(st);
    save(st);
  }

  function cmShopKey(row) {
    if (!row) return "";
    if (row.k) return String(row.k);
    const src = String(row.source || "");
    if (src.startsWith("carnet:")) return src;
    const name = String(row.name || row.t || row.n || "").trim().toLowerCase();
    if (src.startsWith("menu:")) return src + ":" + name;
    if (src.startsWith("x:") && src.length > 2) return src;
    if (row.key && !row.name && !row.t) return "carnet:" + row.key;
    return "x:" + name;
  }
  /* Révision des corrections de recettes avec laquelle cet appareil calcule les Courses (E7).
     Dans le Carnet : celle réellement chargée en mémoire ; dans Maisonnée : celle du cache partagé. */
  function cmCorrRevNow() {
    try { if (typeof cmCorr !== "undefined" && cmCorr && cmCorr.rev) return cmCorr.rev(); } catch (e) {}
    try { const d = JSON.parse(localStorage.getItem("cm_corrections") || "null"); return (d && Number(d.rev)) || 0; } catch (e) { return 0; }
  }
  async function cmCorrReload(sb) {
    try {
      if (typeof cmCorrectionsRefresh === "function" && typeof cloud !== "undefined" && cloud.user) await cmCorrectionsRefresh(sb, cloud.user.id);
      else if (typeof mzCorrectionsRefresh === "function") await mzCorrectionsRefresh();
    } catch (e) {}
  }
  function cmNoteShop(key, before, after, fields) {
    if (quiet || !key) return;
    if (!canNoteShopLedgerNow()) return;
    if (after && !after.removed && after.restoreInsert) cmShopAllowRestore(key);
    if (after && !after.removed && !after.restoreInsert && cmShopTombstoned(key)) {
      if (before == null) cmShopAllowRestore(key);
      else {
        after = Object.assign({}, after, { removed: true });
        fields = ["removed"];
      }
    }
    const b = before == null ? null : clone(before);
    const a = after == null ? null : clone(after);
    if (same(b, a)) return;
    const changed = fields && fields.length ? fields.slice() : ["name", "qty", "unit", "done", "aisle", "source", "removed", "have_until"];
    const st = load();
    const corrRev = cmCorrRevNow();
    const rowId = (b != null && a && (a.id || a.row_id)) || (b && (b.id || b.row_id)) || null;
    const pending = st.intents.find(i => i.status === "pending" && i.kind === "shop" && (i.key === key || (rowId && i.row_id && String(i.row_id) === String(rowId))));
    if (pending) {
      if (cmShopManualInsertIntent(pending) && a && a.removed) return;
      pending.corr_rev = corrRev;
      if (a && !a.removed && a.restoreInsert) cmShopAllowRestore(key);
      if (pending.wanted && pending.wanted.removed && !(a && a.removed)) {
        pending.wanted = a;
        pending.fields = Array.from(new Set([].concat(pending.fields || [], changed)));
        pending.gen = ++st.seq;
        pending.key = key;
        pending.client_op_id = cmNewUuid();
        markOpen(st);
        save(st);
        return true;
      }
      if (!shopCanonSame(pending.wanted, a)) pending.client_op_id = cmNewUuid();
      pending.wanted = a;
      pending.fields = Array.from(new Set([].concat(pending.fields || [], changed)));
      pending.gen = ++st.seq;
      pending.key = key;
      if (rowId) pending.row_id = rowId;
      if (a && pending.row_id && !a.id) a.id = pending.row_id;
      markOpen(st);
      save(st);
      return true;
    }
    if (a && !a.removed && a.restoreInsert) cmShopAllowRestore(key);
    const conflict = st.intents.find(i => i.status === "conflict" && i.kind === "shop" && i.key === key);
    const origin = conflict && conflict.server != null ? clone(conflict.server) : b;
    if (a && a.removed && !(rowId || (b && b.id) || (origin && origin.id)) && cmShopOpen(key)) return;
    const id = ++st.seq;
    const wanted = a ? clone(a) : a;
    if (wanted && origin == null && wanted.id) delete wanted.id;
    st.intents.push({
      id: id, gen: id, kind: "shop", key: key,
      row_id: rowId, client_op_id: cmNewUuid(), corr_rev: corrRev,
      before: origin, wanted: wanted, fields: changed, status: "pending"
    });
    markOpen(st);
    save(st);
    return true;
  }
  /* « Coché » et « J'ai déjà » sont des gestes de la personne : le recalcul de la liste (pont) ne les décide jamais.
     Il peut tourner avant d'avoir reçu la liste du serveur, et annulait alors les coches à la réouverture. */
  const SHOP_USER_FIELDS = ["done", "have_until"];
  function cmShopKeepUserState(k, a) {
    const st = load();
    const open = st.intents.find(i => i.status === "pending" && i.kind === "shop" && i.key === k && i.wanted && !i.wanted.removed);
    const row = shopRowFromServer(st.shopServer, { key: k });
    const out = Object.assign({}, a);
    SHOP_USER_FIELDS.forEach(f => {
      const from = open && (open.fields || []).indexOf(f) >= 0 ? open.wanted : row;
      if (from) out[f] = f === "done" ? !!from[f] : (from[f] == null ? null : from[f]);
    });
    return { after: out, row: row };
  }
  function cmNoteShopDiff(beforeList, afterList, opts) {
    if (quiet) return;
    const keepCarnet = !!(opts && opts.keepCarnet);
    const allowCarnetRemove = !!(opts && opts.allowCarnetRemove) && !keepCarnet;
    const B = new Map(), A = new Map();
    (beforeList || []).forEach(i => { if (i && i.k) B.set(i.k, i); });
    (afterList || []).forEach(i => { if (i && i.k) A.set(i.k, i); });
    const cols = ["name", "qty", "unit", "aisle", "source"];
    new Set(Array.from(B.keys()).concat(Array.from(A.keys()))).forEach(k => {
      let b = B.get(k) || null, a = A.get(k) || null;
      if (a && !a.removed) {
        const kept = cmShopKeepUserState(k, a);
        a = kept.after;
        /* Déjà sur le serveur : ce n'est pas un nouvel article, seulement une éventuelle mise à jour. */
        if (!b && kept.row && !cmShopOpen(k)) b = Object.assign({ k: k }, kept.row);
      }
      if (b && !a) {
        if (String(k).startsWith("carnet:") && !allowCarnetRemove) return;
        /* Absence d'un manuel dans une projection locale ≠ suppression volontaire (pont, saveMenu, sync). */
        if (String(k).startsWith("x:") && !cmShopRemoved(k)) return;
        if (cmShopOpen(k) && !cmShopRemoved(k)) return;
        cmNoteShop(k, b, Object.assign({}, b, { removed: true }), ["removed"]);
        return;
      }
      if (!b && a) {
        if (a.removed) return;
        if (cmShopTombstoned(k)) return;
        if (cmShopOpen(k) && cmShopRemoved(k) && !a.removed) {
          cmNoteShop(k, b, Object.assign({}, a, { removed: false }), cols);
          return;
        }
        if (cmShopOpen(k)) return;
        if (cmNoteShop(k, null, Object.assign({}, a, { removed: false }), cols)) cmShopMarkProjection(k);
        return;
      }
      const changed = cols.filter(f => !same(b[f] == null ? null : b[f], a[f] == null ? null : a[f]));
      if (changed.length) {
        if (cmShopTombstoned(k)) return;
        cmNoteShop(k, b, Object.assign({}, a, { removed: false }), changed);
      }
    });
  }
  function cmShopMarkProjection(key) {
    const st = load();
    const i = st.intents.find(x => x.status === "pending" && x.kind === "shop" && x.key === key);
    if (i) { i.projection = true; save(st); }
  }
  function cmShopOpen(key) {
    return load().intents.some(i => i.kind === "shop" && i.key === key && (i.status === "pending" || i.status === "conflict"));
  }
  function cmShopRemoved(key) {
    return load().intents.some(i => i.kind === "shop" && i.key === key && (i.status === "pending" || i.status === "conflict") && i.wanted && i.wanted.removed);
  }
  /** Annulation locale finish : retire seulement les intents removed de ce finish (pas les ✕ volontaires). */
  function cmRevokeShopFinishRemovals(keys) {
    const want = new Set((keys || []).map(k => String(k)));
    if (!want.size) return { dropped: 0 };
    const st = load();
    let dropped = 0;
    st.intents = st.intents.filter(i => {
      if (!i || i.kind !== "shop" || i.status !== "pending") return true;
      if (!want.has(String(i.key))) return true;
      if (!(i.wanted && i.wanted.removed)) return true;
      dropped++;
      return false;
    });
    save(st);
    return { dropped };
  }
  function cmHasPending() {
    return load().intents.some(i => i.status === "pending");
  }
  function cmHasMenuPending() {
    return load().intents.some(i => i.status === "pending" && i.kind !== "shop");
  }
  function cmHasOpenIntent() {
    const st = load();
    return st.intents.some(i => i.status === "pending" || i.status === "conflict");
  }
  function cmPendingFieldWanted(field) {
    const i = load().intents.find(x => (x.status === "pending" || x.status === "conflict") && x.kind === "field" && x.field === field);
    return i ? clone(i.wanted) : null;
  }
  function cmPendingFieldIntent(field) {
    const i = load().intents.find(x => (x.status === "pending" || x.status === "conflict") && x.kind === "field" && x.field === field);
    return i ? { wanted: clone(i.wanted), before: clone(i.before || {}) } : null;
  }
  function cmIntentOpen(week, key) {
    return load().intents.some(i => (i.status === "pending" || i.status === "conflict") && i.week === week && i.key === key);
  }
  function cmOpenConflicts() {
    return load().intents.filter(i => i.status === "conflict");
  }

  function proposalFrom(base, batch) {
    const next = clone(base || { menu: { weeks: {} }, priv: {}, at: 0 });
    next.menu = next.menu || { weeks: {} };
    next.menu.weeks = next.menu.weeks || {};
    batch.forEach(i => {
      if (i.kind === "shop") return;
      if (i.kind === "field") next.menu[i.field] = clone(i.wanted);
      else {
        next.menu.weeks[i.week] = Object.assign({}, next.menu.weeks[i.week] || {});
        next.menu.weeks[i.week][i.key] = clone(i.wanted);
      }
    });
    return next;
  }

  function cmNoteServer(envelopeIn, rev, at) {
    const st = load();
    if (rev != null && st.serverRev != null && Number(rev) < Number(st.serverRev)) return false;
    if (at && st.serverAt && String(at) < String(st.serverAt)) return false;
    st.server = clone(envelopeIn);
    if (rev != null) st.serverRev = Number(rev);
    if (at) st.serverAt = String(at);
    save(st);
    return true;
  }

  function cmReconcileMenu() {
    const st = load();
    const m = liveMenu();
    if (!m || !st.server || !st.server.menu) return;
    const serverWeeks = st.server.menu.weeks || {};
    const open = new Set(st.intents.filter(i => (i.status === "pending" || i.status === "conflict") && i.kind === "slot").map(i => i.week + "|" + i.key));
    quiet = true;
    try {
      m.weeks = m.weeks || {};
      Object.keys(serverWeeks).forEach(wk => {
        m.weeks[wk] = m.weeks[wk] || {};
        Object.keys(serverWeeks[wk] || {}).forEach(key => {
          if (open.has(wk + "|" + key)) return;
          m.weeks[wk][key] = clone(serverWeeks[wk][key]);
        });
      });
      st.intents.forEach(i => {
        if (i.status !== "pending" && i.status !== "conflict") return;
        if (i.kind === "shop") return;
        if (i.kind === "field") { m[i.field] = clone(i.wanted); return; }
        m.weeks[i.week] = m.weeks[i.week] || {};
        m.weeks[i.week][i.key] = clone(i.wanted);
      });
    } finally { quiet = false; }
  }

  function cmAdoptRemote(envelopeIn, rev, at) {
    cmNoteServer(envelopeIn, rev, at);
    cmReconcileMenu();
    cmPaintConflicts();
  }
  function cmAdoptShopRev(rev) {
    const n = Number(rev);
    if (!Number.isFinite(n)) return;
    const st = load();
    if (st.shopRev == null || n >= Number(st.shopRev)) {
      st.shopRev = n;
      save(st);
    }
  }
  function cmShopIntentSurvivesLocalReset(i) {
    if (!i || i.kind !== "shop") return false;
    if (i.status === "conflict") return true;
    if (i.status !== "pending") return false;
    const key = String(i.key || "");
    const manual = key.indexOf("x:") === 0;
    if (!manual) return false;
    if (i.wanted && i.wanted.removed) return true;
    if (!i.before) return true;
    return true;
  }
  /* Seulement ce qui reste à envoyer (un conflit attend un choix, il ne repart pas tout seul). */
  function cmHasShopUnsent() {
    return load().intents.some(i => i && i.kind === "shop" && i.status === "pending");
  }
  function cmHasShopPending() {
    return load().intents.some(i => i && i.kind === "shop" && (i.status === "pending" || i.status === "conflict"));
  }
  function cmForgetShopLocal() {
    const st = load();
    const shopBefore = (st.intents || []).filter(i => i && i.kind === "shop");
    rebaseShopIntents(st);
    const kept = [];
    st.intents = (st.intents || []).filter(i => {
      if (!i || i.kind !== "shop") return true;
      if (i.status === "saved") return false;
      if (cmShopIntentSurvivesLocalReset(i)) {
        kept.push(i.key);
        return true;
      }
      return false;
    });
    st.shopServer = null;
    save(st);
    return {
      shopRev: st.shopRev,
      pending: st.intents.filter(i => i && i.status === "pending").length,
      shopKept: kept.length,
      shopDropped: shopBefore.length - kept.length
    };
  }
  function cmShopServerList() {
    const st = load();
    const s = st.shopServer;
    if (s == null) return null;
    if (Array.isArray(s)) return s.map(clone);
    return Object.keys(s).map(k => s[k]).filter(Boolean).map(clone);
  }
  function cmAdoptShopSnapshot(rev, rows) {
    const st = load();
    const n = Number(rev);
    if (Number.isFinite(n) && st.shopRev != null && n < Number(st.shopRev)) return false;
    if (Number.isFinite(n) && (st.shopRev == null || n >= Number(st.shopRev))) st.shopRev = n;
    if (rows != null) {
      if (Array.isArray(rows)) {
        const map = {};
        rows.forEach(r => {
          if (!r) return;
          const k = cmShopKey(r);
          if (k) map[k] = clone(r);
        });
        st.shopServer = map;
      } else st.shopServer = clone(rows);
    }
    rebaseShopIntents(st);
    const rec = st.shopServer ? cmReconcilePendingShopWithServer(st.shopServer) : null;
    if (!rec || !rec.changed) {
      cmPruneShopIntentStates(st);
      save(st);
    }
    return true;
  }

  const RECOVER_FIELDS = [
    "checked", "checkedQty", "shopDays", "shopViewDays", "extras", "trips", "extrasGone", "shopGone",
    "people", "prefs", "have", "bought", "shopExtra", "shopTickGen", "shopBoughtUntil",
    "missed", "buyLog", "shopNameOverrides"
  ];
  /** Champs menu autorisés en Preview A/B (pas weeks / repas planifiés). */
  const PREVIEW_AB_SHOP_FIELDS = new Set([
    "checked", "checkedQty", "shopDays", "shopViewDays", "extras", "trips", "extrasGone", "shopGone",
    "have", "bought", "shopBoughtUntil", "missed", "buyLog", "shopExtra", "shopTickGen",
    "shopNameOverrides", "shopHold"
  ]);
  function stripMenuMeta(m) {
    const o = clone(m && typeof m === "object" ? m : { weeks: {} });
    delete o.mzBase;
    delete o.at;
    return o;
  }
  function asEnvelope(v) {
    if (!v || typeof v !== "object") return null;
    if (v.menu && typeof v.menu === "object") {
      return { menu: stripMenuMeta(v.menu), priv: v.priv && typeof v.priv === "object" ? clone(v.priv) : {}, at: v.at || 0 };
    }
    return { menu: stripMenuMeta(v), priv: {}, at: 0 };
  }
  function cmRecoverDirtyCache(localMenu, knownRaw, currentEnv) {
    if (typeof cmC1On === "function" && cmC1On()) {
      return { ok: true, noted: false, abandoned: true };
    }
    const st = load();
    if (st.intents.some(i => (i.status === "pending" || i.status === "conflict") && i.kind !== "shop")) {
      return { ok: true, noted: true, skipped: true };
    }
    const local = asEnvelope({ menu: localMenu || (liveMenu() ? clone(liveMenu()) : { weeks: {} }) });
    const known = asEnvelope(knownRaw);
    const current = asEnvelope(currentEnv);
    if (!local) return { ok: false, blocked: true, message: "Cache local illisible" };
    if (!known) {
      if (current && same(local.menu, current.menu)) return { ok: true, noted: false };
      return { ok: false, blocked: true, message: "Dernière version serveur inconnue" };
    }
    const localWeeks = local.menu.weeks || {};
    const knownWeeks = known.menu.weeks || {};
    for (const wk of Object.keys(knownWeeks)) {
      const kw = knownWeeks[wk] || {};
      const lw = localWeeks[wk];
      if (lw == null) return { ok: false, blocked: true, message: "Cache local incomplet" };
      for (const sk of Object.keys(kw)) {
        if (String(sk).indexOf("__") === 0) continue;
        if (lw[sk] == null && kw[sk] != null) return { ok: false, blocked: true, message: "Cache local incomplet" };
      }
    }
    if (!st.base) {
      st.base = clone(known);
      save(st);
    }
    Object.keys(localWeeks).concat(Object.keys(knownWeeks)).filter((wk, i, a) => a.indexOf(wk) === i).forEach(wk => {
      const lw = localWeeks[wk] || {};
      const kw = knownWeeks[wk] || {};
      Object.keys(lw).concat(Object.keys(kw)).filter((sk, i, a) => a.indexOf(sk) === i).forEach(sk => {
        if (String(sk).indexOf("__") === 0) return;
        if (same(lw[sk], kw[sk])) return;
        if (load().intents.some(i => i.kind === "slot" && i.week === wk && i.key === sk && (i.status === "pending" || i.status === "conflict"))) return;
        if (lw[sk] == null) return;
        cmNoteSlot(wk, sk, kw[sk], lw[sk]);
      });
    });
    RECOVER_FIELDS.forEach(f => {
      if (same(local.menu[f], known.menu[f])) return;
      if (load().intents.some(i => i.kind === "field" && i.field === f && (i.status === "pending" || i.status === "conflict"))) return;
      cmNoteField(f, known.menu[f], local.menu[f]);
    });
    return { ok: true, noted: load().intents.some(i => i.status === "pending" && i.kind !== "shop") };
  }

  function slotTomb(s) {
    return !!(s && s.__removed && !(s.id || s.note || s.left || String(s.label || "").trim()));
  }
  function cmNoteMenuDiff(fromMenu, toMenu) {
    const fromWeeks = (fromMenu && fromMenu.weeks) || {};
    const toWeeks = (toMenu && toMenu.weeks) || {};
    Object.keys(fromWeeks).concat(Object.keys(toWeeks)).filter((wk, i, a) => a.indexOf(wk) === i).forEach(wk => {
      const a = fromWeeks[wk] || {};
      const b = toWeeks[wk] || {};
      Object.keys(a).concat(Object.keys(b)).filter((sk, i, arr) => arr.indexOf(sk) === i).forEach(sk => {
        if (String(sk).indexOf("__") === 0) return;
        if (same(a[sk], b[sk])) return;
        const wanted = (b[sk] == null && a[sk] != null && !slotTomb(a[sk]))
          ? { __removed: true, rmAt: Date.now() }
          : b[sk];
        if (wanted == null) return;
        cmNoteSlot(wk, sk, a[sk], wanted);
      });
    });
    return load().intents.some(i => i.status === "pending" && i.kind === "slot");
  }

  function conflictHit(conflicts, intent) {
    return (conflicts || []).some(c => {
      if (!c) return false;
      if (intent.kind === "field") return c.field === intent.field || c.key === intent.field;
      if (intent.kind === "shop") return c.key === intent.key && (c.kind === "shop" || c.field);
      return c.week === intent.week && c.key === intent.key;
    });
  }

  async function cmCommitMenu(sb, again) {
    if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
      return mzCloudFirst.refuse();
    }
    const st = load();
    let batch = st.intents.filter(i => i.status === "pending" && i.kind !== "shop");
    if (typeof cmPreviewAbShopOnly === "function" && cmPreviewAbShopOnly()) {
      batch = batch.filter(i => i.kind === "field" && PREVIEW_AB_SHOP_FIELDS.has(i.field));
    }
    if (!batch.length) return { ok: true, applied: false, empty: true, pending: false, retry: false, conflicts: [] };
    const snap = batch.map(i => ({ id: i.id, gen: i.gen }));
    const proposal = proposalFrom(st.base, batch);
    const touched = {
      slots: batch.filter(i => i.kind === "slot").map(i => ({ week: i.week, key: i.key })),
      fields: batch.filter(i => i.kind === "field").map(i => i.field).filter((f, n, a) => a.indexOf(f) === n)
    };
    let data = null, error = null;
    try {
      if (!sb || typeof sb.rpc !== "function") throw Object.assign(new Error("Registre de synchronisation indisponible"), { code: "PGRST202" });
      const res = await sb.rpc("user_state_commit", {
        p_owner: typeof stateUid === "function" ? stateUid() : null,
        p_expected_rev: st.serverRev == null ? 0 : st.serverRev,
        p_base: st.base,
        p_next: proposal,
        p_touched: touched
      });
      data = res && res.data;
      error = res && res.error;
    } catch (e) { error = e; }
    if (data && data.ok === false && data.error === "rev_mismatch" && !again) {
      const fresh = load();
      if (data.menu) fresh.server = data.menu;
      if (data.menu_rev != null) fresh.serverRev = Number(data.menu_rev);
      save(fresh);
      return cmCommitMenu(sb, true);
    }
    if (error || !data || data.ok !== true) {
      dropSnap(snap);
      const code = (error && error.code) || (data && data.error) || "";
      const message = (error && error.message) || (data && (data.message || data.error)) || "Synchronisation refusée";
      const missing = code === "PGRST202" || (/user_state_commit/i.test(String(message)) && /not find|does not exist|schema cache|indisponible/i.test(String(message)));
      const refused = code === "42501" || /direct_write_refused/.test(String(message));
      return {
        ok: false,
        code: missing ? "PGRST202" : (refused ? "42501" : code),
        message: String(message),
        retry: false,
        conflicts: []
      };
    }
    const conflicts = data.conflicts || [];
    const fresh = load();
    if (data.menu) fresh.server = data.menu;
    if (data.menu_rev != null) fresh.serverRev = Number(data.menu_rev);
    snap.forEach(s => {
      const cur = fresh.intents.find(i => i.id === s.id);
      if (!cur || cur.gen !== s.gen || cur.status !== "pending") return;
      if (conflictHit(conflicts, cur)) {
        cur.status = "conflict";
        cur.server = cur.kind === "field"
          ? (data.menu && data.menu.menu ? data.menu.menu[cur.field] : null)
          : slotOf(data.menu, cur.week, cur.key);
      } else cur.status = "saved";
    });
    fresh.intents = fresh.intents.filter(i => i.status === "pending" || i.status === "conflict");
    const menuLeft = fresh.intents.filter(i => i.kind !== "shop");
    if (!menuLeft.length) fresh.base = null;
    else if (menuLeft.some(i => i.status === "pending")) fresh.base = proposal;
    save(fresh);
    cmReconcileMenu();
    cmPaintConflicts();
    return { ok: true, applied: data.applied !== false, conflicts: conflicts, retry: false, menuRev: data.menu_rev };
  }

  async function cmCommitSlot(sb, week, key, before, wanted) {
    cmNoteSlot(week, key, before, wanted);
    const m = liveMenu();
    if (m) {
      quiet = true;
      try {
        m.weeks = m.weeks || {};
        m.weeks[week] = m.weeks[week] || {};
        m.weeks[week][key] = clone(wanted);
      } finally { quiet = false; }
    }
    return cmCommitMenu(sb);
  }

  function shopRefuse(error, data) {
    const code = (error && error.code) || (data && data.error) || "";
    const message = (error && error.message) || (data && (data.message || data.error)) || "Synchronisation des courses refusée";
    const missing = code === "PGRST202" || (/shopping_items_commit/i.test(String(message)) && /not find|does not exist|schema cache|indisponible/i.test(String(message)));
    const refused = code === "42501" || /direct_write_refused|courses_direct_write_refused/.test(String(message));
    return {
      ok: false,
      code: missing ? "PGRST202" : (refused ? "42501" : code),
      message: String(message),
      retry: false,
      conflicts: []
    };
  }
  function cmShopTransmitReady() {
    try {
      if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) return false;
      return localStorage.getItem("mz_shop_reset_ok") === "1" && localStorage.getItem("mz_shop_reset_id") === "20261130-blank";
    } catch (e) { return false; }
  }
  async function cmCommitShop(sb, hid, again) {
    if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) {
      const queuedOff = load().intents.some(i => i && i.status === "pending" && i.kind === "shop");
      if (queuedOff) {
        return { ok: true, applied: false, empty: true, pending: true, offline: true, retry: true, conflicts: [] };
      }
      return mzCloudFirst.refuse();
    }
    const queued = load().intents.some(i => i && i.status === "pending" && i.kind === "shop");
    if (queued && !cmShopTransmitReady()) {
      return { ok: false, blocked: true, code: "shop_reset", message: "Courses en attente du nettoyage de cet appareil.", retry: false, conflicts: [] };
    }
    const st0 = load();
    let flipped = false;
    cmHonorShopGone();
    st0.intents.forEach(i => {
      if (i.status !== "pending" || i.kind !== "shop") return;
      if (cmShopRestoreManualInsertIntent(i, st0)) {
        flipped = true;
        return;
      }
      if (!i.wanted || i.wanted.removed || i.wanted.restoreInsert) return;
      if (!cmShopTombstoned(i.key)) return;
      if (shopIntentIsFreshInsert(i)) {
        try { cmShopAllowRestore(i.key); } catch (e) {}
        if (i.wanted && i.wanted.removed) {
          i.wanted = Object.assign({}, i.wanted, { removed: false });
          i.fields = ["name", "qty", "unit", "done", "aisle", "source"];
          i.gen = ++st0.seq;
          i.client_op_id = cmNewUuid();
          flipped = true;
        }
        return;
      }
      i.wanted = Object.assign({}, i.wanted, { removed: true });
      i.fields = ["removed"];
      i.gen = ++st0.seq;
      i.client_op_id = cmNewUuid();
      flipped = true;
    });
    if (flipped) save(st0);
    const st = load();
    const batch = st.intents.filter(i => i.status === "pending" && i.kind === "shop");
    if (!batch.length) return { ok: true, applied: false, empty: true, retry: false, conflicts: [] };
    cmClearShopHoldForManualTransmit(batch);
    const base = {}, next = {};
    let batchMutated = false;
    batch.forEach(i => {
      const wanted = Object.assign({}, i.wanted || {});
      if (!wanted.removed && !wanted.restoreInsert && cmShopTombstoned(i.key)) {
        if (shopIntentIsFreshInsert(i)) {
          try { cmShopAllowRestore(i.key); } catch (e) {}
          if (wanted.removed) {
            wanted.removed = false;
            i.wanted = wanted;
            i.fields = ["name", "qty", "unit", "done", "aisle", "source"];
            i.gen = ++st.seq;
            i.client_op_id = cmNewUuid();
            batchMutated = true;
          }
        } else {
          wanted.removed = true;
          i.wanted = wanted;
          i.fields = ["removed"];
          i.gen = ++st.seq;
          i.client_op_id = cmNewUuid();
          batchMutated = true;
        }
      }
      base[i.key] = i.before;
      if (i.client_op_id) wanted.client_op_id = i.client_op_id;
      if (i.row_id) wanted.id = i.row_id;
      const out = Object.assign({}, wanted);
      if (!out.restoreInsert) delete out.restoreInsert;
      next[i.key] = out;
    });
    if (batchMutated) save(st);
    const snap = batch.map(i => ({ id: i.id, gen: i.gen, client_op_id: i.client_op_id }));
    const touched = batch.map(i => {
      const t = { key: i.key, fields: i.fields || [], corr_rev: i.corr_rev || 0 };
      if (i.row_id) t.id = i.row_id;
      if (i.client_op_id) t.client_op_id = i.client_op_id;
      return t;
    });
    let data = null, error = null;
    try {
      if (!sb || typeof sb.rpc !== "function") throw Object.assign(new Error("shopping_items_commit indisponible"), { code: "PGRST202" });
      const res = await sb.rpc("shopping_items_commit", {
        p_household: hid,
        p_expected_rev: st.shopRev == null ? 0 : st.shopRev,
        p_base: base,
        p_next: next,
        p_touched: touched
      });
      data = res && res.data;
      error = res && res.error;
    } catch (e) { error = e; }
    if (data && data.ok === false && data.error === "rev_mismatch") {
      const fresh = load();
      if (data.shop_rev != null) fresh.shopRev = Number(data.shop_rev);
      if (data.rows) fresh.shopServer = data.rows;
      rebaseShopIntents(fresh);
      save(fresh);
      if (!again) return cmCommitShop(sb, hid, true);
      return {
        ok: false, code: "rev_mismatch",
        message: "La liste a changé sur le serveur — synchronisez puis réessayez.",
        retry: true, shopRev: data.shop_rev, rows: data.rows || null, conflicts: []
      };
    }
    if (data && data.ok === false && data.error === "op_id_reused") {
      const fresh = load();
      if (data.shop_rev != null) fresh.shopRev = Number(data.shop_rev);
      if (data.rows) fresh.shopServer = data.rows;
      snap.forEach(s => {
        const cur = fresh.intents.find(i => i.id === s.id && i.status === "pending");
        if (!cur || cur.gen !== s.gen) return;
        cur.status = "conflict";
        cur.server = shopRowFromServer(data.rows, cur) || cur.before;
      });
      save(fresh);
      cmPaintConflicts();
      return { ok: false, code: "op_id_reused", message: "Identifiant d'opération réutilisé", retry: false, conflicts: data.conflicts || [] };
    }
    if (data && data.ok === false && data.error === "corrections_stale") {
      /* On abandonne les seules lignes périmées (elles seront recalculées), on relit les corrections, et le reste repart. */
      const stale = new Set(data.stale_keys || []);
      dropSnap(snap.filter((s, n) => !stale.size || stale.has(batch[n].key)));
      const fresh = load();
      if (data.shop_rev != null) fresh.shopRev = Number(data.shop_rev);
      if (data.rows) fresh.shopServer = data.rows;
      rebaseShopIntents(fresh);
      save(fresh);
      await cmCorrReload(sb);
      if (!again && stale.size && load().intents.some(i => i.status === "pending" && i.kind === "shop")) {
        const rest = await cmCommitShop(sb, hid, true);
        if (!rest.ok) return rest;
      }
      return { ok: false, code: "corrections_stale", message: data.message, retry: false, rows: data.rows || null, shopRev: data.shop_rev, conflicts: [] };
    }
    if (data && data.ok === false && data.error === "shop_held") {
      dropSnap(snap);
      return { ok: false, code: "shop_held", message: "La liste Courses est encore verrouillée sur le serveur.", retry: false, conflicts: [] };
    }
    if (error || !data || data.ok !== true) {
      dropSnap(snap);
      return shopRefuse(error, data);
    }
    const held = load();
    if (data.shop_rev != null && held.shopRev != null && Number(data.shop_rev) < Number(held.shopRev)) {
      return { ok: true, applied: false, stale: true, conflicts: [], retry: false, shopRev: held.shopRev };
    }
    const conflicts = data.conflicts || [];
    const fresh = load();
    if (data.shop_rev != null && (fresh.shopRev == null || Number(data.shop_rev) >= Number(fresh.shopRev))) fresh.shopRev = Number(data.shop_rev);
    if (data.rows && (fresh.shopRev == null || data.shop_rev == null || Number(data.shop_rev) >= Number(fresh.shopRev))) fresh.shopServer = data.rows;
    let late = false;
    const goneKeys = new Set();
    const alreadyGone = i => !!(i && i.wanted && i.wanted.removed && data.rows && !data.rows[i.key] && !shopRowFromServer(data.rows, i));
    fresh.intents.forEach(i => {
      if (i && i.kind === "shop" && i.status === "conflict" && alreadyGone(i)) i.status = "saved";
    });
    snap.forEach(s => {
      const cur = fresh.intents.find(i => i.id === s.id);
      if (!cur || cur.status !== "pending") return;
      const hit = conflicts.filter(c => c && c.key === cur.key);
      if (cur.gen !== s.gen) {
        late = true;
        return;
      }
      if (hit.length && alreadyGone(cur)) {
        cur.status = "saved";
        goneKeys.add(cur.key);
      } else if (hit.length) {
        cur.status = "conflict";
        cur.server = data.rows && data.rows[cur.key] ? data.rows[cur.key] : (shopRowFromServer(data.rows, cur) || cur.before || null);
      } else if (cmShopServerAcksIntent(cur, data.rows)) {
        cmShopIntentApplyServerAck(cur, shopRowFromServer(data.rows, cur), data.shop_rev);
      }
    });
    if (late) rebaseShopIntents(fresh);
    if (data.rows) cmReconcilePendingShopWithServer(data.rows);
    const stEnd = load();
    cmPruneShopIntentStates(stEnd);
    stEnd._shopPendingTouched = true;
    save(stEnd);
    cmPaintConflicts();
    return {
      ok: true,
      applied: data.applied !== false && data.idempotent !== true,
      idempotent: !!data.idempotent,
      conflicts: conflicts.filter(c => !(c && goneKeys.has(c.key))),
      retry: false,
      shopRev: data.shop_rev,
      rows: data.rows || null,
      stale: false
    };
  }
  function cmOverlayShopRows(rows) {
    const st = load();
    const open = st.intents.filter(i => i.kind === "shop" && (i.status === "pending" || i.status === "conflict"));
    const out = (rows || []).map(r => Object.assign({}, r));
    open.forEach(i => {
      const want = i.wanted || {};
      const idx = out.findIndex(r => (i.row_id && r.id && String(r.id) === String(i.row_id)) || cmShopKey(r) === i.key);
      if (want.removed) {
        if (idx >= 0) out.splice(idx, 1);
        return;
      }
      if (idx >= 0) {
        const fields = i.fields && i.fields.length ? i.fields : ["name", "qty", "unit", "done", "aisle", "source", "have_until"];
        fields.forEach(f => {
          if (f === "name") out[idx].name = want.name;
          else if (f === "qty") out[idx].qty = want.qty;
          else if (f === "unit") out[idx].unit = want.unit;
          else if (f === "done") out[idx].done = !!want.done;
          else if (f === "aisle") out[idx].aisle = want.aisle;
          else if (f === "source" && want.source) out[idx].source = want.source;
          else if (f === "have_until") out[idx].have_until = want.have_until == null ? null : want.have_until;
        });
        if (i.row_id) out[idx].id = i.row_id;
      } else if (!cmShopTombstoned(i.key)) {
        const draft = {
          id: i.row_id || want.id || ("intent-" + i.id),
          name: want.name || "",
          qty: want.qty || "",
          unit: want.unit || "",
          done: !!want.done,
          aisle: want.aisle || "Divers",
          source: want.source || (String(i.key).startsWith("carnet:") ? i.key : "x")
        };
        if (want.have_until != null || (i.fields || []).indexOf("have_until") >= 0) draft.have_until = want.have_until == null ? null : want.have_until;
        out.push(draft);
      }
    });
    return out;
  }

  function labelOf(slot) {
    if (!slot) return "vide";
    if (slot.__removed || slot.removed) return "retiré";
    if (slot.name) return slot.name + (slot.done ? " (coché)" : "");
    return slot.label || slot.note || slot.left || slot.id || "repas";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  /* Conflits de Courses qui ne demandent aucune décision : la liste du foyer est gardée sans question.
     Restent à choisir : les gestes de la personne (coche, « J'ai déjà ») et les articles saisis à la main. */
  const SHOP_COMPUTED_FIELDS = ["name", "qty", "unit", "aisle", "source", "removed"];
  function shopConflictSettles(st, i) {
    if (!i || i.kind !== "shop" || i.status !== "conflict") return false;
    const want = i.wanted || {}, known = !!st.shopServer;
    const cur = known ? shopRowFromServer(st.shopServer, i) : null;
    if (want.removed && known && !cur) return true;
    const computed = String(i.key || "").startsWith("carnet:");
    if (cur && !want.removed) {
      const text = f => String(cur[f] == null ? "" : cur[f]) === String(want[f] == null ? "" : want[f]);
      if (["name", "qty", "unit"].every(text) && !!cur.done === !!want.done && !!cur.have_until === !!want.have_until) return true;
    }
    if (!computed) return false;
    if (known && !cur) return true;
    return (i.fields || []).every(f => SHOP_COMPUTED_FIELDS.indexOf(f) >= 0);
  }
  function cmSettleConflicts() {
    const st = load();
    const settled = st.intents.filter(i => shopConflictSettles(st, i));
    if (!settled.length) return 0;
    settled.forEach(i => { i.status = "kept-server"; st.resolved.push(i); });
    st.intents = st.intents.filter(i => settled.indexOf(i) < 0);
    if (!st.intents.some(i => i.status === "pending" || i.status === "conflict")) st.base = null;
    forgetShopPending(settled);
    save(st);
    return settled.length;
  }
  function conflictText(i) {
    if (i.kind !== "shop") {
      const where = i.kind === "field" ? i.field : (i.key || "case");
      return `Conflit sur ${where} : le foyer a « ${labelOf(i.server)} », ce téléphone voulait « ${labelOf(i.wanted)} ».`;
    }
    const line = r => !r || r.removed ? "retiré" : [r.name, r.qty, r.done ? "coché" : ""].filter(Boolean).join(" · ");
    const name = (i.wanted && i.wanted.name) || (i.server && i.server.name) || String(i.key || "").replace(/^[a-z]+:/, "").split("|")[0];
    return `Courses, « ${name} » : la liste du foyer indique « ${line(i.server)} », ce téléphone voulait « ${line(i.wanted)} ».`;
  }
  function cmPaintConflicts() {
    if (typeof document === "undefined" || !document.getElementById || !document.createElement) return;
    cmSettleConflicts();
    const app = document.getElementById("app");
    if (!app) return;
    let bar = document.getElementById("cm-conflicts");
    const items = cmOpenConflicts();
    if (!items.length) { if (bar && bar.remove) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "cm-conflicts";
      bar.setAttribute("role", "status");
      bar.style.cssText = "margin:8px 12px;padding:10px 12px;border:1px solid #c9a227;border-radius:12px;background:#fff8e6;color:#3a2c00;font:15px/1.35 sans-serif";
      if (app.prepend) app.prepend(bar); else app.insertBefore(bar, app.firstChild);
    }
    const btn = "min-height:40px;margin:0 6px 4px 0;padding:6px 14px;border-radius:20px;border:1px solid #3a2c00;font:600 14px sans-serif;";
    bar.innerHTML = items.map(i => `<p style="margin:0 0 6px;color:#3a2c00">${esc(conflictText(i))}</p>`
        + `<p style="margin:0 0 8px"><button type="button" data-cm-choice="server" data-cm-id="${i.id}" style="${btn}background:#3a2c00;color:#fff">Garder la liste du foyer</button>`
        + `<button type="button" data-cm-choice="local" data-cm-id="${i.id}" style="${btn}background:#fff;color:#3a2c00">Appliquer mon choix</button></p>`).join("");
  }
  function cmChoose(id, choice) {
    const st = load();
    const old = st.intents.find(i => i.id === Number(id) && i.status === "conflict");
    if (!old) return { ok: false };
    if (choice === "server") {
      old.status = "kept-server";
      st.resolved.push(old);
      st.intents = st.intents.filter(i => i.id !== old.id);
      if (!st.intents.some(i => i.status === "pending" || i.status === "conflict")) st.base = null;
      forgetShopPending([old]);
      save(st);
      quiet = true;
      try {
        const m = liveMenu();
        if (m && old.kind === "field") m[old.field] = clone(old.server);
        else if (m && old.kind !== "shop" && m.weeks && m.weeks[old.week]) m.weeks[old.week][old.key] = clone(old.server);
      } finally { quiet = false; }
      cmPaintConflicts();
      return { ok: true, choice: "server" };
    }
    if (choice === "local") {
      const newer = st.intents.some(i => i.status === "pending" && i.id !== old.id && i.week === old.week && i.key === old.key);
      old.status = "kept-local";
      st.resolved.push(old);
      st.intents = st.intents.filter(i => i.id !== old.id);
      if (!newer) {
        if (old.kind !== "shop") {
          if (!st.base) st.base = envelope();
          if (old.kind === "field") putField(st.base, old.field, old.server);
          else putSlot(st.base, old.week, old.key, old.server);
        }
        const nid = ++st.seq;
        const next = {
          id: nid, gen: nid, kind: old.kind || "slot", week: old.week, key: old.key, field: old.field,
          before: clone(old.server), wanted: clone(old.wanted), status: "pending", supersedes: old.id
        };
        if (old.kind === "shop") {
          next.fields = (old.fields || []).slice();
          next.client_op_id = cmNewUuid();
          next.row_id = old.row_id || null;
        }
        st.intents.push(next);
      }
      forgetShopPending([old]);
      save(st);
      cmPaintConflicts();
      return { ok: true, choice: "local", kind: old.kind || "slot" };
    }
    return { ok: false };
  }

  function armSlot(week, key, obj) {
    return new Proxy(obj, {
      set(t, prop, value) {
        if (quiet || typeof prop !== "string" || prop.startsWith("__")) { t[prop] = value; return true; }
        const before = clone(t);
        t[prop] = value;
        cmNoteSlot(week, key, before, clone(t));
        return true;
      }
    });
  }
  function armWeek(week, obj) {
    return new Proxy(obj, {
      get(t, k) {
        const v = t[k];
        if (v && typeof v === "object" && typeof k === "string" && !k.startsWith("__")) return armSlot(week, k, v);
        return v;
      },
      set(t, k, v) {
        if (typeof k === "string" && !k.startsWith("__") && !quiet) cmNoteSlot(week, k, t[k], v);
        t[k] = v;
        return true;
      },
      deleteProperty(t, k) {
        if (typeof k === "string" && !k.startsWith("__") && t[k] != null && !quiet) cmNoteSlot(week, k, t[k], { __removed: true, rmAt: Date.now() });
        delete t[k];
        return true;
      }
    });
  }
  function cmArmWeeks(m) {
    if (!m || !m.weeks || m.weeks.__cmArmed) return m;
    const raw = m.weeks;
    m.weeks = new Proxy(raw, {
      get(t, k) {
        if (k === "__cmArmed") return true;
        const v = t[k];
        if (v && typeof v === "object" && typeof k === "string") return armWeek(k, v);
        return v;
      },
      set(t, k, v) {
        if (typeof k === "string" && v && typeof v === "object" && !quiet) {
          const prev = t[k] || {};
          const keys = new Set(Object.keys(prev).concat(Object.keys(v)));
          keys.forEach(slot => {
            if (String(slot).startsWith("__")) return;
            cmNoteSlot(k, slot, prev[slot], v[slot]);
          });
        }
        t[k] = v;
        return true;
      },
      deleteProperty(t, k) { delete t[k]; return true; },
      ownKeys(t) { return Reflect.ownKeys(t); },
      getOwnPropertyDescriptor(t, k) {
        if (k === "__cmArmed") return { configurable: true, enumerable: false, value: true };
        return Reflect.getOwnPropertyDescriptor(t, k);
      }
    });
    return m;
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", function (e) {
      const b = e.target && e.target.closest && e.target.closest("[data-cm-choice]");
      if (!b) return;
      e.preventDefault();
      const choice = cmChoose(b.getAttribute("data-cm-id"), b.getAttribute("data-cm-choice"));
      if (choice && choice.choice === "local") {
        const client = (typeof cloud !== "undefined" && cloud && cloud.sb) || (typeof sb !== "undefined" ? sb : null);
        if (!client) return;
        if (choice.kind === "shop") {
          const hid = (typeof S !== "undefined" && S.hh && S.hh.id) || (typeof P !== "undefined" && P.hid) || null;
          cmCommitShop(client, hid);
        } else cmCommitMenu(client);
      }
    });
    document.addEventListener("DOMContentLoaded", cmPaintConflicts);
  }

  const api = {
    cmNoteSlot, cmNoteField, cmNoteShop, cmNoteShopDiff, cmHonorExtrasGone, cmHonorShopGone, cmShopTombstoned, cmShopNoteServerRows, cmShopDeniedRecord, cmShopDeniedClear, cmShopAllowRestore, cmShopKey, cmShopOpen, cmShopRemoved, cmRevokeShopFinishRemovals, cmHasPending, cmHasMenuPending, cmHasShopPending, cmHasShopUnsent, cmShopIntentSurvivesLocalReset, cmPendingIntents,
    cmHasOpenIntent, cmPendingFieldWanted, cmPendingFieldIntent, cmIntentOpen, cmOpenConflicts, cmNoteServer,
    cmReconcileMenu, cmAdoptRemote, cmAdoptShopRev, cmAdoptShopSnapshot, cmShopServerList, cmForgetShopLocal, cmShopTransmitReady, cmRecoverDirtyCache, cmNoteMenuDiff, cmCommitMenu, cmCommitSlot, cmCommitShop, cmReconcilePendingShopWithServer, cmOverlayShopRows,
    cmChoose, cmPaintConflicts, cmArmWeeks
  };
  Object.assign(root, api);
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
