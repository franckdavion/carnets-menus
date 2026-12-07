/* Étapes de cuisson partagées : version détaillée ou courte, modes de cuisson, adaptation à l'équipement du foyer, fournées air fryer.
   Fichier pur (aucun accès à la page ni au stockage) : le Carnet le charge avant carnet-partage.js, Home Assistant le lit depuis le site,
   les tests Node le chargent aussi. Toute règle sur les étapes se modifie ICI, nulle part ailleurs. */
(function (root) {
  "use strict";

  const EQ_DEF = { hob: "induction", crans: 9, oven: "ct", af: 5, pc: true };
  const MODE_NEED = { airfryer: "af", autocuiseur: "pc" };
  const MODE_ICON = { vapeur: "💨", bainmarie: "🔥", casserole: "🥘", wok: "🥢", froid: "🥗", micro: "📟", cocottefour: "🍲", four: "🔥", poele: "🍳", cocotte: "🍲", marmite: "🍲", airfryer: "🌀", autocuiseur: "♨️" };

  const text = s => (Array.isArray(s) ? s.join("\n") : String(s || ""));
  const lines = s => text(s).split("\n").map(x => x.trim()).filter(Boolean);
  const deacc = t => String(t || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe");
  const equipOf = e => Object.assign({}, EQ_DEF, e || {});
  const hasEq = (k, equip) => { const e = equipOf(equip), n = MODE_NEED[k]; return !n || (n === "af" ? e.af > 0 : !!e[n]); };

  function stepHash(s) {
    const t = lines(s).join("\n");
    let h = 5381;
    for (let i = 0; i < t.length; i++) h = (((h << 5) + h) + t.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }

  const NAMES = new WeakMap(); // index par nom, une fois par catalogue chargé
  function byName(catalog) {
    let m = NAMES.get(catalog);
    if (!m) { m = new Map(); for (const v of Object.values(catalog.recipes || {})) if (v && v.name) m.set(deacc(v.name), v); NAMES.set(catalog, m); }
    return m;
  }

  /** Version détaillée d'une recette ; .same = écrite à partir des étapes actuelles. Les variantes personnelles (recipe.modes) priment. */
  function detailOf(catalog, r, id) {
    if (!r) return null;
    const R = (catalog && catalog.recipes) || {};
    let d = id && (R[id] || R[String(id).replace(/^sh-.*?-(r\d*-)/, "$1")]);
    if (!d && catalog) d = byName(catalog).get(deacc(r.name || ""));
    const um = r.modes && typeof r.modes === "object" ? r.modes : {};
    const uk = Object.keys(um).filter(k => um[k] && Array.isArray(um[k].steps) && um[k].steps.length);
    if (!d && uk.length) { const sh = lines(r.steps); if (!sh.length) return null; d = { prep: "", steps: sh, src: stepHash(r.steps), base: { k: "base", label: "Recette de base" }, modes: {} }; }
    if (!d || !Array.isArray(d.steps) || !d.steps.length) return null;
    const mm = Object.assign({}, d.modes && typeof d.modes === "object" ? d.modes : {});
    uk.forEach(k => { mm[k] = um[k]; });
    return { prep: d.prep || "", steps: d.steps, same: d.src === stepHash(r.steps), base: d.base || null, modes: mm };
  }

  /** « feu moyen (5/9) » devient les crans de la plaque ; températures de four chaleur tournante converties pour un four traditionnel. */
  function adaptTxt(t, mode, equip) {
    const e = equipOf(equip);
    t = String(t || "");
    t = t.replace(/\s?\((\d)(?:-(\d))?\/9\)/g, (m, a, b) => {
      if (e.hob === "gaz") return "";
      const N = Math.max(3, Math.min(20, +e.crans || 9)), c = x => Math.max(1, Math.min(N, Math.round(x * N / 9)));
      const A = c(+a), B = b ? c(+b) : A;
      return ` (${A === B ? A : A + "-" + B} sur ${N})`;
    });
    if (mode !== "airfryer" && e.oven === "trad") t = t.replace(/(\d{3}) °C \(four chaleur tournante \(ou 10 °C de plus en chaleur traditionnelle\), grille au milieu\)/g, (m, x) => `${+x + 15} °C (grille au milieu)`)
      .replace(/(\d{3}) °C \(four chaleur tournante, grille au milieu\)/g, (m, x) => `${+x + 15} °C (grille au milieu)`).replace(/(\d{3}) °C \(four chaleur tournante\)/g, (m, x) => `${+x + 15} °C`);
    else t = t.replace(/four chaleur tournante \(ou 10 °C de plus en chaleur traditionnelle\), /g, "");
    return t;
  }

  /** Les façons de cuire la recette avec cet équipement : [{k,label,time}] (vide s'il n'y a pas de choix). */
  function modesOf(r, d, equip) {
    if (!d || !d.base) return [];
    const l = [{ k: d.base.k, label: d.base.label, time: (r && r.time) || 0 }]
      .concat(Object.entries(d.modes).filter(([k]) => hasEq(k, equip)).map(([k, v]) => ({ k, label: v.label, time: v.time || 0 })));
    return l.length > 1 ? l : [];
  }

  /** Ce qu'il faut afficher et cuisiner. pick : « det » | « court » choisi pour cette recette ; defaultPick : préférence générale ; modeK : mode voulu. */
  function stepsFor({ catalog, recipe, id, pick = "", defaultPick = "det", modeK = "", equip } = {}) {
    const d = detailOf(catalog, recipe, id), short = lines(recipe && recipe.steps);
    const chosen = pick || (d && !d.same && short.length ? "court" : defaultPick);
    const useDet = !!d && (chosen === "det" || !short.length);
    const modes = useDet ? modesOf(recipe, d, equip) : [];
    const mk = modes.some(m => m.k === modeK) ? modeK : (modes.length ? modes[0].k : "");
    const mv = modes.length && d.base && mk !== d.base.k ? d.modes[mk] : null;
    const mode = modes.find(m => m.k === mk) || null;
    const steps = useDet ? (mv ? mv.steps : d.steps).map(x => adaptTxt(x, mk, equip)) : short;
    return { d, short, useDet, steps, prep: useDet ? adaptTxt(mv ? mv.prep : d.prep, mk, equip) : "", modes, mode, batch: !!(mv && mv.batch) };
  }

  /** Fournées air fryer pour n personnes, ou null si une seule suffit (ou si ce n'est pas le mode air fryer). */
  function batchOf(x, n, equip) {
    if (!x || !x.batch || !x.mode || x.mode.k !== "airfryer") return null;
    const L = equipOf(equip).af || 5, per = Math.max(1, Math.round(L / 2)), k = Math.ceil(n / per);
    return k > 1 ? { litres: L, per, count: k, people: n } : null;
  }

  const api = { EQ_DEF, MODE_NEED, MODE_ICON, stepHash, equipOf, hasEq, detailOf, adaptTxt, modesOf, stepsFor, batchOf };
  root.CarnetEtapes = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(globalThis);
