/* Empreinte d'exécution (aucune donnée personnelle). Lecture seule ; affichage opt-in ?cm_diag=1. */
(function () {
  "use strict";
  function vTag(part) {
    try {
      const matches = [...document.scripts].filter(s => s.src && s.src.indexOf(part) >= 0);
      const el = matches.length ? matches[matches.length - 1] : null;
      if (!el || !el.src) return "";
      const u = new URL(el.src, location.href);
      return u.searchParams.get("v") || u.pathname.split("/").pop() || "";
    } catch (_) {
      return "";
    }
  }
  function swPath() {
    try {
      const c = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!c || !c.scriptURL) return "";
      return String(c.scriptURL).replace(location.origin, "");
    } catch (_) {
      return "";
    }
  }
  function execLine() {
  const parts = [];
    parts.push("build " + (window.MZ_BUILD || "?"));
    const rv = vTag("repas.js");
    const cv = vTag("courses.js");
    parts.push("repas " + rv + (typeof window.mzAwaitCarnetShopCloud === "function" ? "+run" : "+miss"));
    parts.push("courses " + cv + (typeof window.cxTodoCount === "function" ? "+run" : "+miss"));
    parts.push("app " + vTag("app.js") + (typeof window.loadCloud === "function" ? "+run" : "+miss"));
    parts.push("sw " + (swPath() || "—"));
    return parts.join(" · ");
  }
  window.CM_EXEC_FP = {
    maisonBuild: String(window.MZ_BUILD || ""),
    repasV: vTag("repas.js"),
    coursesV: vTag("courses.js"),
    appV: vTag("app.js"),
    repasExec: typeof window.mzAwaitCarnetShopCloud === "function",
    coursesExec: typeof window.cxTodoCount === "function",
    appExec: typeof window.loadCloud === "function",
    sw: swPath()
  };
  window.cmExecFingerprintHtml = function () {
    return '<p class="muted small" style="margin:12px 0 0;font-size:11px" role="status">' + execLine() + "</p>";
  };
  window.cmExecFingerprintText = function () {
    return execLine();
  };
  function paintDiagFooter() {
    try {
      if (!new URLSearchParams(location.search).get("cm_diag")) return;
      if (document.getElementById("cm-exec-diag-foot")) return;
      const el = document.createElement("p");
      el.id = "cm-exec-diag-foot";
      el.setAttribute("role", "status");
      el.className = "muted small";
      el.style.cssText = "position:fixed;left:0;right:0;bottom:0;margin:0;padding:10px 12px calc(10px + env(safe-area-inset-bottom));font-size:11px;line-height:1.35;z-index:9990;background:rgba(241,244,249,.96);border-top:1px solid rgba(0,0,0,.08);pointer-events:none";
      el.textContent = execLine();
      (document.body || document.documentElement).appendChild(el);
    } catch (_) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintDiagFooter);
  else paintDiagFooter();
})();