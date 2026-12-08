/* Page d'ajout d'une recette, ouverte dans Home Assistant (en cadre) ou dans un navigateur.
   Adresse : ajouter.html?verrou=<minutes>. La session reste en mémoire : rien n'est enregistré sur l'appareil.
   N'ouvre ni Maisonnée ni le Carnet : la seule écriture est la création d'UNE ligne dans la base commune de recettes. */
(function (root) {
  "use strict";

  /* Le lecteur de texte et les listes du Carnet sont repris de ses propres fichiers : une seule règle, jamais recopiée. */
  function entre(src, debut, fin, inclure) {
    const a = src.indexOf(debut), b = src.indexOf(fin, a + 1);
    if (a < 0 || b < 0) throw new Error("repère absent : " + debut);
    return src.slice(a, inclure ? b + fin.length : b);
  }
  function lecteur(base, partage) {
    const code = [
      entre(base, "const RAYONS=", "const CATS="),
      entre(base, "const CATS=", "\n", true),
      entre(base, "const GUESS=[", "];\n", true),
      entre(partage, "/* ---------- paste a recipe", "/* ---------- week planner")
    ].join("\n");
    return new Function("window", code + "\nreturn{parseRecipeText,parseIng,RAYONS,UNITS,CATS};")({});
  }

  const lienDans = t => ((String(t || "").match(/https?:\/\/[^\s<>"'«»]+/) || [])[0] || "").replace(/[).,;]+$/, "");
  const nombre = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const ligne = i => [i.q ? String(i.q).replace(".", ",") : "", i.q && i.u && i.u !== "pièce" ? i.u : "", i.n].filter(Boolean).join(" ");
  const slug = n => (String(n).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "recette");

  /* Brouillon (venu d'un lien, d'un texte ou vide) vers les champs de l'écran. */
  function champs(r) {
    r = r || {};
    const ing = Array.isArray(r.ing) ? r.ing.filter(i => i && i.n) : [];
    return { name: String(r.name || ""), cat: String(r.cat || "Plat"), serves: nombre(r.serves) || 4, time: nombre(r.time) || 0,
      ing: ing.map(ligne).join("\n"), steps: Array.isArray(r.steps) ? r.steps.join("\n") : String(r.steps || ""),
      source: String(r.source || ""), image: /^https:\/\//.test(r.image || "") ? r.image : "", origine: ing };
  }
  /* Champs de l'écran vers la ligne envoyée : mêmes colonnes que le Carnet. Une ligne d'ingrédient non retouchée garde son détail d'origine. */
  function ligneBase(L, f, brouillon, auteur, alea, maintenant) {
    const name = String(f.name || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!name) return { erreur: "Il manque le nom de la recette." };
    const connus = new Map((brouillon.origine || []).map(i => [ligne(i), i]));
    const ing = String(f.ing || "").split("\n").map(s => s.trim()).filter(Boolean).map(s => connus.get(s) || L.parseIng(s)).filter(i => i && i.n)
      .map(i => ({ q: nombre(i.q), u: L.UNITS.includes(i.u) ? i.u : "pièce", n: String(i.n), r: L.RAYONS.includes(i.r) ? i.r : "Divers" }));
    if (!ing.length) return { erreur: "Il manque les ingrédients (un par ligne)." };
    const row = { legacy_id: slug(name) + "-" + alea, updated_at: maintenant, name, cat: L.CATS.includes(f.cat) ? f.cat : "Plat", cats: [],
      time: Math.max(0, Math.round(nombre(f.time))), serves: Math.max(1, Math.round(nombre(f.serves)) || 4), ing,
      steps: String(f.steps || "").trim(), tags: [], source: brouillon.source || "", image: brouillon.image || null, author_id: auteur };
    return { row };
  }
  /* Recette déjà présente ? Même lien : on n'enregistre pas. Même nom : il faut confirmer. */
  async function doublon(sb, row) {
    if (row.source) {
      const { data, error } = await sb.from("recipes").select("name").eq("source", row.source).limit(1);
      if (error) throw error;
      if (data && data.length) return { lien: true, name: data[0].name };
    }
    const motif = row.name.replace(/[\\%_]/g, "\\$&");
    const { data, error } = await sb.from("recipes").select("name").ilike("name", motif).limit(1);
    if (error) throw error;
    return data && data.length ? { lien: false, name: data[0].name } : null;
  }

  const outils = { lecteur, lienDans, champs, ligneBase, doublon };
  if (typeof module === "object" && module.exports) { module.exports = outils; return; }
  root.CarnetAjout = outils;

  const SB_URL = "https://cluqleqbbidozpioekog.supabase.co";
  const SB_KEY = "sb_publishable_aqFMnHwdC6XpnuR3kQJqZQ_AJfMwJyS"; // clé publique du site, la même que le Carnet
  const q = new URLSearchParams(location.search);
  const minutes = Math.min(60, Math.max(1, Math.round(Number(q.get("verrou")) || 5)));
  const framed = window.parent !== window;
  const $ = id => document.getElementById(id);
  const tell = (event, extra) => { if (framed) window.parent.postMessage(Object.assign({ type: "carnet-ajout", event }, extra || {}), "*"); };

  const memory = new Map();
  const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "ce_memoire",
    storage: { getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => { memory.set(k, v); }, removeItem: k => { memory.delete(k); } } } });

  let user = null, L = null, brouillon = champs(null), confirme = "", changed = false, timer = 0, last = 0;
  const ecran = id => ["login", "source", "fiche", "fait"].forEach(k => { $(k).hidden = k !== id; });
  const dire = (t, bien) => { $("msg").textContent = t || ""; $("msg").className = bien ? "ok" : ""; };

  async function leave(message) {
    clearInterval(timer);
    user = null;
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    memory.clear();
    $("pass").value = ""; $("saisie").value = "";
    ecran("login");
    dire(message);
  }
  for (const ev of ["pointerdown", "keydown", "input", "scroll"]) document.addEventListener(ev, () => { last = Date.now(); }, { capture: true, passive: true });
  const trop = () => user && Date.now() - last > minutes * 60000;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && trop()) leave("Verrouillé après une longue pause."); });

  function montrer(r) {
    brouillon = champs(r);
    for (const k of ["name", "cat", "serves", "time", "ing", "steps"]) $("f-" + k).value = brouillon[k];
    $("f-image").hidden = !brouillon.image;
    if (brouillon.image) $("f-image").src = brouillon.image; else $("f-image").removeAttribute("src");
    confirme = "";
    $("save").textContent = "Enregistrer la recette";
    ecran("fiche");
    window.scrollTo(0, 0);
  }

  async function lire() {
    const texte = $("saisie").value.trim();
    if (!texte) return dire("Collez un lien ou le texte de la recette.");
    const url = lienDans(texte);
    if (!url) {
      const p = L.parseRecipeText(texte);
      if (!p.ing.length) return dire("Aucun ingrédient reconnu. Collez le titre, les ingrédients et les étapes, ou écrivez à la main.");
      dire("Vérifiez, puis enregistrez.", true);
      return montrer(p);
    }
    dire("Lecture de la recette…", true);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return leave("La session est fermée : reconnectez-vous.");
    const res = await fetch(SB_URL + "/functions/v1/import-recipe", { method: "POST",
      headers: { Authorization: "Bearer " + session.access_token, apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ urls: [url] }) });
    const d = await res.json().catch(() => ({}));
    const r = d.recipes && d.recipes[0];
    if (!res.ok || !r) return dire("Ce lien n'a pas pu être lu" + (d.errors && d.errors[0] ? " : " + d.errors[0].msg : "") + ". Collez plutôt le texte de la recette.");
    dire("Vérifiez, puis enregistrez.", true);
    montrer(Object.assign({}, r, { source: r.source || url }));
  }

  async function enregistrer() {
    const f = {};
    for (const k of ["name", "cat", "serves", "time", "ing", "steps"]) f[k] = $("f-" + k).value;
    const alea = Math.random().toString(36).slice(2, 6).padEnd(4, "0");
    const { row, erreur } = ligneBase(L, f, brouillon, user.id, alea, new Date().toISOString());
    if (erreur) return dire(erreur);
    const deja = await doublon(sb, row);
    if (deja && deja.lien) return dire("Cette recette est déjà dans le carnet : « " + deja.name + " ». Rien n'a été ajouté.");
    if (deja && confirme !== row.name) {
      confirme = row.name;
      $("save").textContent = "Enregistrer quand même";
      return dire("Une recette « " + deja.name + " » existe déjà. Changez le nom, ou confirmez.");
    }
    const { error } = await sb.from("recipes").insert([row]);
    if (error) return dire("Enregistrement refusé : " + error.message);
    changed = true;
    tell("enregistre");
    $("fait-nom").textContent = row.name;
    $("saisie").value = "";
    dire("");
    ecran("fait");
  }

  const une = (id, action) => $(id).addEventListener("click", async e => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await action(); } catch (err) { dire("Impossible pour l'instant. Vérifiez la connexion."); }
    b.disabled = false;
  });

  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    const b = e.submitter || $("form").querySelector("button");
    b.disabled = true;
    dire("Connexion…", true);
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email: $("mail").value.trim(), password: $("pass").value });
      $("pass").value = "";
      if (error || !data || !data.user) dire("Adresse ou mot de passe refusé.");
      else {
        const [base, partage] = await Promise.all(["carnet-base.js", "carnet-partage.js"].map(f => fetch(f, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(f); return r.text(); })));
        L = lecteur(base, partage);
        $("f-cat").innerHTML = L.CATS.map(c => "<option>" + c + "</option>").join("");
        user = data.user;
        last = Date.now();
        clearInterval(timer);
        timer = setInterval(() => { if (trop()) leave("Verrouillé après " + minutes + " minute(s) sans activité. La recette non enregistrée est perdue."); }, 5000);
        dire("");
        ecran("source");
      }
    } catch (err) { dire("Connexion impossible. Vérifiez le réseau."); }
    b.disabled = false;
  });
  une("lire", lire);
  une("main", async () => { dire(""); montrer(null); });
  une("save", enregistrer);
  une("retour", async () => { dire(""); ecran("source"); });
  une("autre", async () => { dire(""); ecran("source"); });
  for (const b of document.querySelectorAll("[data-fermer]")) b.addEventListener("click", async () => {
    await leave(framed ? "" : "Page fermée.");
    tell("ferme", { changed });
  });
  if (!framed) for (const b of document.querySelectorAll("[data-fermer]")) b.hidden = true;
})(typeof window !== "undefined" ? window : globalThis);
