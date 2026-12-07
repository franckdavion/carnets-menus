/* Contrat Cloud-first : le serveur est la source de vérité des données métier.
   Lecture seule hors ligne. Aucune file métier persistée. Home Assistant inchangé. */
(function (root) {
  "use strict";
  const PROTOCOL = 1;
  const MSG = "Sans connexion, les modifications ne sont pas enregistrées.";
  const STALE = "Données affichées : dernière copie connue. Modifications impossibles sans réseau.";
  let stale = false;

  function online() {
    try { return root.navigator && root.navigator.onLine !== false; } catch (e) { return true; }
  }
  function demo() {
    try { return typeof root.cmDemoRepas === "function" && root.cmDemoRepas(); } catch (e) { return false; }
  }
  function refuse(why) {
    const message = why || MSG;
    try { if (typeof root.toast === "function") root.toast(message); } catch (e) {}
    return { ok: false, blocked: true, offline: true, code: "offline", message, retry: true, conflicts: [] };
  }
  function canWriteMetier() {
    if (demo()) return true;
    if (!online()) {
      stale = true;
      return false;
    }
    return true;
  }
  function markStale(v) { stale = !!v; }
  function isStale() { return stale || !online(); }
  function banner() {
    if (demo() || !isStale()) return "";
    return '<div class="card warn" role="status">' + STALE + "</div>";
  }
  function dropMetierPending(st) {
    if (!st || !Array.isArray(st.intents)) return st;
    st.intents = st.intents.filter(i => i && i.status !== "pending" && i.status !== "conflict");
    return st;
  }
  function protocolArgs(args) {
    const o = Object.assign({}, args || {});
    o.p_protocol = PROTOCOL;
    return o;
  }
  const api = {
    PROTOCOL, MSG, STALE, online, canWriteMetier, refuse, markStale, isStale, banner, dropMetierPending, protocolArgs
  };
  root.mzCloudFirst = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
