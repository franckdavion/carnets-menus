/* Petits outils partagés du Carnet.
   Ils étaient définis dans carnet-github.js, supprimé le 28 novembre 2026 alors que le code de synchro (carnet-cloud.js,
   carnet-base.js, carnet-courses.js…) les utilise toujours : sans eux, la synchro vers le cloud échouait avec
   « J is not defined » et affichait « Synchro en attente (réseau ?) ». */
const J=x=>JSON.stringify(x);
// Ancienne synchro GitHub : abandonnée. Ces valeurs neutres évitent toute erreur dans le code qui y fait encore référence.
const siteRepo=()=>"";
let syncBusy=false;
