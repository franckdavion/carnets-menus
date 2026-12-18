"use strict";
/* Modules retirés de l’UI (données Supabase inchangées). */
window.MZ_MODULES_OFF = Object.freeze(["messages"]);
window.mzModuleEnabled = k => !window.MZ_MODULES_OFF.includes(k);
/* Dreame : désactivé (économie Edge + cron). Remettre à true pour réactiver l’aspirateur dans Domotique. */
window.MAISON_DREAME_ENABLED = false;
window.maisonDreameEnabled = () => window.MAISON_DREAME_ENABLED === true;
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
