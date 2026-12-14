"use strict";
/* Maisonnée : l'écran Agenda est la page `agenda/` (dans un cadre). Il n'y a plus d'ancien agenda.
   Le cadre est créé une seule fois puis seulement montré/caché, pour garder l'état (vue, date…). */
(function () {
  let frame = null, shown = false;
  /* L'agenda utilise la connexion de Maisonnée (un seul client) : deux connexions séparées se coupaient l'une l'autre
     et l'agenda redemandait le mot de passe. */
  window.mzAgendaSession = async () => { const session = await mzReadSession(3); return { sb, session }; };
  const build = () => (window.MZ_BUILD || "0");

  const css = document.createElement("style");
  css.textContent = `
    #mzV2Frame{position:fixed;left:0;right:0;bottom:0;width:100%;border:0;background:var(--bg,#0b0f17);z-index:20;display:none}
    body.mz-v2-agenda .cal-create{display:none!important}
    body.mz-v2-agenda main.wrap{padding:0;max-width:none;min-height:0}
  `;
  document.head.appendChild(css);

  function place() {
    if (!frame) return;
    const h = document.querySelector("header.top");
    const t = h ? Math.round(h.getBoundingClientRect().bottom) : 0;
    frame.style.top = t + "px";
    frame.style.height = "calc(100dvh - " + t + "px)";
  }
  function sync() {
    const show = view === "agenda";
    document.body.classList.toggle("mz-v2-agenda", show);
    if (show && !frame) {
      frame = document.createElement("iframe");
      frame.id = "mzV2Frame";
      frame.title = "Agenda";
      frame.setAttribute("allow", "clipboard-write");
      frame.src = "agenda/?embed=1&b=" + encodeURIComponent(build());
      document.body.appendChild(frame);
    }
    if (frame) { frame.style.display = show ? "block" : "none"; if (show) { place(); if (!shown) try { frame.contentWindow.mzAgendaReprendre?.(); } catch (_) {} } }
    shown = show;
  }
  window.addEventListener("resize", place);

  let installed = false;
  function install() {
    if (installed) return;
    installed = true;
    VIEWS.agenda = function () { return '<div style="min-height:60vh"></div>'; };
    const prevAfter = afterRender;
    afterRender = function () { prevAfter.apply(this, arguments); sync(); };
    if (view === "agenda") render();
  }
  // modules.js installe son ancienne recherche d'agenda après le chargement : on se place après elle.
  if (document.readyState === "complete") setTimeout(install, 0);
  else window.addEventListener("load", () => setTimeout(install, 0));
})();
