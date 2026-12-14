/* Appui long : un seul mécanisme pour Repas, Courses et Cartes.
   - toute la largeur de l'élément compte, et le doigt peut bouger un peu (24 px) sans annuler ;
   - l'élément s'éclaire pendant l'appui ;
   - tant que le doigt qui a ouvert le menu n'est pas relevé, rien n'est ni sélectionné ni touché dans ce menu.
   mzAppuiLong({ cible(event) -> élément ou null, ouvrir(élément), annuler() facultatif }) */
(function () {
  "use strict";
  const DUREE = 480, TOLERANCE = 24, ECLAIRE = 110, APRES = 350;
  const regles = [];
  let cours = null; // appui en attente
  let garde = null; // menu ouvert par un doigt encore posé (ou tout juste relevé)
  const racine = document.documentElement;

  const champ = () => document.activeElement && document.activeElement.matches && document.activeElement.matches("input, textarea, select, [contenteditable=true]");
  function sansSelection() { if (!champ()) try { getSelection().removeAllRanges(); } catch (_) {} }
  function arreter() {
    if (!cours) return;
    clearTimeout(cours.t); clearTimeout(cours.t2);
    cours.el.classList.remove("mz-appui");
    cours = null;
  }
  function liberer() {
    if (garde) clearTimeout(garde.fin);
    garde = null;
    racine.classList.remove("mz-appui-garde");
  }
  function trouver(e) {
    for (const r of regles) { const el = r.cible(e); if (el) return { r, el }; }
    return null;
  }
  function declencher(r, el, pointer, t0) {
    arreter(); liberer();
    sansSelection();
    garde = { pointer, t0, r, fin: 0 };
    racine.classList.add("mz-appui-garde");
    try { navigator.vibrate && navigator.vibrate(12); } catch (_) {}
    r.ouvrir(el);
  }
  function relever(e) {
    if (cours && cours.pointer === e.pointerId) arreter();
    if (!garde || garde.pointer !== e.pointerId || garde.fin) return;
    /* Téléphone occupé : le doigt était déjà relevé, c'était un simple toucher. */
    if (e.type === "pointerup" && garde.t0 && e.timeStamp - garde.t0 < DUREE * .8 && garde.r.annuler) {
      const r = garde.r; liberer(); r.annuler(); return;
    }
    sansSelection();
    garde.fin = setTimeout(liberer, APRES);
  }

  window.mzAppuiLong = r => { regles.push(r); };
  /* La page ne se redessine pas sous un doigt qui appuie. */
  window.mzAppuiEnCours = () => !!cours;

  window.addEventListener("pointerdown", e => {
    if (e.isPrimary === false) { arreter(); return; }
    liberer(); arreter();
    if (e.button !== 0) return;
    const x = trouver(e);
    if (!x) return;
    cours = { r: x.r, el: x.el, pointer: e.pointerId, x: e.clientX, y: e.clientY, t0: e.timeStamp };
    cours.t2 = setTimeout(() => { if (cours) cours.el.classList.add("mz-appui"); }, ECLAIRE);
    cours.t = setTimeout(() => {
      const c = cours;
      if (c && c.el.isConnected) declencher(c.r, c.el, c.pointer, c.t0); else arreter();
    }, DUREE);
  }, { capture: true, passive: true });
  window.addEventListener("pointermove", e => {
    if (cours && cours.pointer === e.pointerId && Math.hypot(e.clientX - cours.x, e.clientY - cours.y) > TOLERANCE) arreter();
  }, { capture: true, passive: true });
  window.addEventListener("pointerup", relever, { capture: true, passive: true });
  window.addEventListener("pointercancel", relever, { capture: true, passive: true });
  window.addEventListener("blur", arreter);
  let hautPage = 0;
  window.addEventListener("pointerdown", () => { hautPage = window.scrollY; }, { capture: true, passive: true });
  window.addEventListener("scroll", () => { if (cours && Math.abs(window.scrollY - hautPage) > 6) arreter(); }, { passive: true });

  window.addEventListener("contextmenu", e => {
    if (garde) { e.preventDefault(); return; }
    const x = trouver(e);
    if (!x) return;
    e.preventDefault();
    const c = cours;
    declencher(x.r, x.el, c ? c.pointer : -1, 0);
    if (!c) garde.fin = setTimeout(liberer, APRES);
  }, true);
  window.addEventListener("selectstart", e => {
    if ((cours || garde) && !(e.target && e.target.closest && e.target.closest("input, textarea"))) e.preventDefault();
  }, true);
  window.addEventListener("click", e => {
    if (!garde || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
})();
