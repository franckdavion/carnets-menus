/* Éditeur des corrections de recettes du foyer : le MÊME pour le Carnet, Maisonnée et Home Assistant (page corriger.html).
   Il ne modifie jamais la recette d'origine et n'en crée jamais : il enregistre seulement une correction (correction_save).
   Seules les parties réellement différentes de l'original sont enregistrées ; les autres continuent de le suivre.
   Besoin de la page : CarnetCorrections, CarnetEtapes. Rien n'est possible hors connexion. */
(function (root) {
  "use strict";

  const RAYONS = ["Fruits & légumes", "Boulangerie", "Boucherie & poisson", "Crémerie", "Épicerie", "Surgelés", "Boissons", "Hygiène & maison", "Divers"];
  const UNITS = ["g", "kg", "ml", "cl", "l", "pièce", "c. à s.", "c. à c.", "pincée", "tranche", "boîte", "sachet", "botte"];
  const MODES = { airfryer: "Air fryer", autocuiseur: "Autocuiseur", four: "Four", poele: "Poêle", cocotte: "Cocotte", cocottefour: "Cocotte au four", casserole: "Casserole", marmite: "Marmite", wok: "Wok", vapeur: "Vapeur", bainmarie: "Bain-marie", micro: "Micro-ondes", froid: "Sans cuisson" };
  const FRY_URL = "https://cluqleqbbidozpioekog.supabase.co/storage/v1/object/public/friteuse/variantes.json";

  const esc = s => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s || "").trim().toLowerCase();
  const plain = s => norm(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe");
  const lines = s => (Array.isArray(s) ? s : String(s || "").split("\n")).map(x => String(x).trim()).filter(Boolean);
  /* Même règle que toBase de carnet-calc.js (vérifié par les tests) : la clé de courses d'un ingrédient est « nom|unité de base ». */
  const baseUnit = u => (u === "kg" ? "g" : u === "cl" || u === "l" ? "ml" : u || "");
  const shopKey = i => norm(i.n) + "|" + baseUnit(i.u);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function qty(v) {
    const t = String(v === null || v === undefined ? "" : v).trim().replace(",", ".");
    if (!t) return 0;
    const f = t.match(/^(\d+)\s*\/\s*(\d+)$/);
    const n = f ? Number(f[1]) / Number(f[2]) : Number(t);
    return Number.isFinite(n) ? n : NaN;
  }
  const int = v => { const n = Number(String(v === null || v === undefined ? "" : v).trim()); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };

  const ingRow = i => ({ q: Number(i.q) || 0, u: String(i.u || "").trim(), n: String(i.n || "").trim(), r: RAYONS.includes(i.r) ? i.r : "Divers", from: i.from || null });
  const ingCmp = l => l.filter(i => i.n).map(i => [i.q, i.u, i.n, i.r]);
  function modeRow(k, m) {
    const o = { label: String((m && m.label) || MODES[k] || k), time: int(m && m.time), prep: String((m && m.prep) || "").trim(), steps: lines(m && m.steps), batch: !!(m && m.batch) };
    if (int(m && m.temp)) o.temp = int(m.temp);
    if (int(m && m.min)) o.min = int(m.min);
    return o;
  }

  /** La recette telle qu'elle se présente, avec (corr) ou sans (original) la correction. */
  function view(catalog, row, key, ownModes, content) {
    const E = root.CarnetEtapes;
    const base = Object.assign({}, row, ownModes ? { modes: ownModes } : {});
    const r = content ? root.CarnetCorrections.apply(base, { content, rev: 1 }) : base;
    const d = E.detailOf(catalog, r, key);
    const modes = {};
    for (const [k, m] of Object.entries((d && d.modes) || {})) modes[k] = modeRow(k, m);
    return {
      ing: (r.ing || []).map(i => ingRow(content && Array.isArray(content.ingredients) ? i : Object.assign({}, i, { from: shopKey(i) }))),
      steps: lines(r.steps),
      detail: d && ((content && Array.isArray(content.steps_detail)) || hasDetail(catalog, row, key)) ? lines(d.steps) : [],
      prep: String((d && d.prep) || "").trim(),
      time: int(r.time),
      serves: int(r.serves) || 4,
      modes
    };
  }
  /* detailOf invente une « version détaillée » à partir des étapes courtes quand il n'y a qu'une variante : ce n'en est pas une. */
  function hasDetail(catalog, row, key) { return !!root.CarnetEtapes.detailOf(catalog, Object.assign({}, row, { modes: undefined, corr: undefined }), key); }

  /** Document à enregistrer : seulement ce qui diffère de l'original. */
  function buildContent(orig, draft) {
    const c = { v: 1 };
    if (!same(ingCmp(draft.ing), ingCmp(orig.ing))) c.ingredients = draft.ing.filter(i => i.n).map(i => {
      const o = { q: i.q, u: i.u, n: i.n, r: i.r };
      if (i.from) o.from = i.from;
      return o;
    });
    const st = lines(draft.steps), det = lines(draft.detail), prep = String(draft.prep || "").trim();
    if (!same(st, orig.steps)) c.steps_short = st;
    if (!same(det, orig.detail)) c.steps_detail = det;
    if (prep !== orig.prep) c.prep = prep;
    if (draft.time !== orig.time) c.time = draft.time;
    if (draft.serves !== orig.serves) c.serves = draft.serves;
    const modes = {};
    for (const [k, m] of Object.entries(draft.modes)) {
      if (m.hidden) { if (orig.modes[k]) modes[k] = { hidden: true }; continue; }
      const now = modeRow(k, m), was = orig.modes[k];
      if (!was || !same(now, was)) {
        const o = { label: now.label, time: now.time, prep: now.prep, steps: now.steps, batch: now.batch };
        if (now.temp) o.temp = now.temp;
        if (now.min) o.min = now.min;
        modes[k] = o;
      }
    }
    if (Object.keys(modes).length) c.modes = modes;
    return c;
  }

  /** Ce qui empêcherait l'enregistrement, en clair ; "" si tout va bien. */
  function problem(c, orig) {
    if (c.ingredients) {
      if (!c.ingredients.length) return "Il faut au moins un ingrédient.";
      if (c.ingredients.length > 60) return "60 ingrédients au maximum.";
      for (const i of c.ingredients) {
        if (!Number.isFinite(i.q) || i.q < 0 || i.q > 100000) return "Quantité non comprise pour « " + i.n + " ».";
        if (i.n.length > 120) return "Nom d'ingrédient trop long.";
        if (i.u.length > 30) return "Unité trop longue pour « " + i.n + " ».";
      }
    }
    if (c.steps_short && !c.steps_short.length) return "Les étapes courtes ne peuvent pas être toutes supprimées.";
    if (c.steps_detail && !c.steps_detail.length) return "Les étapes détaillées ne peuvent pas être toutes supprimées. Pour revenir à l'original, utilisez l'onglet Historique.";
    if (c.time !== undefined && (c.time < 0 || c.time > 2880)) return "Temps : 2880 minutes au maximum.";
    if (c.serves !== undefined && (c.serves < 1 || c.serves > 100)) return "Personnes : entre 1 et 100.";
    for (const [k, m] of Object.entries(c.modes || {})) {
      if (m.hidden) continue;
      if (!m.steps.length) return "La cuisson « " + m.label + " » doit avoir au moins une étape.";
      if (m.temp && (m.temp < 40 || m.temp > 300)) return "Température de « " + m.label + " » : entre 40 et 300 °C.";
      if (m.min && m.min > 720) return "Durée de « " + m.label + " » : 720 minutes au maximum.";
    }
    return "";
  }

  /** Textes qui citent encore un ingrédient retiré ou renommé : signalés, jamais réécrits. */
  function citations(orig, draft) {
    const now = new Set(draft.ing.map(i => plain(i.n)));
    const gone = orig.ing.map(i => i.n).filter(n => n && !now.has(plain(n)));
    const texts = [].concat(lines(draft.steps), lines(draft.detail), lines(draft.prep));
    return gone.filter(n => {
      const w = plain(n).split(/[ ,(]/)[0].replace(/s$/, "");
      if (draft.ing.some(i => plain(i.n).includes(w))) return false; // le mot désigne encore un ingrédient (« carottes » → « carottes nouvelles »)
      return w.length > 3 && texts.some(t => plain(t).includes(w));
    });
  }

  const SECTION = { ingredients: "Ingrédients", steps_short: "Étapes courtes", steps_detail: "Étapes détaillées", prep: "Préparation", time: "Temps", serves: "Personnes", modes: "Cuissons" };
  const summary = content => Object.keys(content || {}).filter(k => k !== "v").map(k => SECTION[k] || k).join(", ") || "Retour à l'original";

  const CSS = `
  dialog.ce{position:fixed;inset:0;width:100%;height:100%;height:100dvh;max-width:100%;max-height:100%;margin:0;border:0;padding:0;background:var(--ce-bg);color:var(--ce-ink);display:flex;overflow:hidden;transform:none;flex-direction:column;font:16px/1.4 system-ui,-apple-system,sans-serif;
      --ce-bg:#f4f6f1;--ce-card:#fff;--ce-ink:#1d2620;--ce-mut:#5f6b62;--ce-line:#d6ddd3;--ce-acc:#3d6b4a;--ce-warn:#fff3d6;--ce-bad:#a33b2a}
  @media (prefers-color-scheme:dark){.ce{--ce-bg:#111814;--ce-card:#1a231d;--ce-ink:#eaf0ea;--ce-mut:#9aa89d;--ce-line:#2e3a31;--ce-acc:#7fb58d;--ce-warn:#3a2f12;--ce-bad:#ff9e8c}}
  .ce *{box-sizing:border-box}
  .ce header,.ce footer{display:flex;gap:8px;align-items:center;padding:10px 12px;background:var(--ce-card);flex-wrap:wrap}
  .ce header{border-bottom:1px solid var(--ce-line);padding-top:max(10px,env(safe-area-inset-top))}
  .ce footer{border-top:1px solid var(--ce-line);padding-bottom:max(10px,env(safe-area-inset-bottom))}
  .ce h2{font-size:18px;margin:0;flex:1;min-width:0}
  .ce nav{display:flex;gap:6px;overflow-x:auto;padding:8px 12px;flex:none}
  .ce main{flex:1;overflow:auto;padding:4px 12px 24px;max-width:760px;width:100%;margin:0 auto}
  .ce button{font:inherit;color:inherit;background:var(--ce-card);border:1px solid var(--ce-line);border-radius:10px;min-height:44px;padding:6px 12px;cursor:pointer;white-space:nowrap}
  .ce button.p{background:var(--ce-acc);border-color:var(--ce-acc);color:var(--ce-bg);font-weight:600}
  .ce button[aria-selected=true]{border-color:var(--ce-acc);box-shadow:inset 0 0 0 1px var(--ce-acc);font-weight:600}
  .ce button:disabled{opacity:.45}
  .ce input,.ce select,.ce textarea{font:inherit;color:inherit;background:var(--ce-card);border:1px solid var(--ce-line);border-radius:10px;padding:9px;width:100%;min-width:0}
  .ce textarea{resize:vertical}
  .ce label{display:block;color:var(--ce-mut);font-size:13px;margin:10px 0 4px}
  .ce .card{background:var(--ce-card);border:1px solid var(--ce-line);border-radius:14px;padding:10px;margin:10px 0}
  .ce .ing{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px;grid-template-areas:"n n x" "q u u" "r r r";gap:6px}
  .ce .ing [data-f=n]{grid-area:n}.ce .ing [data-f=q]{grid-area:q}.ce .ing [data-f=u]{grid-area:u}.ce .ing [data-f=r]{grid-area:r}.ce .ing button{grid-area:x}
  .ce .row{display:flex;gap:8px;align-items:flex-start}
  .ce .row textarea{flex:1}
  .ce .col{display:flex;flex-direction:column;gap:4px}
  .ce .col button{min-height:36px;min-width:44px}
  .ce h3{font-size:15px;margin:18px 0 4px}
  .ce .mut{color:var(--ce-mut);font-size:13px}
  .ce .warn{background:var(--ce-warn);border-radius:10px;padding:10px;margin:8px 0}
  .ce .bad{color:var(--ce-bad)}
  .ce .grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
  `;

  /**
   * Ouvre l'éditeur par-dessus la page.
   * opts : sb (client Supabase connecté), userId, key (identifiant employé par l'application), catalog (étapes détaillées),
   *        ownModes (variantes personnelles de cuisson, facultatif), client ("carnet" | "maison" | "ha"), tab,
   *        onSaved(info), onClose(changed), onLock(), onRename(nom actuel) → nouveau nom ou rien, mount (élément parent).
   * Renvoie { close, root }.
   */
  async function open(opts) {
    const doc = root.document, C = root.CarnetCorrections;
    if (!doc.getElementById("ce-css")) { const s = doc.createElement("style"); s.id = "ce-css"; s.textContent = CSS; doc.head.appendChild(s); }
    const el = doc.createElement("dialog"); // fenêtre modale : passe au-dessus des feuilles déjà ouvertes par l'application
    el.className = "ce";
    el.setAttribute("aria-label", "Corriger la recette");
    (opts.mount || doc.body).appendChild(el);
    el.showModal();
    el.addEventListener("cancel", e => { e.preventDefault(); close(); });

    const sb = opts.sb, client = opts.client || "carnet";
    let row = null, orig = null, draft = null, start = null, current = null, rev = 0, history = [], tab = opts.tab || "ing", busy = false, changed = false, notice = "", conflict = null, openMode = "";

    const api = { root: el, close };
    function close(force) {
      if (!force && dirty() && !root.confirm("Quitter sans enregistrer vos changements ?")) return false;
      el.remove();
      if (opts.onClose) opts.onClose(changed);
      return true;
    }
    const dirty = () => !!draft && !same(draft, start);
    const headButtons = () => `${opts.onRename && row ? `<button type="button" data-a="rename">Renommer</button>` : ""}${opts.onLock ? `<button type="button" data-a="lock">🔒 Verrouiller</button>` : ""}<button type="button" data-a="close">Fermer</button>`;
    const message = (title, text) => {
      el.innerHTML = `<header><h2>${esc(title)}</h2>${headButtons()}</header><main><p>${esc(text)}</p></main>`;
    };

    async function load() {
      if (root.navigator && root.navigator.onLine === false) return message("Hors connexion", "Une recette ne peut être modifiée qu'avec une connexion.");
      message("Corriger la recette", "Chargement…");
      const cols = "id,legacy_id,name,ing,steps,time,serves";
      const key = String(opts.key || "");
      let res = await sb.from("recipes").select(cols).eq("legacy_id", key).limit(1);
      if (!res.error && !(res.data && res.data.length)) {
        const id = key.replace(/^c-/, "");
        if (/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) res = await sb.from("recipes").select(cols).eq("id", id).limit(1);
      }
      if (res.error) return message("Lecture impossible", "La recette n'a pas pu être lue. Vérifiez la connexion, puis réessayez.");
      row = res.data && res.data[0];
      if (!row) return message("Recette introuvable", "Cette recette n'est pas encore enregistrée en ligne : elle ne peut pas être corrigée.");
      /* Ancien doublon encore utilisé par un repas : le serveur refuserait la correction, on le dit avant toute saisie. */
      const source = String(row.legacy_id || "").replace(/^c-/, "");
      if (source !== row.id && /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(source)) {
        const twin = await sb.from("recipes").select("id").eq("id", source).limit(1);
        if (!twin.error && twin.data && twin.data.length) return message("Recette en double", "Ce repas utilise un ancien doublon d'une autre recette : il ne peut pas être modifié pour l'instant.");
      }
      const pull = await sb.rpc("corrections_pull", { p_since_rev: 0 });
      if (pull.error) return message("Lecture impossible", "Les corrections n'ont pas pu être lues. Réessayez.");
      if (!pull.data || pull.data.status !== "ok") return message("Corrections non activées", "La modification partagée des recettes n'est pas activée pour ce compte.");
      if (!pull.data.can_edit) return message("Consultation seulement", "Ce compte peut lire les corrections du foyer, pas les modifier.");
      const h = await sb.rpc("correction_history", { p_recipe: row.id });
      if (h.error || !h.data || h.data.status !== "ok") return message("Lecture impossible", "L'historique n'a pas pu être lu. Réessayez.");
      history = h.data.items || [];
      rev = history.length ? history[0].rev : 0;
      const content = history.length ? history[0].content : null;
      current = content && content.v === 1 ? content : null;
      const entry = (pull.data.items || []).find(i => i.recipe_id === row.id);
      const hashes = C.sectionHashes(row);
      api.stale = current ? Object.keys((entry && entry.base_hash) || {}).filter(k => current[k] !== undefined && hashes[k] !== entry.base_hash[k]) : [];
      orig = view(opts.catalog, row, key, opts.ownModes, null);
      draft = view(opts.catalog, row, key, opts.ownModes, current);
      /* Après une correction, detailOf rend les cuissons retirées invisibles : on les garde affichées comme masquées. */
      for (const [k, m] of Object.entries((current && current.modes) || {})) if (m.hidden && orig.modes[k]) draft.modes[k] = Object.assign({}, orig.modes[k], { hidden: true });
      start = JSON.parse(JSON.stringify(draft));
      render();
    }

    /* ---------- affichage ---------- */
    const stepList = (field, list, label) => `${list.map((t, i) => `<div class="row card"><textarea rows="3" aria-label="${esc(label)} ${i + 1}" data-f="${field}" data-i="${i}">${esc(t)}</textarea>
      <span class="col"><button type="button" data-a="up" data-f="${field}" data-i="${i}" aria-label="Monter" ${i ? "" : "disabled"}>↑</button><button type="button" data-a="down" data-f="${field}" data-i="${i}" aria-label="Descendre" ${i < list.length - 1 ? "" : "disabled"}>↓</button><button type="button" data-a="del" data-f="${field}" data-i="${i}" aria-label="Supprimer">×</button></span></div>`).join("")}
      <button type="button" data-a="add" data-f="${field}">+ Ajouter une étape</button>`;

    function ingTab() {
      return `<p class="mut">Quantités pour ${esc(draft.serves)} personne(s).</p>
        <datalist id="ce-units">${UNITS.map(u => `<option value="${esc(u)}">`).join("")}</datalist>
        ${draft.ing.map((i, k) => `<div class="card ing">
          <input inputmode="decimal" aria-label="Quantité" placeholder="Qté" data-f="q" data-i="${k}" value="${esc(i.qt !== undefined ? i.qt : i.q ? String(i.q).replace(".", ",") : "")}">
          <input list="ce-units" aria-label="Unité" placeholder="Unité" data-f="u" data-i="${k}" value="${esc(i.u)}">
          <input aria-label="Ingrédient" placeholder="Ingrédient" data-f="n" data-i="${k}" value="${esc(i.n)}">
          <button type="button" data-a="delIng" data-i="${k}" aria-label="Supprimer l'ingrédient">×</button>
          <select aria-label="Rayon" data-f="r" data-i="${k}">${RAYONS.map(r => `<option${r === i.r ? " selected" : ""}>${esc(r)}</option>`).join("")}</select></div>`).join("")}
        <button type="button" data-a="addIng">+ Ajouter un ingrédient</button>`;
    }
    function stepsTab() {
      return `<h3>Étapes courtes</h3>${stepList("steps", draft.steps, "Étape courte")}
        <h3>Préparation</h3><textarea rows="3" aria-label="Préparation" data-f="prep">${esc(draft.prep)}</textarea>
        <h3>Étapes détaillées</h3>${draft.detail.length ? "" : `<p class="mut">Cette recette n'a pas de version détaillée.</p>`}${stepList("detail", draft.detail, "Étape détaillée")}
        <p class="mut">« (5/9) » désigne la puissance de la plaque : elle est adaptée à votre équipement à la lecture.</p>
        ${!same(lines(draft.steps), orig.steps) && same(lines(draft.detail), orig.detail) && orig.detail.length ? `<div class="warn">Vous changez les étapes courtes sans changer les détaillées : les applications afficheront les courtes.</div>` : ""}`;
    }
    function timeTab() {
      return `<label for="ce-time">Temps (minutes)</label><input id="ce-time" inputmode="numeric" data-f="time" value="${esc(draft.time || "")}">
        <label for="ce-serves">Recette prévue pour (personnes)</label><input id="ce-serves" inputmode="numeric" data-f="serves" value="${esc(draft.serves || "")}">
        <p class="mut">Changer le nombre de personnes ne recalcule pas les quantités : vérifiez-les.</p>`;
    }
    function modesTab() {
      const keys = Object.keys(draft.modes);
      const free = Object.keys(MODES).filter(k => !draft.modes[k]);
      return `<p class="mut">Les autres façons de cuire la recette. Un air fryer ou un autocuiseur ne sont proposés que si votre équipement en a un.</p>
        ${keys.map(k => {
          const m = draft.modes[k], isOpen = openMode === k;
          const state = m.hidden ? "masquée" : !orig.modes[k] ? "ajoutée" : same(modeRow(k, m), orig.modes[k]) ? "d'origine" : "modifiée";
          return `<div class="card"><div class="row" style="align-items:center;flex-wrap:wrap"><b style="flex:1">${esc(m.label)}</b><span class="mut">${state}</span>
            ${m.hidden ? `<button type="button" data-a="showMode" data-k="${k}">Réafficher</button>` : `<button type="button" data-a="openMode" data-k="${k}" aria-expanded="${isOpen}">${isOpen ? "Replier" : "Modifier"}</button><button type="button" data-a="hideMode" data-k="${k}">${orig.modes[k] ? "Masquer" : "Retirer"}</button>`}
            ${orig.modes[k] && state !== "d'origine" ? `<button type="button" data-a="origMode" data-k="${k}">Original</button>` : ""}</div>
            ${isOpen && !m.hidden ? `<label>Nom</label><input data-m="${k}" data-f="label" value="${esc(m.label)}">
              <div class="grid3"><div><label>Température (°C)</label><input inputmode="numeric" data-m="${k}" data-f="temp" value="${esc(m.temp || "")}"></div>
                <div><label>Cuisson (min)</label><input inputmode="numeric" data-m="${k}" data-f="min" value="${esc(m.min || "")}"></div>
                <div><label>Temps total (min)</label><input inputmode="numeric" data-m="${k}" data-f="time" value="${esc(m.time || "")}"></div></div>
              ${k === "airfryer" ? `<label><input type="checkbox" style="width:auto" data-m="${k}" data-f="batch" ${m.batch ? "checked" : ""}> À cuire en plusieurs fournées si besoin</label><p class="mut">Température et durée servent à préparer la friteuse. Elle n'est jamais démarrée d'ici.</p>` : ""}
              <label>Préparation</label><textarea rows="3" data-m="${k}" data-f="prep">${esc(m.prep)}</textarea>
              <h3>Étapes</h3>${stepList("mode:" + k, m.steps, "Étape")}` : ""}</div>`;
        }).join("") || `<p class="mut">Aucune autre façon de cuire pour l'instant.</p>`}
        ${free.length ? `<label for="ce-newmode">Ajouter une cuisson</label><div class="row"><select id="ce-newmode">${free.map(k => `<option value="${k}">${esc(MODES[k])}</option>`).join("")}</select><button type="button" data-a="addMode">Ajouter</button></div>` : ""}`;
    }
    function histTab() {
      const when = d => new Date(d).toLocaleString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
      return `${history.length ? history.map((v, i) => `<div class="card"><div class="row" style="align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:200px"><b>Version ${v.rev}${i ? "" : " · actuelle"}</b>
          <div class="mut">${esc(when(v.created_at))} · ${v.author_id === opts.userId ? "vous" : "un autre membre du foyer"}${v.client ? " · " + esc({ carnet: "Carnet", maison: "Maisonnée", ha: "Home Assistant" }[v.client] || v.client) : ""}${v.restored_from ? " · reprise de la version " + v.restored_from : ""}</div>
          <div class="mut">${esc(summary(v.content))}</div></div>${i ? `<button type="button" data-a="restore" data-rev="${v.rev}">Restaurer</button>` : ""}</div></div>`).join("") : `<p class="mut">Cette recette n'a jamais été corrigée.</p>`}
        ${current ? `<button type="button" data-a="reset">Revenir à la recette d'origine</button><p class="mut">L'historique est conservé : vous pourrez restaurer une version.</p>` : ""}`;
    }
    const TABS = [["ing", "Ingrédients"], ["steps", "Étapes"], ["time", "Temps"], ["modes", "Cuissons"], ["hist", "Historique"]];
    function render() {
      const main = el.querySelector("main"), top = main ? main.scrollTop : 0;
      const cited = citations(orig, draft);
      el.innerHTML = `<header><h2>${esc(row.name)}</h2>${headButtons()}</header>
        <nav role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-a="tab" data-k="${k}">${l}</button>`).join("")}</nav>
        <main>${notice ? `<div class="warn" role="status">${esc(notice)}</div>` : ""}
          ${conflict ? `<div class="warn" role="alert"><b>La recette a été modifiée ailleurs entre-temps</b> (${esc(summary(conflict.content))}). Rien n'a été écrasé.
            <div class="row" style="flex-wrap:wrap;margin-top:8px"><button type="button" data-a="theirs">Reprendre leur version</button><button type="button" data-a="mine">Enregistrer la mienne quand même</button></div></div>` : ""}
          ${api.stale && api.stale.length ? `<div class="warn">La recette d'origine a changé depuis la correction (${api.stale.map(k => SECTION[k] || k).join(", ")}). La correction reste appliquée : à revoir.</div>` : ""}
          ${tab !== "hist" && cited.length ? `<div class="warn">Les étapes citent encore : ${cited.map(esc).join(", ")}. Rien n'est réécrit automatiquement.</div>` : ""}
          ${{ ing: ingTab, steps: stepsTab, time: timeTab, modes: modesTab, hist: histTab }[tab]()}</main>
        <footer><span class="mut" style="flex:1;min-width:160px">La correction vaut pour tout le foyer. L'original est conservé.</span>
          <button type="button" data-a="close">Annuler</button><button type="button" class="p" data-a="save" ${busy ? "disabled" : ""}>${busy ? "Enregistrement…" : "Enregistrer"}</button></footer>`;
      el.querySelector("main").scrollTop = top;
    }

    /* ---------- saisie ---------- */
    const listOf = f => (f.startsWith("mode:") ? draft.modes[f.slice(5)].steps : draft[f]);
    function onInput(e) {
      const t = e.target, f = t.dataset && t.dataset.f;
      if (!f || !draft) return;
      const i = t.dataset.i, m = t.dataset.m;
      if (m) draft.modes[m][f] = f === "batch" ? t.checked : f === "temp" || f === "min" || f === "time" ? int(t.value) : t.value;
      else if (f === "q") { const r = draft.ing[i]; r.q = qty(t.value); r.qt = t.value; }
      else if (f === "u" || f === "n" || f === "r") draft.ing[i][f] = t.value.trim();
      else if (f === "prep") draft.prep = t.value;
      else if (f === "time" || f === "serves") draft[f] = int(t.value);
      else listOf(f)[i] = t.value;
    }

    async function call(fn, args, done) {
      busy = true; notice = ""; render();
      let res;
      try { res = await sb.rpc(fn, args); } catch (e) { res = { error: e }; }
      busy = false;
      const d = res && !res.error && res.data;
      if (!d) { notice = "Non enregistré : la connexion a échoué. Vos changements sont toujours à l'écran."; return render(); }
      if (d.status === "ok") { changed = true; conflict = null; await done(d); return; }
      if (d.status === "conflict") conflict = { rev: d.current_rev, content: d.content || {} };
      else notice = d.status === "invalid" ? "Refusé par le serveur : " + d.reason + "."
        : d.status === "copy" ? "Cette recette est un doublon d'une autre, encore utilisé par un repas : elle ne peut pas être corrigée pour l'instant."
        : d.status === "forbidden" ? "Ce compte n'a pas le droit de modifier les recettes."
        : "Non enregistré (" + d.status + ").";
      render();
    }

    async function afterWrite(text) {
      const before = current;
      await load();
      notice = text;
      if (orig) render();
      try { await publishFryer(sb, row.name, before, current, opts.ownModes); } catch (e) { root.console && root.console.warn("friteuse", e); }
      if (opts.onSaved) await opts.onSaved({ key: opts.key, recipeId: row.id, content: current });
    }

    function save(expected) {
      draft.ing.forEach(i => { if (i.qt !== undefined) i.q = qty(i.qt); });
      const content = buildContent(orig, draft);
      if (Object.keys(content).length === 1) {
        if (!current) { notice = "Aucun changement par rapport à la recette d'origine."; return render(); }
        if (!root.confirm("La recette redevient identique à l'original. Retirer la correction ?")) return;
        return call("correction_reset", { p_recipe: row.id, p_expected_rev: expected, p_client: client }, () => afterWrite("La recette d'origine est de nouveau affichée."));
      }
      const why = problem(content, orig);
      if (why) { notice = why; return render(); }
      const all = C.sectionHashes(row), hashes = {};
      for (const k of Object.keys(all)) if (content[k] !== undefined) hashes[k] = all[k];
      return call("correction_save", { p_recipe: row.id, p_expected_rev: expected, p_content: content, p_base_hash: hashes, p_client: client }, () => afterWrite("Correction enregistrée pour tout le foyer."));
    }

    el.addEventListener("input", onInput);
    el.addEventListener("change", onInput);
    el.addEventListener("click", async e => {
      const b = e.target.closest("[data-a]");
      if (!b || !el.contains(b) || b.disabled) return;
      e.stopPropagation();
      const a = b.dataset.a, i = Number(b.dataset.i), f = b.dataset.f, k = b.dataset.k;
      if (a === "close") return close();
      if (a === "lock") return opts.onLock();
      if (a === "rename") { const n = await opts.onRename(row.name); if (n) { row.name = n; changed = true; render(); } return; }
      if (busy) return;
      if (a === "tab") { tab = k; notice = ""; return render(); }
      if (a === "addIng") { draft.ing.push({ q: 0, u: "", n: "", r: "Divers", from: null }); render(); const n = el.querySelectorAll('input[data-f="n"]'); return n[n.length - 1].focus(); }
      if (a === "delIng") { draft.ing.splice(i, 1); return render(); }
      if (a === "add") { listOf(f).push(""); render(); const t = el.querySelectorAll(`textarea[data-f="${f}"]`); return t[t.length - 1].focus(); }
      if (a === "del") { listOf(f).splice(i, 1); return render(); }
      if (a === "up" || a === "down") { const l = listOf(f), j = a === "up" ? i - 1 : i + 1; [l[i], l[j]] = [l[j], l[i]]; return render(); }
      if (a === "openMode") { openMode = openMode === k ? "" : k; return render(); }
      if (a === "hideMode") { if (orig.modes[k]) draft.modes[k] = Object.assign({}, draft.modes[k], { hidden: true }); else delete draft.modes[k]; return render(); }
      if (a === "showMode" || a === "origMode") { draft.modes[k] = JSON.parse(JSON.stringify(orig.modes[k])); return render(); }
      if (a === "addMode") { const n = el.querySelector("#ce-newmode").value; draft.modes[n] = { label: MODES[n], time: 0, prep: "", steps: [""], batch: false }; openMode = n; return render(); }
      if (a === "save") return save(rev);
      if (a === "theirs") { conflict = null; return load(); }
      if (a === "mine") { const r = conflict.rev; conflict = null; return save(r); }
      if (a === "restore") {
        if (!root.confirm("Remettre la version " + b.dataset.rev + " ?" + (dirty() ? " Vos changements non enregistrés seront perdus." : ""))) return;
        return call("correction_restore", { p_recipe: row.id, p_rev: Number(b.dataset.rev), p_expected_rev: rev, p_client: client }, () => afterWrite("Version " + b.dataset.rev + " restaurée."));
      }
      if (a === "reset") {
        if (!root.confirm("Revenir à la recette d'origine pour tout le foyer ?")) return;
        return call("correction_reset", { p_recipe: row.id, p_expected_rev: rev, p_client: client }, () => afterWrite("La recette d'origine est de nouveau affichée."));
      }
    });

    try { await load(); } catch (e) { root.console && root.console.error(e); message("Lecture impossible", "La recette n'a pas pu être ouverte. Réessayez."); }
    return api;
  }

  /* La friteuse de Home Assistant lit un petit fichier public : nom, température, durée. Il suit la cuisson air fryer affichée. */
  const fryKey = n => String(n || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  function fryOf(content, ownModes) {
    const m = content && content.modes && content.modes.airfryer;
    const a = m || (ownModes && ownModes.airfryer);
    return a && !a.hidden && a.temp && a.min ? { temp: a.temp, min: a.min } : null;
  }
  async function publishFryer(sb, name, before, after, ownModes) {
    const touched = c => c && c.modes && c.modes.airfryer;
    if ((!touched(before) && !touched(after)) || !sb.storage || !name) return false;
    let cur = { v: 1, recipes: {} };
    const x = await root.fetch(FRY_URL + "?t=" + Date.now(), { cache: "no-store" });
    if (x.ok) { const j = await x.json(); if (j && j.recipes) cur = j; }
    else if (x.status !== 400 && x.status !== 404) return false; // lecture en panne : ne pas écraser le fichier
    const af = fryOf(after, ownModes), key = fryKey(name);
    if (af) cur.recipes[key] = { name, temp: af.temp, min: af.min }; else delete cur.recipes[key];
    cur.updated = new Date().toISOString().slice(0, 10);
    const up = await sb.storage.from("friteuse").upload("variantes.json", new root.Blob([JSON.stringify(cur)], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "60" });
    return !up.error;
  }

  const api = { open, view, buildContent, problem, citations, summary, baseUnit, shopKey, qty, publishFryer, RAYONS, MODES };
  root.CarnetEditeur = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(globalThis);
