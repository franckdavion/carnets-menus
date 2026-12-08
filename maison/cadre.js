/* Maisonnée en cadre dans Home Assistant : « Ma semaine », « Ajouter à un repas » et les courses, avec les écrans et le moteur habituels.
   Actif seulement avec ?cadre=repas ; sans ce paramètre, rien ne change.
   &garder=1 : la connexion reste sur l'appareil. &garder=0 : on se déconnecte à la fermeture (et à la réouverture si besoin).
   &recette=<identifiant> : ouvre directement la fenêtre d'ajout.
   &favori=1|0 avec &recette : coche ou décoche ce favori, avec le bouton du Carnet lui-même, puis répond à Home Assistant. */
(function () {
  "use strict";
  const q = new URLSearchParams(location.search);
  if (q.get("cadre") !== "repas") return;
  const keep = q.get("garder") !== "0";
  const framed = window.parent !== window;
  const VUES = ["repas", "courses"];
  let wanted = (q.get("recette") || "").slice(0, 120);
  let fav = null; // favori demandé : { id, on }
  if (q.has("favori") && wanted) { fav = { id: wanted, on: q.get("favori") === "1" }; wanted = ""; }
  let typed = false, leaving = false, opening = false;
  const tell = (event, extra) => { if (framed) window.parent.postMessage(Object.assign({ type: "carnet-repas", event }, extra || {}), "*"); };

  document.documentElement.classList.add("mz-cadre");
  const style = document.createElement("style");
  style.textContent = `
.mz-cadre nav.pill,.mz-cadre header.top,.mz-cadre .fab,.mz-cadre .cal-create{display:none!important}
.mz-cadre main a[href^="../"],.mz-cadre .welcome [data-act="back"],.mz-cadre .welcome [data-act="auth"],.mz-cadre .welcome [data-act="demo"],.mz-cadre .welcome form + p{display:none!important}
.mz-cadre main{padding-top:8px;padding-bottom:24px}
#mzCadreBar{position:sticky;top:0;z-index:5;display:flex;gap:8px;padding:8px 12px;background:var(--bg,#F1F4F9)}
#mzCadreBar button{flex:1;min-height:44px;font:inherit;font-weight:700;border-radius:999px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;cursor:pointer}
#mzCadreBar button[aria-current="page"]{background:var(--hot,#c2542d);border-color:var(--hot,#c2542d);color:#fff}
#mzCadreBar[hidden]{display:none}`;
  document.head.appendChild(style);

  const bar = document.createElement("div");
  bar.id = "mzCadreBar";
  bar.hidden = true;
  bar.innerHTML = `<button type="button" data-cadre="repas">Ma semaine</button><button type="button" data-cadre="courses">Courses</button>`;
  document.getElementById("app").before(bar);

  function show(v) {
    view = v;
    if (screen === "app") { render(); window.scrollTo(0, 0); }
  }
  bar.addEventListener("click", e => { const b = e.target.closest("[data-cadre]"); if (b) show(b.dataset.cadre); });

  /* La fenêtre d'ajout attend que le foyer et les recettes soient là. */
  async function openWanted() {
    if (!wanted || opening || leaving || screen !== "app") return;
    opening = true;
    const id = wanted;
    try {
      await waitCloud();
      if (!Array.isArray(S.recipes) || !S.recipes.length) await loadRecipes();
      const r = (S.recipes || []).find(x => x && (x.id === id || x.legacy_id === id || "c-" + x.id === id));
      if (wanted !== id) return;
      wanted = "";
      if (!mzAddAvailable()) toast("Le Carnet n'est pas relié à ce foyer : ajout impossible ici.");
      else if (!r) toast("Cette recette n'a pas été trouvée dans votre Carnet.");
      else mzAddOpen(r.id);
    } catch (e) { console.warn("cadre", e); toast("La recette n'a pas pu être ouverte. Vérifiez le réseau."); }
    finally { opening = false; if (wanted) openWanted(); }
  }

  const pause = ms => new Promise(r => setTimeout(r, ms));
  /* L'écran s'affiche depuis la copie locale avant que la session soit relue : on attend le compte et le foyer. */
  async function waitCloud() {
    for (let i = 0; i < 60 && !(mzCloudActive() && sb && mzAddAvailable()); i++) await pause(500);
    return mzCloudActive() && !!sb && mzAddAvailable();
  }
  async function findRecipe(id) {
    if (!Array.isArray(S.recipes) || !S.recipes.length) await loadRecipes();
    return (S.recipes || []).find(x => x && (x.id === id || x.legacy_id === id || "c-" + x.id === id));
  }

  /* Le favori est enregistré par le Carnet (cmCommitFav) ; la réponse du serveur fait foi. */
  async function runFav() {
    if (!fav || opening || leaving || screen !== "app" || mode !== "cloud" && !mzAddAvailable()) return;
    opening = true;
    const job = fav;
    const done = (ok, message) => { if (fav === job) fav = null; tell("favori", { ok, on: job.on, message: message || "" }); };
    try {
      if (!(await waitCloud())) return done(false, "Maisonnée n'est pas prête. Vérifiez la connexion et réessayez.");
      if (typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier()) return done(false, "Hors ligne : favori non modifié.");
      const r = await findRecipe(job.id);
      if (!r) return done(false, "Recette introuvable dans votre Carnet.");
      const id = r.legacy_id || "c-" + r.id;
      carnetBoot();
      for (let i = 0; i < 80 && !(CK.ready && (CK.shopSynced || repasDemoMode())); i++) await pause(400);
      if (!CK.ready) return done(false, "Le Carnet n'est pas prêt. Vérifiez le réseau.");
      try { mzHydrateRecipesFromBook(); } catch (_) {}
      for (let i = 0; i < 20 && !cev(`!!recipes[${JSON.stringify(id)}]`); i++) await pause(300);
      if (!cev(`!!recipes[${JSON.stringify(id)}]`)) return done(false, "Cette recette n'est pas encore arrivée dans le Carnet.");
      const ok = await cevAsync(`cmCommitFav(${JSON.stringify(id)},${job.on})`);
      if (ok !== true) return done(false, "Favori non enregistré. Vérifiez le réseau et réessayez.");
      try { cev(`render()`); } catch (_) {}
      S.favs = null;
      done(true);
    } catch (e) { console.warn("cadre favori", e); done(false, "Favori non modifié. Réessayez."); }
    finally { opening = false; if (fav && fav !== job) runFav(); }
  }

  function logout() {
    if (typeof carnetDropFrame === "function") carnetDropFrame();
    const b = document.createElement("button");
    b.type = "button"; b.dataset.act = "logout"; b.hidden = true;
    document.body.appendChild(b); b.click(); b.remove();
  }

  const baseRender = render;
  render = function () {
    if (screen === "welcome") { screen = "auth"; authMode = "login"; }
    if (screen === "auth") { authMode = "login"; leaving = false; }
    /* Aucun compte connu sur ce cadre : l'écran « hors ligne » de Maisonnée n'a pas de sens ici, on attend la connexion. */
    if (screen === "app" && mode !== "cloud") {
      bar.hidden = true;
      document.getElementById("app").innerHTML = `<div class="welcome wrap"><p class="muted">Ouverture… Si rien ne s'affiche, vérifiez la connexion puis rechargez (↻).</p></div>`;
      return;
    }
    if (screen === "app") {
      /* connexion non gardée : une session restée là d'une fois précédente est fermée */
      if (!keep && !typed) {
        bar.hidden = true;
        if (!leaving) { leaving = true; setTimeout(logout, 0); }
        document.getElementById("app").innerHTML = `<div class="welcome wrap"><p class="muted">Fermeture de la session précédente…</p></div>`;
        return;
      }
      if (!VUES.includes(view)) view = "repas";
    }
    baseRender.apply(this, arguments);
    bar.hidden = screen !== "app";
    bar.querySelectorAll("[data-cadre]").forEach(b => { if (b.dataset.cadre === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    if (screen === "app" && wanted) openWanted();
    if (screen === "app" && fav) setTimeout(runFav, 0);
    if (screen === "auth" && fav) tell("connexion");
  };

  document.addEventListener("submit", e => { if (e.target.closest && e.target.closest('form[data-form="auth"]')) typed = true; }, true);
  /* « Recettes » quitterait Maisonnée pour le Carnet : on reste dans le cadre (les recettes sont déjà dans Home Assistant). */
  window.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest('[data-act="go"][data-v="recettes"]');
    if (b) { e.preventDefault(); e.stopPropagation(); toast("Cherchez la recette dans la page Recettes."); }
  }, true);

  async function close() {
    if (!keep && screen === "app") {
      try { await Promise.race([mzFlushSharedMenu(), new Promise(r => setTimeout(r, 8000))]); } catch (e) { console.warn("cadre", e); }
      typed = false; leaving = true; logout();
    }
    tell("ferme");
  }
  window.addEventListener("message", e => {
    if (e.source !== window.parent || !e.data || e.data.type !== "carnet-repas") return;
    if (e.data.cmd === "fermer") return void close();
    if (e.data.cmd === "favori") {
      fav = { id: String(e.data.id || "").slice(0, 120), on: e.data.on === true };
      if (screen === "app") runFav(); else if (screen === "auth") tell("connexion");
      return;
    }
    if (typeof closeSheet === "function") closeSheet();
    if (e.data.cmd === "recette") { wanted = String(e.data.id || "").slice(0, 120); if (screen === "app") { show("repas"); openWanted(); } }
    else if (e.data.cmd === "semaine") { wanted = ""; show("repas"); }
  });

  if (screen !== "loading") render();
})();
