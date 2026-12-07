/* Page de correction ouverte dans Home Assistant (en cadre) ou dans un navigateur.
   Adresse : corriger.html?recette=<identifiant>&verrou=<minutes>. La session reste en mémoire : rien n'est enregistré sur l'appareil. */
(function () {
  "use strict";
  const SB_URL = "https://cluqleqbbidozpioekog.supabase.co";
  const SB_KEY = "sb_publishable_aqFMnHwdC6XpnuR3kQJqZQ_AJfMwJyS"; // clé publique du site, la même que le Carnet
  const q = new URLSearchParams(location.search);
  const key = (q.get("recette") || "").slice(0, 120);
  const minutes = Math.min(60, Math.max(1, Math.round(Number(q.get("verrou")) || 5)));
  const framed = window.parent !== window;
  const $ = id => document.getElementById(id);
  const tell = (event, extra) => { if (framed) window.parent.postMessage(Object.assign({ type: "carnet-editeur", event }, extra || {}), "*"); };

  const memory = new Map();
  const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "ce_memoire",
    storage: { getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => { memory.set(k, v); }, removeItem: k => { memory.delete(k); } } } });

  let editor = null, timer = 0, last = 0, changed = false;

  async function leave(message) {
    clearInterval(timer);
    if (editor) { editor.root.remove(); editor = null; }
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    memory.clear();
    $("pass").value = "";
    $("login").hidden = false;
    $("msg").textContent = message || "";
  }
  function watch() {
    last = Date.now();
    clearInterval(timer);
    timer = setInterval(() => { if (Date.now() - last > minutes * 60000) leave("Verrouillé après " + minutes + " minute(s) sans activité. Les changements non enregistrés sont perdus."); }, 5000);
  }
  for (const ev of ["pointerdown", "keydown", "input", "scroll"]) document.addEventListener(ev, () => { if (editor) last = Date.now(); }, { capture: true, passive: true });
  /* Une tablette en veille arrête les minuteurs : on vérifie au réveil. */
  document.addEventListener("visibilitychange", () => { if (editor && document.visibilityState === "visible" && Date.now() - last > minutes * 60000) leave("Verrouillé après une longue pause."); });

  async function start(user) {
    let catalog = { recipes: {} };
    try { const x = await fetch("etapes-detaillees.json", { cache: "no-cache" }); if (!x.ok) throw 0; catalog = await x.json(); }
    catch (e) { return leave("La recette n'a pas pu être chargée. Vérifiez la connexion."); }
    $("login").hidden = true;
    watch();
    editor = await CarnetEditeur.open({ sb, userId: user.id, key, catalog, client: "ha",
      onLock: () => leave("Verrouillé."),
      onSaved: () => { changed = true; tell("enregistre"); },
      onClose: async () => { editor = null; await leave(framed ? "" : "Éditeur fermé."); tell("ferme", { changed }); } });
  }

  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    const b = e.submitter || $("form").querySelector("button");
    b.disabled = true;
    $("msg").textContent = "Connexion…";
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email: $("mail").value.trim(), password: $("pass").value });
      $("pass").value = "";
      if (error || !data || !data.user) $("msg").textContent = "Adresse ou mot de passe refusé.";
      else { $("msg").textContent = ""; await start(data.user); }
    } catch (err) { $("msg").textContent = "Connexion impossible. Vérifiez le réseau."; }
    b.disabled = false;
  });
  $("quit").addEventListener("click", async () => { await leave(""); tell("ferme", { changed }); });
  if (!framed) $("quit").hidden = true;
  if (!key) { $("form").hidden = true; $("msg").textContent = "Aucune recette demandée."; }
})();
