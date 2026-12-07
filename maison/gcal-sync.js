/* Contrôleur de récupération Google Agenda : une requête en vol, toasts dédupliqués, timeout. */
(function (root) {
  const TOAST_COOLDOWN = 10 * 60e3;
  const FETCH_TIMEOUT = 14000;

  function createGcalController(opts) {
    opts = opts || {};
    const cooldown = opts.toastCooldown != null ? opts.toastCooldown : TOAST_COOLDOWN;
    let inflight = null;
    let toastAt = 0;
    let toastMsg = "";
    let sideOnce = false;
    let lastOk = 0;

    function shouldToast(msg, now) {
      now = now != null ? now : Date.now();
      if (!msg) return false;
      if (toastMsg === msg && now - toastAt < cooldown) return false;
      return true;
    }
    function recordToast(msg, now) {
      toastMsg = msg;
      toastAt = now != null ? now : Date.now();
    }
    function noteSuccess(now) {
      lastOk = now != null ? now : Date.now();
      toastMsg = "";
      toastAt = 0;
    }
    function joinFetch(run) {
      if (inflight) return inflight;
      inflight = Promise.resolve().then(run).finally(function () { inflight = null; });
      return inflight;
    }
    function markSide() {
      if (sideOnce) return false;
      sideOnce = true;
      return true;
    }
    function failMessage(err) {
      const m = err && err.message ? String(err.message) : "";
      if (m === "expired" || m === "google wait") return "";
      if (m === "google timeout" || m === "google network") return "Google Agenda ne répond pas pour l'instant.";
      if (m === "google 429" || m === "google 403") return "Google Agenda ne répond pas pour l'instant.";
      if (/^google \d+/.test(m)) return "Google Agenda ne répond pas pour l'instant.";
      return "Google Agenda ne répond pas pour l'instant.";
    }
    return {
      cooldown, shouldToast, recordToast, noteSuccess, joinFetch, markSide, failMessage,
      get inflight() { return inflight; },
      get lastOk() { return lastOk; },
      get lastToast() { return toastMsg; }
    };
  }

  root.cmCreateGcalController = createGcalController;
  root.CM_GCAL_TOAST_COOLDOWN = TOAST_COOLDOWN;
  root.CM_GCAL_FETCH_TIMEOUT = FETCH_TIMEOUT;
})(typeof window !== "undefined" ? window : globalThis);
