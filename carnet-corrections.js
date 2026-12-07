/* Corrections de recettes partagées par le foyer : UNE seule règle de fusion pour Carnet, Maisonnée, Courses (puis Home Assistant).
   La recette d'origine n'est jamais modifiée : la version corrigée est une copie calculée à la LECTURE, jamais enregistrée dans cm_recipes
   (sinon la synchronisation l'écrirait dans l'original). Les règles des étapes détaillées et des modes sont dans carnet-etapes.js. */
(function (root) {
  "use strict";

  const CACHE_KEY = "cm_corrections";
  const norm = s => String(s || "").trim().toLowerCase();
  const text = s => (Array.isArray(s) ? s.join("\n") : String(s || ""));

  /** Recette telle qu'elle doit être lue. Sans correction utile : la recette elle-même (même objet). */
  const memo = new WeakMap();
  function apply(recipe, entry) {
    const c = entry && entry.content;
    if (!recipe || !c || c.v !== 1) return recipe;
    const hit = memo.get(recipe);
    if (hit && hit.content === c && hit.src === recipe.ing && hit.steps === recipe.steps) return hit.out;
    const out = Object.assign({}, recipe);
    if (Array.isArray(c.ingredients)) out.ing = c.ingredients.map(i => {
      const o = { q: i.q === null || i.q === undefined ? 0 : i.q, u: i.u || "", n: i.n, r: i.r || "Divers" };
      if (i.from) o.from = i.from;
      return o;
    });
    if (Array.isArray(c.steps_short)) out.steps = c.steps_short.join("\n");
    if (typeof c.time === "number") out.time = c.time;
    if (typeof c.serves === "number") out.serves = c.serves;
    out.corr = c;
    out.corrRev = entry.rev;
    memo.set(recipe, { content: c, src: recipe.ing, steps: recipe.steps, out });
    return out;
  }

  /** Retrouve la correction d'une recette par les identifiants qu'emploient les applications (identifiant du carnet, identifiant de base, « c-… »). */
  function index(items) {
    const m = new Map();
    for (const it of items || []) {
      if (!it || !it.content || it.content.v !== 1) continue; // contenu vide = retour à l'original
      for (const k of [it.legacy_id, it.recipe_id, it.recipe_id && "c-" + it.recipe_id]) if (k) m.set(k, it);
    }
    return m;
  }

  /** Ingrédients renommés ou changés d'unité : [{from, to}] en clés de courses « nom|unité ». toBase = conversion d'unités du Carnet. */
  function renames(content, toBase) {
    const out = [];
    for (const i of (content && content.ingredients) || []) {
      if (!i.from) continue;
      const to = norm(i.n) + "|" + toBase(i.q || 0, i.u || "")[1];
      if (to !== i.from) out.push({ from: i.from, to });
    }
    return out;
  }

  /** Recopie vers la nouvelle clé ce qui avait été noté sur l'ancienne (coché, « j'ai déjà », acheté, nom, rayon). Ne supprime et n'écrase rien. */
  function carry(menu, pairs) {
    let changed = false;
    const copy = (box, from, to) => {
      if (!box || !Object.prototype.hasOwnProperty.call(box, from) || Object.prototype.hasOwnProperty.call(box, to)) return;
      const v = box[from];
      box[to] = v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v;
      changed = true;
    };
    for (const { from, to } of pairs || []) {
      const a = from.slice(0, from.lastIndexOf("|")), b = to.slice(0, to.lastIndexOf("|"));
      const sameUnit = from.slice(from.lastIndexOf("|")) === to.slice(to.lastIndexOf("|"));
      copy(menu && menu.have, from, to);
      // Une quantité cochée ou achetée n'a de sens que dans la même unité.
      if (sameUnit) for (const k of ["checked", "checkedQty", "bought"]) copy(menu && menu[k], from, to);
      if (a !== b) copy(menu && menu.rayonLearn, a, b);
    }
    return changed;
  }

  /** Empreinte de chaque section de l'original : permet de signaler « à revoir » quand l'original change après la correction. */
  function sectionHashes(recipe) {
    const h = s => { let x = 5381; for (let i = 0; i < s.length; i++) x = (((x << 5) + x) + s.charCodeAt(i)) >>> 0; return x.toString(16); };
    const r = recipe || {};
    return {
      ingredients: h(((r.ing) || []).map(i => [norm(i.n), String(i.q), i.u || ""].join("\t")).join("\n")),
      steps_short: h(text(r.steps).split("\n").map(x => x.trim()).filter(Boolean).join("\n")),
      time: h(String(r.time || 0)),
      serves: h(String(r.serves || 0))
    };
  }

  /** Cache d'un appareil. storage = { get(clé), set(clé, valeur) } ; la valeur null efface. */
  function createStore(storage) {
    let data = storage.get(CACHE_KEY) || null, map = index(data && data.items), seen = data;
    const reread = () => { const d = storage.get(CACHE_KEY) || null; if (JSON.stringify(d) !== JSON.stringify(seen)) { data = seen = d; map = index(d && d.items); return true; } return false; };
    const write = d => { data = seen = d; map = index(d && d.items); storage.set(CACHE_KEY, d); };
    return {
      reread,
      entry: id => map.get(id) || null,
      effective: (recipe, id) => (map.size ? apply(recipe, map.get(id)) : recipe),
      active: () => map.size > 0,
      canEdit: () => !!(data && data.canEdit), // le foyer a activé les corrections et ce compte peut les écrire
      rev: () => (data && data.rev) || 0,
      clear() { if (!data) return false; write(null); return true; },
      /** Relit les corrections du foyer. Renvoie { changed, updated: [entrées nouvelles ou modifiées] }. Une panne garde le cache. */
      async refresh(sb, userId) {
        let res;
        try { res = await sb.rpc("corrections_pull", { p_since_rev: 0 }); } catch (e) { return { changed: false, updated: [] }; }
        const d = res && !res.error && res.data;
        if (data && data.uid !== userId) write(null);
        if (!d) return { changed: false, updated: [] };
        if (d.status === "disabled") return { changed: this.clear(), updated: [] };
        if (d.status !== "ok" || !Array.isArray(d.items)) return { changed: false, updated: [] };
        const before = new Map(((data && data.items) || []).map(i => [i.recipe_id, i.rev]));
        const updated = d.items.filter(i => before.get(i.recipe_id) !== i.rev);
        const canEdit = d.can_edit === true;
        const changed = !data || data.rev !== d.rev || !!data.canEdit !== canEdit || updated.length > 0 || before.size !== d.items.length;
        if (changed) write({ uid: userId, rev: d.rev, canEdit, items: d.items });
        return { changed, updated };
      }
    };
  }

  const api = { CACHE_KEY, apply, index, renames, carry, sectionHashes, createStore };
  root.CarnetCorrections = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(globalThis);
