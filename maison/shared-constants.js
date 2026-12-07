"use strict";
window.MAISON_PUBLIC_HOME = (window.cmPublicSite && window.cmPublicSite.maisonPublicHome())
  || (typeof location !== "undefined" ? new URL("maison/", location.href).href : "https://franckdavion.github.io/carnets-menus/maison/");
/* Constantes partagées Maisonnée / pont Carnet : une seule liste de rayons magasin. */
window.MAISON_SHOP_AISLES = Object.freeze([
  "Fruits & légumes",
  "Boulangerie",
  "Boucherie & poisson",
  "Crémerie",
  "Épicerie",
  "Surgelés",
  "Boissons",
  "Hygiène & maison",
  "Divers"
]);
