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
    const c = r.corr && typeof r.corr === "object" ? r.corr : null; // correction du foyer : elle prime sur tout le reste
    const fix = !!c && (Array.isArray(c.steps_detail) || typeof c.prep === "string" || !!c.modes);
    if (!d && fix) { const sh = Array.isArray(c.steps_detail) ? c.steps_detail : lines(r.steps); if (sh.length) d = { prep: "", steps: sh, src: stepHash(r.steps), base: { k: "base", label: "Recette de base" }, modes: {} }; }
    if (!d && uk.length) { const sh = lines(r.steps); if (!sh.length) return null; d = { prep: "", steps: sh, src: stepHash(r.steps), base: { k: "base", label: "Recette de base" }, modes: {} }; }
    if (!d || !Array.isArray(d.steps) || !d.steps.length) return null;
    const mm = Object.assign({}, d.modes && typeof d.modes === "object" ? d.modes : {});
    uk.forEach(k => { mm[k] = um[k]; });
    const out = { prep: d.prep || "", steps: d.steps, same: d.src === stepHash(r.steps), base: d.base || null, modes: mm };
    if (fix) {
      if (Array.isArray(c.steps_detail)) { out.steps = c.steps_detail; out.same = true; }
      if (typeof c.prep === "string") out.prep = c.prep;
      for (const [k, m] of Object.entries(c.modes || {})) {
        if (m.hidden) delete mm[k];
        else mm[k] = Object.assign({}, mm[k], { prep: "", batch: false }, m, { label: m.label || (mm[k] && mm[k].label) || k });
      }
      if (!out.base && Object.keys(mm).length) out.base = { k: "base", label: "Recette de base" };
    }
    return out;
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

  /* Quantités écrites dans les étapes (« 1,5 litre d'eau ») : elles suivent le nombre de personnes, comme la liste des ingrédients.
     Températures, durées, tailles (« boulettes de 30 g », « pour 1 kg » de rôti, « dans chaque ») ne changent pas. */
  const NUM = '\\d+(?:[.,]\\d+)?';
  const QTE = new RegExp(`(?<![\\d.,/])(?:(${NUM})(\\s+(?:à|ou)\\s+))?(${NUM})(\\s?)(kg|g|ml|cl|litres?|l|c\\. à s\\.|c\\. à c\\.|cuillères?|verres?|louches?|œufs?|jaunes?|blancs?|sachets?|pincées?)(?![\\p{L}\\d])`, 'gu');
  const arrondi = (v, u) => {
    if (u === 'g' || u === 'ml') return v >= 50 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v));
    if (u === 'cl') return Math.max(1, Math.round(v));
    if (u === 'kg' || u === 'l' || u.startsWith('litre')) return Math.max(0.1, Math.round(v * 10) / 10);
    if (u.startsWith('c.') || u.startsWith('cuill')) return Math.max(0.5, Math.round(v * 2) / 2);
    return Math.max(1, Math.round(v));
  };
  const accord = (u, v) => (/^(litre|verre|louche|œuf|jaune|blanc|sachet|pincée|cuillère)s?$/.test(u) ? u.replace(/s$/, '') + (v >= 2 ? 's' : '') : u);
  function scaleStepText(texte, ratio) {
    const t = String(texte ?? '');
    if (!(ratio > 0) || Math.abs(ratio - 1) < 0.001) return t;
    return t.replace(QTE, (tout, a, lien, b, esp, u, i) => {
      const avant = t.slice(Math.max(0, i - 40), i), apres = t.slice(i + tout.length, i + tout.length + 25);
      if (/(boulettes?|portions?|pâtons?|morceaux|tranches?|steaks?|pièces?|galettes?|parts?) d(e |')(environ )?$/i.test(avant)) return tout;
      if (/(\bpar|\bchaque) \[?(environ )?$/i.test(avant) || /^[^,.;()]{0,15}(dans|sur) chaque/.test(apres)) return tout;
      if ((u === 'kg' || /^œuf/.test(u)) && /\b(pour|gigot de|rôti de|poulet de|pièce de) (un |une )?$/i.test(avant)) return tout;
      if (/(cuve|moule)[^.;]{0,20}$/i.test(avant)) return tout;
      const un = n => arrondi(Number(n.replace(',', '.')) * ratio, u);
      const dit = v => String(v).replace('.', ',');
      const v = un(b);
      return (a ? dit(un(a)) + lien : '') + dit(v) + esp + accord(u, v);
    });
  }

  const api = { scaleStepText, EQ_DEF, MODE_NEED, MODE_ICON, stepHash, equipOf, hasEq, detailOf, adaptTxt, modesOf, stepsFor, batchOf };
  root.CarnetEtapes = api;
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(globalThis);
