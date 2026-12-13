"use strict";
/* Maisonnée : le nouvel agenda (V2) prend la place de l'ancien écran Agenda.
   L'ancien reste disponible : bouton « Ancien agenda » dans la V2, et « Nouvel agenda » dans l'ancien.
   Le choix est mémorisé sur chaque appareil (mz_agenda_v2). */
(function () {
  const KEY = "mz_agenda_v2";
  const on = () => LS.get(KEY, true) !== false;
  let frame = null;
  const build = () => (window.MZ_BUILD || "0");

  const css = document.createElement("style");
  css.textContent = `
    #mzV2Frame{position:fixed;left:0;right:0;bottom:0;width:100%;border:0;background:var(--bg,#0b0f17);z-index:20;display:none}
    body.mz-v2-agenda .cal-create{display:none!important}
    body.mz-v2-agenda main.wrap{padding:0;max-width:none;min-height:0}
    .mz-v2-switch{display:block;margin:14px auto 4px;text-align:center}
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
    const show = view === "agenda" && on();
    document.body.classList.toggle("mz-v2-agenda", show);
    if (show && !frame) {
      frame = document.createElement("iframe");
      frame.id = "mzV2Frame";
      frame.title = "Agenda";
      frame.setAttribute("allow", "clipboard-write");
      frame.src = "essai/agenda-v2/shell.html?embed=1&b=" + encodeURIComponent(build());
      document.body.appendChild(frame);
    }
    if (frame) { frame.style.display = show ? "block" : "none"; if (show) place(); }
  }
  window.addEventListener("resize", place);

  let installed = false;
  function install() {
    if (installed) return;
    installed = true;
    const originalAgenda = VIEWS.agenda;
    VIEWS.agenda = function () {
      if (on()) return '<div style="min-height:60vh"></div>';
      return originalAgenda.apply(this, arguments) +
        '<button type="button" class="linkbtn mz-v2-switch" data-mz-v2="on">Essayer le nouvel agenda</button>';
    };
    const prevAfter = afterRender;
    afterRender = function () { prevAfter.apply(this, arguments); sync(); };
    if (view === "agenda") render();
  }
  // modules.js installe sa recherche d'agenda après le chargement : on se place après elle.
  if (document.readyState === "complete") setTimeout(install, 0);
  else window.addEventListener("load", () => setTimeout(install, 0));

  document.addEventListener("click", function (e) {
    const b = e.target.closest("[data-mz-v2]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    LS.set(KEY, b.dataset.mzV2 === "on");
    render();
  }, true);

  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || e.data.mzV2 === undefined) return;
    if (e.data.mzV2 === "legacy") { LS.set(KEY, false); render(); }
  });
})();
