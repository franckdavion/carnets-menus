/* Origine publique du site (GitHub Pages / Vercel / local) — sans secret. */
(function (root) {
  "use strict";
  function publicSiteBasePath() {
    if (typeof location === "undefined") return "/carnets-menus";
    const path = location.pathname || "/";
    if (path === "/carnets-menus" || path.startsWith("/carnets-menus/")) return "/carnets-menus";
    const repo = (path.match(/^\/([^/]+)\//) || [])[1];
    if (location.hostname.endsWith(".github.io") && repo) return "/" + repo;
    return "";
  }
  function publicSiteOrigin() {
    if (typeof location === "undefined") return "https://franckdavion.github.io/carnets-menus";
    return location.origin + publicSiteBasePath();
  }
  function medalPublicUrl(token) {
    return publicSiteOrigin() + "/a/" + String(token || "");
  }
  function maisonPublicHome() {
    return publicSiteOrigin() + "/maison/";
  }
  function hasVercelImportApi() {
    return typeof location !== "undefined" && /\.vercel\.app$/i.test(location.hostname);
  }
  function importRecipeApiUrl() {
    if (hasVercelImportApi() && location.protocol.startsWith("http")) {
      return new URL("/api/import-recipe", location.origin).href;
    }
    return "";
  }
  root.cmPublicSite = {
    publicSiteBasePath,
    publicSiteOrigin,
    medalPublicUrl,
    maisonPublicHome,
    hasVercelImportApi,
    importRecipeApiUrl,
  };
})(typeof window !== "undefined" ? window : globalThis);