/* Charte d’usage Maisonnée (règles produit, pas un thème graphique).
   Une action = un bouton principal. Succès → fermer la confirmation.
   Échec → expliquer et garder la saisie. Pas de double envoi. */
(function (root) {
  "use strict";
  const locks = Object.create(null);
  function acquire(key) {
    const k = String(key || "default");
    if (locks[k]) return false;
    locks[k] = 1;
    return true;
  }
  function release(key) { delete locks[String(key || "default")]; }
  function busy(key) { return !!locks[String(key || "default")]; }
  function setGroupBusy(rootEl, on) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    rootEl.querySelectorAll("button, [data-act]").forEach(function (b) {
      if (on) {
        if (b.dataset.mzPrevDis == null) b.dataset.mzPrevDis = b.disabled ? "1" : "0";
        b.disabled = true;
        b.setAttribute("aria-busy", "true");
      } else {
        b.disabled = b.dataset.mzPrevDis === "1";
        delete b.dataset.mzPrevDis;
        b.removeAttribute("aria-busy");
      }
    });
  }
  function guardForm(form) {
    if (!form) return false;
    if (form.dataset.mzBusy === "1") return false;
    form.dataset.mzBusy = "1";
    const btn = form.querySelector("[type=submit]");
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
    return true;
  }
  function unguardForm(form) {
    if (!form || !form.isConnected) return;
    form.dataset.mzBusy = "";
    const btn = form.querySelector("[type=submit]");
    if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute("aria-busy"); }
  }
  const api = { acquire, release, busy, setGroupBusy, guardForm, unguardForm };
  root.mzUx = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
