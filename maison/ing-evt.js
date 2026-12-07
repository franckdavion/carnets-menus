(function () {
  const ACTOR_KEY = "cm_ing_actor_id";

  function cmNewUuidFallback() {
    if (typeof cmNewUuid === "function") return cmNewUuid();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function getActorId() {
    try {
      let id = localStorage.getItem(ACTOR_KEY);
      if (!id) {
        id = cmNewUuidFallback();
        localStorage.setItem(ACTOR_KEY, id);
      }
      return id;
    } catch (_) {
      return "local";
    }
  }

  function isObj(x) {
    return !!(x && typeof x === "object");
  }

  function legacyFromNoIng(noIng, k) {
    if (!Array.isArray(noIng) || !noIng.includes(k)) return null;
    return { st: "ex", c: 0, a: "legacy" };
  }

  /** Compare (c, a) lexicographically — higher wins. */
  function cmpLex(a, b) {
    if (!a) return b ? -1 : 0;
    if (!b) return 1;
    const ca = Number(a.c) || 0;
    const cb = Number(b.c) || 0;
    if (ca !== cb) return ca > cb ? 1 : -1;
    const aa = String(a.a || "");
    const ab = String(b.a || "");
    if (aa === ab) return 0;
    return aa > ab ? 1 : -1;
  }

  function unionIngKeys(local, remote) {
    const s = new Set();
    if (isObj(local && local.ingEvt)) Object.keys(local.ingEvt).forEach(k => s.add(k));
    if (isObj(remote && remote.ingEvt)) Object.keys(remote.ingEvt).forEach(k => s.add(k));
    if (Array.isArray(local && local.noIng)) local.noIng.forEach(k => s.add(k));
    if (Array.isArray(remote && remote.noIng)) remote.noIng.forEach(k => s.add(k));
    return s;
  }

  function winnerForKey(local, remote, k) {
    const candidates = [];
    const lev = isObj(local.ingEvt) ? local.ingEvt[k] : null;
    const rev = isObj(remote.ingEvt) ? remote.ingEvt[k] : null;
    if (lev) candidates.push(lev);
    if (rev) candidates.push(rev);
    if (!lev) {
      const leg = legacyFromNoIng(local.noIng, k);
      if (leg) candidates.push(leg);
    }
    if (!rev) {
      const leg = legacyFromNoIng(remote.noIng, k);
      if (leg) candidates.push(leg);
    }
    let win = null;
    for (const c of candidates) {
      if (!c || (c.st !== "ex" && c.st !== "in")) continue;
      if (!win || cmpLex(c, win) > 0) win = c;
    }
    return win;
  }

  function deriveNoIng(ingEvt) {
    if (!isObj(ingEvt)) return [];
    return Object.keys(ingEvt)
      .filter(k => ingEvt[k] && ingEvt[k].st === "ex")
      .sort();
  }

  function mergeIng(local, remote) {
    local = local || {};
    remote = remote || {};
    const keys = unionIngKeys(local, remote);
    const ingEvt = {};
    let maxC = 0;
    keys.forEach(k => {
      const w = winnerForKey(local, remote, k);
      if (!w) return;
      ingEvt[k] = { st: w.st, c: Number(w.c) || 0, a: String(w.a || "") };
      maxC = Math.max(maxC, Number(w.c) || 0);
    });
    const ingClk = Math.max(Number(local.ingClk) || 0, Number(remote.ingClk) || 0, maxC);
    const noIng = deriveNoIng(ingEvt);
    return { ingEvt, ingClk, noIng };
  }

  function applyMergeToSlot(keep, local, remote) {
    const m = mergeIng(local, remote);
    if (Object.keys(m.ingEvt).length) keep.ingEvt = m.ingEvt;
    else delete keep.ingEvt;
    if (m.ingClk > 0) keep.ingClk = m.ingClk;
    else delete keep.ingClk;
    if (m.noIng.length) keep.noIng = m.noIng;
    else delete keep.noIng;
  }

  function ensureIngEvt(slot) {
    if (!isObj(slot.ingEvt)) slot.ingEvt = {};
  }

  function importLegacyNoIng(slot) {
    if (!slot || !Array.isArray(slot.noIng) || !slot.noIng.length) return;
    ensureIngEvt(slot);
    slot.noIng.forEach(k => {
      if (!slot.ingEvt[k]) slot.ingEvt[k] = { st: "ex", c: 0, a: "legacy" };
    });
  }

  function isExcluded(slot, ingKey) {
    if (!slot || !ingKey) return false;
    if (isObj(slot.ingEvt) && slot.ingEvt[ingKey]) return slot.ingEvt[ingKey].st === "ex";
    return Array.isArray(slot.noIng) && slot.noIng.includes(ingKey);
  }

  function bumpIngClk(slot, remoteClkSeen) {
    const r = Number(remoteClkSeen) || 0;
    const cur = Number(slot.ingClk) || 0;
    slot.ingClk = Math.max(cur, r) + 1;
    return slot.ingClk;
  }

  function toggleSlot(slot, ingKey, remoteClkSeen) {
    if (!slot || !ingKey) return;
    importLegacyNoIng(slot);
    ensureIngEvt(slot);
    const st = isExcluded(slot, ingKey) ? "in" : "ex";
    const c = bumpIngClk(slot, remoteClkSeen);
    slot.ingEvt[ingKey] = { st, c, a: getActorId() };
    const noIng = deriveNoIng(slot.ingEvt);
    if (noIng.length) slot.noIng = noIng;
    else delete slot.noIng;
    slot.edAt = Date.now();
  }

  window.MzIngEvt = {
    getActorId,
    cmpLex,
    legacyFromNoIng,
    winnerForKey,
    deriveNoIng,
    mergeIng,
    applyMergeToSlot,
    isExcluded,
    toggleSlot,
    bumpIngClk,
    importLegacyNoIng
  };
})();