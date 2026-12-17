/* Calculs partagés du Carnet : quantités, fusion des copies, fin de courses, adresses des photos.
   Le navigateur charge ce fichier avant les autres. Les tests Node le chargent aussi. */
(function (root) {
  "use strict";

  const num = n => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });

  function customIngredientQuantity(qt, slot) {
    const original = String(qt || "");
    const base = Number(slot && slot.ingCustomPeople), target = Number(slot && slot.n);
    if (!(base > 0) || !(target > 0) || base === target) return original;
    const m = original.match(/^(\s*)(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)(\s*.*)$/);
    if (!m) return original;
    let number;
    if (m[2].includes("/")) { const parts = m[2].split("/").map(x => Number(x.trim())); if (parts.length !== 2 || !parts[1]) return original; number = parts[0] / parts[1]; }
    else number = Number(m[2].replace(",", "."));
    if (!Number.isFinite(number)) return original;
    const scaled = Math.round(number * target / base * 100) / 100;
    return m[1] + String(scaled).replace(".", ",") + m[3];
  }

  function toBase(q, u) {
    q = Number(q) || 0;
    if (u === "kg") return [q * 1000, "g"]; if (u === "cl") return [q * 10, "ml"]; if (u === "l") return [q * 1000, "ml"]; return [q, u || ""];
  }
  function fmt(q, u) {
    if (!q) return "";
    if (u === "g") { if (q >= 1000) return num(Math.round(q / 100) / 10) + " kg"; return (q >= 100 ? Math.round(q / 10) * 10 : Math.max(5, Math.round(q / 5) * 5)) + " g"; }
    if (u === "ml") { if (q >= 1000) return num(Math.round(q / 100) / 10) + " l"; if (q >= 50) return Math.round(q / 10) + " cl"; return Math.max(5, Math.round(q / 5) * 5) + " ml"; }
    if (u === "pièce" || u === "") return q < 1 ? num(Math.max(.5, Math.round(q * 2) / 2)) : String(Math.round(q + 0.25));
    if (u === "c. à s." || u === "c. à c.") return num(Math.max(.5, Math.round(q * 2) / 2)) + " " + u;
    const n = Math.max(1, Math.ceil(q - 0.001));
    const pl = { botte: "bottes", tranche: "tranches", boîte: "boîtes", sachet: "sachets", pincée: "pincées" };
    return n + " " + (n > 1 && pl[u] ? pl[u] : u);
  }

  function mealPortionFactor(slot) { const v = Number(slot && slot.portionMultiplier); return Number.isFinite(v) && v >= 0.25 && v <= 4 ? v : 1; }
  function portionFactor() { return 1; }

  const DISH_RE = [[/quiche/i, "quiche", "quiches"], [/tartelette/i, "série de tartelettes", "séries de tartelettes"], [/tarte|tatin/i, "tarte", "tartes"], [/pizza/i, "pizza", "pizzas"], [/cake|banana bread/i, "cake", "cakes"], [/clafoutis|flan|far breton/i, "plat", "plats"], [/tourte|feuillet|pâté en croûte|galette des rois/i, "tourte", "tourtes"], [/g[âa]teau|fondant|brownie|moelleux|cheesecake|charlotte|b[ûu]che|quatre-quarts|savarin|kouign/i, "gâteau", "gâteaux"], [/lasagne|gratin|moussaka|parmentier|hachis/i, "plat", "plats"]];
  const FIXED_RE = /p[âa]te (bris[ée]e|feuillet[ée]e|sabl[ée]e|[àa] pizza)|rouleau de p[âa]te|fond de tarte/i;
  function dishOf(r) { if (!r) return null; const d = DISH_RE.find(([re]) => re.test(r.name || "")); return d ? { one: d[1], many: d[2] } : null; }
  function platsFor(r, p) { const S = r.serves || 4; return p <= Math.ceil(S * 1.5) ? 1 : Math.ceil(p / S); }
  function ingMult(r, i, p) { const S = r.serves || 4; if (!dishOf(r)) return p / S; const k = platsFor(r, p); if (k > 1) return k; return FIXED_RE.test(i.n || "") ? 1 : p / S; }
  function recipeIngredientBase(r, i, people, role) { const [q, u] = toBase(i.q, i.u); return [q * ingMult(r, i, Number(people) * portionFactor(r, role || "main")), u]; }
  function mealIngredientBase(r, i, people, slot) { const [q, u] = toBase(i.q, i.u); return [q * ingMult(r, i, Number(people) * mealPortionFactor(slot)), u]; }
  function mealCustomQuantity(qt, slot) { const text = String(customIngredientQuantity(qt, slot)); const m = text.trim().match(/^([\d.,\/ ]+)\s*(.*)$/); if (!m) return text; const [q, u] = toBase(m[1].trim(), m[2].trim()); return fmt(q * mealPortionFactor(slot), u) || text; }

  function merge3(b, l, r) {
    const J = x => JSON.stringify(x);
    const clone = x => x === undefined ? undefined : JSON.parse(J(x));
    function go(b, l, r) {
      if (J(l) === J(b)) return clone(r);
      if (J(r) === J(b)) return clone(l);
      const obj = x => x && typeof x === "object" && !Array.isArray(x);
      if (obj(l) && obj(r)) {
        const o = {}, bb = obj(b) ? b : {};
        for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) { const v = go(bb[k], l[k], r[k]); if (v !== undefined) o[k] = v; }
        return o;
      }
      return clone(l);
    }
    return go(b, l, r);
  }

  /* Extras and catalogue names are sets keyed by name, not whole-array replacements.
     merge3 treats arrays as atoms: if both copies changed the list, the local array wins
     and a product added on the other copy (or still sitting in shopping_items) disappears. */
  function extraNameKey(x) {
    return String(x && x.t || "").trim().toLowerCase();
  }
  function mergeNamedExtras(b, l, r) {
    const arr = x => Array.isArray(x) ? x.filter(i => i && String(i.t || "").trim()) : [];
    const idx = a => {
      const m = new Map();
      for (const x of arr(a)) m.set(extraNameKey(x), Object.assign({}, x));
      return m;
    };
    const B = idx(b), L = idx(l), R = idx(r);
    const keys = new Set([...B.keys(), ...L.keys(), ...R.keys()]);
    const out = [];
    for (const k of keys) {
      const bv = B.get(k), lv = L.get(k), rv = R.get(k);
      if (lv && rv) {
        const done = bv && !!lv.done === !!bv.done && !!rv.done !== !!bv.done ? !!rv.done : !!lv.done;
        out.push(Object.assign({}, lv, { t: lv.t || rv.t, done }));
      } else if (lv && !rv) {
        if (!bv) out.push(lv);
      } else if (!lv && rv) {
        if (!bv) out.push(rv);
      }
    }
    return out;
  }
  function mergeGoneMaps(b, l, r) {
    const out = {};
    for (const src of [b, l, r]) {
      if (!src || typeof src !== "object" || Array.isArray(src)) continue;
      for (const [k, v] of Object.entries(src)) {
        const t = Number(v) || 0;
        if (t > (out[k] || 0)) out[k] = t;
      }
    }
    return out;
  }
  function applyExtrasGone(extras, gone) {
    const g = gone || {};
    return (Array.isArray(extras) ? extras : []).filter(x => x && String(x.t || "").trim() && !g[extraNameKey(x)]);
  }
  /* Past shopping trips are a history, not a live list. merge3 treats arrays as atoms, so an
     empty local copy (iframe just booted, extras edited) would wipe the household history. */
  function tripKey(t) {
    if (t && t.id) return "id:" + t.id;
    const d = t && t.d || "";
    const got = (t && t.got || []).map(g => String(g && g.n || "").toLowerCase()).join(",");
    return "d:" + d + "|" + got.slice(0, 80);
  }
  function mergeTrips(b, l, r) {
    const arr = x => Array.isArray(x) ? x.filter(t => t && t.d) : [];
    const L = arr(l), R = arr(r);
    if (!L.length) return R.slice(0, 20);
    if (!R.length) return L.slice(0, 20);
    const map = new Map();
    const put = t => {
      const k = tripKey(t);
      const prev = map.get(k);
      if (!prev || (t.got || []).length > (prev.got || []).length) map.set(k, t);
    };
    for (const t of [...arr(b), ...R, ...L]) put(t);
    return [...map.values()].sort((a, c) => String(c.d).localeCompare(String(a.d))).slice(0, 20);
  }
  function slotFilled(s) {
    if (!s || typeof s !== "object") return false;
    if (s.__removed) return false;
    if (s.id || s.note || s.left) return true;
    return !!String(s.label || "").trim();
  }
  function slotDisplayName(s, recs) {
    if (!s || typeof s !== "object" || s.__removed) return "";
    const r = s.id && recs && recs[s.id];
    if (r && r.name) return String(r.name);
    if (!s.id && s.note) return String(s.note);
    const lab = String(s.label || "").trim();
    if (lab && lab !== s.id) return lab;
    if (s.note) return String(s.note);
    if (s.left) return "Restes : " + s.left;
    const id = String(s.id || "");
    if (!id) return "";
    if (/^variante-/i.test(id)) return "Plat du foyer";
    return id.replace(/^r2?-/, "").replace(/[-_]+/g, " ").replace(/\b([a-zà-ÿ])/gi, c => c.toUpperCase()).trim();
  }
  function slotTombstone(s) {
    return !!(s && s.__removed && !slotFilled(s));
  }
  function stampRemovedSlot(wk, k) {
    if (!wk || !k) return;
    wk[k] = { __removed: true, rmAt: Date.now() };
  }
  function slotTime(s) {
    if (!s || typeof s !== "object") return 0;
    if (s.__removed) return Number(s.rmAt) || 0;
    return Number(s.edAt || s.stAt) || 0;
  }
  function tombstoneCopy(s) {
    const t = { __removed: true };
    const at = Number(s && s.rmAt) || 0;
    if (at) t.rmAt = at;
    return t;
  }
  function mergeTombAndFill(tomb, fill) {
    const clone = x => JSON.parse(JSON.stringify(x));
    const tt = slotTime(tomb), ft = slotTime(fill);
    if (!ft && !tt) return tombstoneCopy(tomb);
    if (tt && (!ft || tt >= ft)) return tombstoneCopy(tomb);
    if (ft && (!tt || ft > tt)) return clone(fill);
    return tombstoneCopy(tomb);
  }
  function mergeFilledSlots(a, b) {
    const clone = x => JSON.parse(JSON.stringify(x));
    const aT = slotTime(a), bT = slotTime(b);
    if (!sameMealSlot(a, b)) {
      if (bT > aT) return clone(b);
      if (aT > bT) return clone(a);
      const varOf = s => !!(s && s.id && String(s.id).indexOf("variante-") === 0);
      if (varOf(a) && !varOf(b)) return clone(a);
      if (varOf(b) && !varOf(a)) return clone(b);
      const noteish = s => !!(s && !s.id && (s.note || s.left));
      if (noteish(a) && !noteish(b)) return clone(a);
      if (noteish(b) && !noteish(a)) return clone(b);
      const named = s => !!(s && String(s.label || s.note || "").trim());
      if (named(a) && !named(b)) return clone(a);
      if (named(b) && !named(a)) return clone(b);
      return clone(b);
    }
    const keep = clone(bT > aT ? b : a);
    applyMealStatusPick(keep, a, b);
    return keep;
  }
  function weekFillCount(wk) {
    if (!wk || typeof wk !== "object") return 0;
    let n = 0;
    for (const [k, s] of Object.entries(wk)) {
      if (!s || k.startsWith("__")) continue;
      if (slotFilled(s)) n++;
    }
    return n;
  }
  const MEAL_STATE_RANK = { "Proposé": 0, "Gardé": 1, "En courses": 2, "Courses faites": 3, "Terminé": 4 };
  function mealStateRank(s) {
    if (!s || typeof s !== "object") return 0;
    if (s.mealState && MEAL_STATE_RANK[s.mealState] != null) return MEAL_STATE_RANK[s.mealState];
    if (s.shopBought) return 3;
    if (s.lock) return 2;
    if (s.keep) return 1;
    return 0;
  }
  function sameMealSlot(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id) return a.id === b.id;
    if (a.note && b.note) return String(a.note) === String(b.note);
    if (a.left && b.left) return String(a.left) === String(b.left);
    return !!(a.label && b.label && String(a.label) === String(b.label));
  }
  function applyBetterMealStatus(base, other) {
    if (!base || !other || mealStateRank(other) <= mealStateRank(base)) return base;
    copyMealStatus(base, other);
    return base;
  }
  function statusTime(s) {
    return Number(s && s.stAt) || 0;
  }
  function copyMealStatus(base, src) {
    if (!base || !src) return base;
    if (src.mealState) base.mealState = src.mealState;
    base.keep = src.keep != null ? !!src.keep : !!base.keep;
    base.lock = !!(src.lock || src.mealState === "En courses" || src.mealState === "Courses faites");
    if (src.shopBought || src.mealState === "Courses faites") base.shopBought = true;
    else delete base.shopBought;
    if (src.stAt) base.stAt = Number(src.stAt);
    return base;
  }
  function applyMealStatusPick(keep, a, b) {
    const at = statusTime(a), bt = statusTime(b);
    const ar = mealStateRank(a), br = mealStateRank(b);
    /* Ne pas laisser un En courses plus vieux (ou à peine plus récent) écraser Courses faites.
       Un vrai retour « En courses » doit avoir un stAt strictement plus récent. */
    let src;
    if (ar !== br) {
      if (ar > br) src = (bt > at) ? b : a;
      else src = (at > bt) ? a : b;
    } else {
      src = at >= bt ? a : b;
    }
    return copyMealStatus(keep, src);
  }
  function ymdShift(today, days) {
    const p = String(today || "").split("-").map(Number);
    if (p.length < 3 || !p[0]) return today;
    const dt = new Date(p[0], p[1] - 1, p[2]);
    dt.setDate(dt.getDate() + days);
    return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  }
  function tripGotNames(trips) {
    const set = new Set();
    const nk = s => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    for (const t of trips || []) {
      for (const g of t.got || []) {
        const n = nk(String(g && g.n || "").split(" : ")[0]);
        if (n) set.add(n);
      }
    }
    return set;
  }
  function mealIngredientsCovered(slot, recipes, got) {
    const r = recipes && slot && slot.id ? recipes[slot.id] : null;
    if (!r || !got || !got.size) return false;
    const pantry = /^(sel|poivre|huile|eau|bouillon|farine|piment)\b/i;
    const ings = (r.ing || []).filter(i => i && i.n && !pantry.test(String(i.n).trim()));
    if (!ings.length) return false;
    const nk = s => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const hit = ing => {
      const a = nk(ing);
      if (!a) return true;
      if (got.has(a)) return true;
      for (const g of got) {
        if (g.length < 3 || a.length < 3) continue;
        if (g.includes(a) || a.includes(g)) return true;
      }
      return false;
    };
    return ings.every(i => hit(i.n));
  }
  function markSlotBought(s) {
    if (!s) return;
    s.shopBought = true;
    s.keep = true;
    s.lock = true;
    if (s.mealState !== "Terminé") s.mealState = "Courses faites";
  }
  const WEEK_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  function slotWhen(wk, k) {
    const [dn, meal] = String(k || "").split("|");
    const i = WEEK_DAYS.indexOf(dn);
    if (i < 0 || (meal !== "midi" && meal !== "soir")) return "";
    return ymdShift(wk, i) + "|" + meal;
  }
  function whenLte(a, b) {
    if (!a || !b) return false;
    const [ad, am] = String(a).split("|"), [bd, bm] = String(b).split("|");
    if (ad < bd) return true;
    if (ad > bd) return false;
    return am === bm || am === "midi";
  }
  function shopUntil(menu, wk) {
    const raw = String(menu && menu.shopBoughtUntil || "").trim();
    if (/^\d{4}-\d{2}-\d{2}\|(midi|soir)$/.test(raw)) return raw;
    return "";
  }
  /** Acheté jusqu'à la fin de tournée (ex. jeudi soir), pas le reste de la semaine. */
  function healMealsBoughtFromTrips(menu, recipes, today) {
    if (!menu || !today) return 0;
    const recent = (menu.trips || []).filter(t => t && t.d && t.d >= ymdShift(today, -4) && t.d <= today);
    const got = tripGotNames(recent);
    const oldest = ymdShift(today, -14);
    let n = 0;
    for (const [wk, slots] of Object.entries(menu.weeks || {})) {
      if (!slots || wk < oldest) continue;
      const until = shopUntil(menu, wk);
      for (const [k, s] of Object.entries(slots)) {
        if (!s || String(k).startsWith("__") || s.__removed) continue;
        if (s.mealState === "Terminé") continue;
        const when = slotWhen(wk, k);
        const inWindow = !!(until && when && whenLte(when, until));
        const covered = !until && !!(s.id && recipes && recipes[s.id] && got.size && mealIngredientsCovered(s, recipes, got));
        if (inWindow || covered) {
          /* Un repas remis « En courses » est une demande explicite : la fin d'anciennes courses ne l'annule pas. */
          if (s.mealState !== "Courses faites" && s.mealState !== "En courses" && !s.shopBought) { markSlotBought(s); n++; }
          continue;
        }
        if (s.mealState === "Courses faites" || s.shopBought) continue;
      }
    }
    return n;
  }
  function mergeWeekSlots(l, r) {
    const clone = x => JSON.parse(JSON.stringify(x));
    if (l && l.__cleared && weekFillCount(l) === 0) return clone(l);
    if (r && r.__cleared && weekFillCount(r) === 0 && weekFillCount(l) === 0) return clone(r);
    const out = {};
    if (l && l.__cleared) out.__cleared = l.__cleared;
    const keys = new Set([...Object.keys(l || {}), ...Object.keys(r || {})]);
    for (const k of keys) {
      if (k.startsWith("__")) continue;
      const a = l && l[k], b = r && r[k];
      if (slotTombstone(a) && slotFilled(b)) out[k] = mergeTombAndFill(a, b);
      else if (slotFilled(a) && slotTombstone(b)) out[k] = mergeTombAndFill(b, a);
      else if (slotTombstone(a) || slotTombstone(b)) out[k] = tombstoneCopy(a || b);
      else if (slotFilled(a) && slotFilled(b)) out[k] = mergeFilledSlots(a, b);
      else if (slotFilled(a)) out[k] = clone(a);
      else if (slotFilled(b)) out[k] = clone(b);
    }
    return out;
  }
  function checkedCount(c) {
    return Object.keys(c || {}).filter(k => (c || {})[k]).length;
  }
  const MENU_MAP_TOUCH_MS = 90000;
  function ymdToday() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function mapValActive(v, field) {
    if (v == null || v === false || v === "") return false;
    if (field === "have") {
      const s = String(v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s >= ymdToday();
      return !!s;
    }
    return !!v;
  }
  /** Fusion par clé (have / checked) : touches récentes, intention ledger, pas de « qui a le plus de clés gagne ». */
  function mergeCheckedMaps(localC, remoteC, editing, opts) {
    opts = opts || {};
    const field = opts.field || "checked";
    const touches = opts.touches || {};
    const touchMs = opts.touchMs != null ? opts.touchMs : MENU_MAP_TOUCH_MS;
    const ledgerW = opts.ledgerWanted != null && typeof opts.ledgerWanted === "object" ? opts.ledgerWanted : null;
    const ledgerB = opts.ledgerBefore != null && typeof opts.ledgerBefore === "object" ? opts.ledgerBefore : null;
    const baseC = opts.base != null && typeof opts.base === "object" ? opts.base : null;
    let L = Object.assign({}, localC || {});
    const R = Object.assign({}, remoteC || {});
    if (ledgerW != null) L = Object.assign({}, ledgerW);
    else if (editing && opts.preferLocalWhileEditing) L = Object.assign({}, localC || {});
    const keys = new Set([...Object.keys(L), ...Object.keys(R)]);
    const out = {};
    const now = Date.now();
    for (const k of keys) {
      const tk = field + ":" + k;
      const touch = touches[tk];
      const touchRecent = touch && now - touch.at < touchMs;
      const lActive = mapValActive(L[k], field);
      const rActive = mapValActive(R[k], field);
      if (touchRecent) {
        if (touch.active) {
          if (field === "checked") out[k] = true;
          else if (L[k] != null && L[k] !== false && L[k] !== "") out[k] = L[k];
          else if (rActive) out[k] = R[k];
        }
        continue;
      }
      if (ledgerW != null) {
        const hadActive = mapValActive(ledgerB && ledgerB[k], field);
        const wantActive = mapValActive(ledgerW[k], field);
        if (hadActive && !wantActive) continue;
        if (wantActive) { out[k] = ledgerW[k]; continue; }
        if (!hadActive && rActive) { out[k] = R[k]; continue; }
        continue;
      }
      if (lActive && rActive) {
        if (field === "have") out[k] = String(L[k]) >= String(R[k]) ? L[k] : R[k];
        else out[k] = true;
      } else if (lActive && baseC && mapValActive(baseC[k], field) && !(editing && opts.preferLocalWhileEditing)) {
        /* Effacée sur le serveur depuis la dernière copie commune, et pas touchée ici : elle reste effacée.
           Sinon un téléphone resté ouvert remettait les coches des anciennes courses. */
        continue;
      } else if (lActive) out[k] = L[k];
      else if (rActive) out[k] = R[k];
    }
    return out;
  }
  /** Union des cases remplies : une case vide n'efface jamais un plat de l'autre copie. */
  function mergeWeeksPreferFuller(localW, remoteW) {
    localW = localW || {};
    remoteW = remoteW || {};
    const keys = new Set([...Object.keys(localW), ...Object.keys(remoteW)]);
    const out = {};
    for (const k of keys) out[k] = mergeWeekSlots(localW[k], remoteW[k]);
    return out;
  }

  function mergeNamedList(b, l, r) {
    const arr = x => Array.isArray(x) ? x.map(s => String(s)).filter(s => s.trim()) : [];
    const key = s => s.trim().toLowerCase();
    const B = new Set(arr(b).map(key));
    const L = arr(l), R = arr(r);
    const Lm = new Set(L.map(key)), Rm = new Set(R.map(key));
    const out = [], seen = new Set();
    const push = s => { const k = key(s); if (seen.has(k)) return; seen.add(k); out.push(s); };
    for (const s of L) { const k = key(s); if (Rm.has(k) || !B.has(k)) push(s); }
    for (const s of R) { const k = key(s); if (!Lm.has(k) && !B.has(k)) push(s); }
    return out;
  }

  /* Une coche correspond à une quantité achetée. Si la recette grossit ensuite, le surplus redevient à acheter. */
  function settleCheckedGrowth(menu, items, today, until) {
    const checked = Object.assign({}, menu.checked || {});
    const checkedQty = Object.assign({}, menu.checkedQty || {});
    const bought = Object.assign({}, menu.bought || {});
    let changed = false;
    for (const i of items) {
      if (!checked[i.key]) continue;
      const saved = Number(checkedQty[i.key]);
      if (!Number.isFinite(saved) || saved <= 0) { checkedQty[i.key] = i.q; changed = true; continue; }
      if (i.q > saved + 0.0001) {
        const prior = bought[i.key];
        const priorQ = prior && prior.until >= today ? Number(prior.q) || 0 : 0;
        bought[i.key] = { q: priorQ + saved, until: prior && prior.until > until ? prior.until : until };
        delete checked[i.key];
        delete checkedQty[i.key];
        changed = true;
      }
    }
    return { checked, checkedQty, bought, changed };
  }

  /* Fin des courses : ce qui est coché quitte la liste, le reste reste, le trajet est archivé. */
  function applyFinishTrip(menu, items, today, until, rayons) {
    const norm = s => String(s || "").trim().toLowerCase();
    const bought = Object.assign({}, menu.bought);
    const missed = Object.assign({}, menu.missed);
    for (const k in bought) if (bought[k].until < today) delete bought[k];
    const got = [], miss = [];
    for (const i of items) {
      if (menu.checked[i.key]) {
        const b = bought[i.key];
        bought[i.key] = { q: (b && b.until >= today ? b.q : 0) + i.q, until: b && b.until > until ? b.until : until };
        delete missed[i.key];
        got.push({ n: i.n, q: fmt(i.q, i.u), r: rayons.includes(i.r) ? i.r : "Divers" });
      } else { missed[i.key] = today; miss.push(i.n); }
    }
    const keep = [];
    for (const x of menu.extras || []) {
      if (x.done) got.push({ n: x.t, q: "", r: (typeof shopResolveAisle === "function" ? shopResolveAisle(x.t, "Divers") : (rayons.includes("Divers") ? "Divers" : rayons[0] || "Divers")) });
      else { miss.push(x.t); keep.push(Object.assign({}, x, { missed: today })); }
    }
    const trips = [{ d: today, got, miss }, ...(menu.trips || [])].slice(0, 20);
    const buyLog = Object.assign({}, menu.buyLog);
    for (const g of got) {
      const k = norm(String(g.n).split(" : ")[0]);
      buyLog[k] = [...(buyLog[k] || []).filter(d => d !== today), today].slice(-8);
    }
    return { bought, missed, extras: keep, checked: {}, trips, buyLog, got, miss };
  }

  /* Trois destinations, un seul endroit pour les construire :
     photos privées du dépôt de données, photos du carnet partagé sur le site, photos du compte (seau recipe-photos). */
  const RECIPE_PHOTO_BUCKET = "recipe-photos";
  function recipeDataPhotoPath(id) { return "photos/r-" + id + ".jpg"; }
  function sharePhotoRel(bookId, rid, ts) { return "partage-photos/" + bookId + "/" + rid + "-" + ts + ".jpg"; }
  function publicSiteOriginResolved() {
    if (typeof window !== "undefined" && window.cmPublicSite) return window.cmPublicSite.publicSiteOrigin();
    if (typeof location !== "undefined" && location.protocol.startsWith("http")) return location.origin;
    return "https://franckdavion.github.io/carnets-menus";
  }
  function publicSiteFileUrl(_site, rel) {
    return publicSiteOriginResolved() + "/" + String(rel || "").replace(/^\//, "");
  }
  function githubPagesFileUrl(site, rel) { return publicSiteFileUrl(site, rel); }
  function shareBookUrl(site, id) { return id ? publicSiteFileUrl(site, "partage-" + id + ".json") : ""; }
  function sharePhotoPublicUrl(site, bookId, rid, ts) {
  if (!bookId) return "";
  return publicSiteFileUrl(site, "partage-photos/" + bookId + "/" + encodeURIComponent(rid) + "-" + ts + ".jpg");
}
  function cloudRecipePhotoRel(uid, id, key) { return uid + "/" + id + "-" + key + ".jpg"; }
  function cloudRecipePhotoUrl(sb, path) { return sb.storage.from(RECIPE_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl; }
  function recipeHasContent(r) {
    if (!r) return false;
    const ing = Array.isArray(r.ing) ? r.ing.filter(i => i && i.n).length : 0;
    const steps = Array.isArray(r.steps) ? r.steps.join("\n") : String(r.steps || "");
    return ing > 0 || String(steps).trim().length > 0;
  }
  function mergeRecipeShared(old, sh) {
    const out = Object.assign({}, old || {}, sh || {});
    if (!recipeHasContent(sh) && recipeHasContent(old)) {
      if (Array.isArray(old.ing)) out.ing = old.ing;
      if (old.steps != null) out.steps = old.steps;
    }
    return out;
  }
  /* Photo partagée d'enrichissement (dossier Storage enrichment-service/) :
     ne jamais la traiter comme une photo personnelle à effacer au sync. */
  function recipePhotoIsSharedServerPath(serverPath) {
    return typeof serverPath === "string" && serverPath.indexOf("enrichment-service/") >= 0;
  }
  function recipeHttpsUrl(u) {
    return typeof u === "string" && /^https:\/\//.test(u.trim()) ? u.trim() : "";
  }
  /* Champ recipes.image au push cloud :
     - set https : écrire l'URL (image locale ou dérivée de cloudPhoto) ;
     - set null : uniquement si allowClear (retrait volontaire siteOff/autoOff) ;
     - omit : ne pas inclure image dans l'UPDATE (préserve la valeur serveur).
     Empêche le wipe accidentel quand le local n'a pas encore tiré l'image enrichie. */
  function recipeImagePushPlan(r, allowClear) {
    if (allowClear) return { mode: "set", image: null };
    const fromImage = recipeHttpsUrl(r && r.image);
    if (fromImage) return { mode: "set", image: fromImage };
    const fromCloud = recipeHttpsUrl(r && r.cloudPhoto);
    if (fromCloud) return { mode: "set", image: fromCloud };
    return { mode: "omit" };
  }
  function recipePhotoPushPlan(photo, hasBlob, hadP, serverPath) {
    const ts = photo ? String(photo) : "";
    if (ts) {
      if (hasBlob) return { action: "upload", p: ts };
      if (serverPath || hadP === ts) return { action: "keep" };
      return { action: "skip" };
    }
    // Sans photo locale : clear uniquement une photo personnelle retirée.
    // Une URL enrichment-service/ (partagée) doit rester intacte même si hadP traîne.
    if (recipePhotoIsSharedServerPath(serverPath)) return { action: "skip" };
    if (hadP) return { action: "clear" }; /* jamais sur la seule présence côté serveur */
    return { action: "skip" };
  }

  /* Déplacement / échange de repas : ne touche pas aux achats, sauf retrait explicite (remplacement). */
  function slotUsedPlanning(s, recipes) {
    if (!s || s.__removed) return false;
    if (slotFilled(s)) return true;
    if (s.id && recipes && recipes[s.id]) return true;
    if (s.label) return true;
    if (s.entree && recipes && recipes[s.entree]) return true;
    if (s.dessert && recipes && recipes[s.dessert]) return true;
    if (s.left || s.note) return true;
    if (Array.isArray(s.extra) && s.extra.length) return true;
    return false;
  }
  function relocateMealSlots(menu, recipes, opts) {
    const used = s => slotUsedPlanning(s, recipes);
    const get = (w, k) => ((menu.weeks || {})[w] || {})[k] || null;
    const set = (w, k, s) => {
      menu.weeks = menu.weeks || {};
      if (!menu.weeks[w]) menu.weeks[w] = {};
      if (s == null) {
        delete menu.weeks[w][k];
        if (!Object.keys(menu.weeks[w]).length) delete menu.weeks[w];
      } else menu.weeks[w][k] = s;
    };
    const clone = s => (s ? JSON.parse(JSON.stringify(s)) : null);
    const { fromW, fromK, toW, toK, mode } = opts || {};
    const from = get(fromW, fromK);
    if (!from || !used(from)) return { ok: false, code: "empty_source" };
    if (fromW === toW && fromK === toK) return { ok: false, code: "same" };
    const to = get(toW, toK);
    const toOcc = used(to);
    const m = mode || "move";
    if (toOcc && m === "move") return { ok: false, needChoice: true };
    if (toOcc && m !== "swap" && m !== "replace") return { ok: false, code: "need_mode" };
  if (!toOcc && m !== "move") return { ok: false, code: "dest_free" };
    const undo = [
      { w: fromW, k: fromK, slot: clone(from) },
      { w: toW, k: toK, slot: clone(to) }
    ];
    const now = Date.now();
    const stamp = s => {
      const n = clone(s);
      if (!n) return n;
      n.edAt = now;
      delete n.__removed;
      delete n.rmAt;
      return n;
    };
    const tomb = () => ({ __removed: true, rmAt: now });
    if (m === "swap" && toOcc) {
      set(toW, toK, stamp(from));
      set(fromW, fromK, stamp(to));
    } else if (m === "replace" && toOcc) {
      set(toW, toK, stamp(from));
      set(fromW, fromK, tomb());
    } else {
      set(toW, toK, stamp(from));
      set(fromW, fromK, tomb());
    }
    return { ok: true, undo, mode: m, replaced: m === "replace" && toOcc, victimHad: toOcc ? clone(to) : null };
  }

  /* Case libre pour « Proposer ma semaine ».
     Un tombeau {__removed:true} (sans plat affiché) est disponible, même en « cases vides ».
     « Tout refaire » remplace aussi un repas proposé, jamais un Gardé (keep) ni un verrouillé (lock) :
     Courses faites et Terminé portent déjà keep, et Courses faites porte lock. */
  function slotOpenForProposal(slot, replaceAll) {
    if (!slot || slotTombstone(slot)) return true;
    return !!(replaceAll && !slot.lock && !slot.keep);
  }
  /* Repas posé sur une case vide ou un tombeau : objet neuf, sans __removed ni rmAt, daté par edAt. */
  function proposedMealSlot(old, id, people, now) {
    const n = old && old.n ? old.n : people;
    const edAt = Number(now) || Date.now();
    if (!old || slotTombstone(old)) return { id: id, n: n, edAt: edAt };
    const next = Object.assign({}, old, { id: id, n: n, edAt: edAt });
    delete next.__removed;
    delete next.rmAt;
    return next;
  }

  function normalizeCookSteps(raw) {
    if (raw == null || raw === "") return [];
    if (typeof raw === "string") {
      const t = raw.trim();
      if ((t.startsWith("[") || t.startsWith("{")) && t.length > 2) {
        try { return normalizeCookSteps(JSON.parse(t)); } catch (e) {}
      }
      let s = t.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|h[1-6])>/gi, "\n").replace(/<[^>]+>/g, " ");
      s = s.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n");
      return s.split(/\n+/).map(x => x.replace(/^\s*\d+[\.)\-]\s*/, "").replace(/^\s*[•\-–]\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
    }
    if (Array.isArray(raw)) {
      const out = [];
      for (const x of raw) {
        const part = typeof x === "string" || typeof x === "number"
          ? normalizeCookSteps(String(x))
          : x && typeof x === "object"
            ? normalizeCookSteps(x.t || x.text || x.title || x.step || x.html || x.body || "")
            : [];
        for (const p of part) if (p && !out.includes(p)) out.push(p);
      }
      return out;
    }
    return [];
  }

  const PLAN_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  function planningSlotFromDate(dateYmd, meal) {
    const ymd = String(dateYmd || "").slice(0, 10);
    const parts = ymd.split("-").map(Number);
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return null;
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    if (dt.getFullYear() !== parts[0] || dt.getMonth() !== parts[1] - 1 || dt.getDate() !== parts[2]) return null;
    const i = (dt.getDay() + 6) % 7;
    const dn = PLAN_DAYS[i];
    const mon = new Date(parts[0], parts[1] - 1, parts[2] - i);
    const pad = n => String(n).padStart(2, "0");
    const w = mon.getFullYear() + "-" + pad(mon.getMonth() + 1) + "-" + pad(mon.getDate());
    const m = meal === "midi" ? "midi" : "soir";
    return { w, k: dn + "|" + m, date: ymd, dn, m };
  }

  function shopUxSentState(f) {
    if (!f || !f.locked) return "idle";
    if (f.hold || f.blocked || f.complete === false || f.calculated === false || f.recipesPending) return "pending";
    if (f.requireCloud && f.cloudOk === false) return "pending";
    return "sent";
  }
  function shopDiffFromLists(beforeItems, afterItems) {
    const idx = list => {
      const m = new Map();
      for (const i of list || []) {
        if (!i || !i.key) continue;
        m.set(i.key, { key: i.key, n: i.n || "", q: Number(i.q) || 0, u: i.u || "", qt: i.qt || "" });
      }
      return m;
    };
    const B = idx(beforeItems), A = idx(afterItems);
    const added = [], removed = [], changed = [], same = [];
    for (const [k, a] of A) {
      const b = B.get(k);
      if (!b) added.push(a);
      else if (Math.abs(a.q - b.q) > 0.0001) changed.push({ n: a.n, from: b, to: a });
      else same.push(a);
    }
    for (const [k, b] of B) if (!A.has(k)) removed.push(b);
    return { added, removed, changed, same };
  }
  function shopDiffMessage(diff, opts) {
    if (opts && opts.unconfirmed) return "L'actualisation des Courses n'a pas pu être confirmée pour le moment.";
    if (!diff) return "";
    const lines = ["Courses actualisées :"];
    for (const i of diff.added || []) lines.push("+ " + i.n);
    for (const i of diff.removed || []) lines.push("− " + i.n);
    for (const i of diff.changed || []) {
      const a = i.from.qt || (typeof fmt === "function" ? fmt(i.from.q, i.from.u) : "") || String(i.from.q);
      const b = i.to.qt || (typeof fmt === "function" ? fmt(i.to.q, i.to.u) : "") || String(i.to.q);
      lines.push(i.n + " : " + a + " → " + b);
    }
    if (lines.length === 1) lines.push("aucun ingrédient à ajouter ou retirer.");
    return lines.join("\n");
  }

  const api = {
    num, customIngredientQuantity, toBase, fmt, mealPortionFactor, portionFactor, dishOf, platsFor, ingMult,
    recipeIngredientBase, mealIngredientBase, mealCustomQuantity, merge3, settleCheckedGrowth, applyFinishTrip,
    shopUxSentState, shopDiffFromLists, shopDiffMessage,
    slotUsedPlanning, slotDisplayName, relocateMealSlots, planningSlotFromDate,
    RECIPE_PHOTO_BUCKET, recipeDataPhotoPath, sharePhotoRel, publicSiteFileUrl, githubPagesFileUrl, shareBookUrl, sharePhotoPublicUrl,
    cloudRecipePhotoRel, cloudRecipePhotoUrl, recipePhotoIsSharedServerPath, recipeHttpsUrl, recipeImagePushPlan, recipePhotoPushPlan, recipeHasContent, mergeRecipeShared, mergeNamedExtras, mergeNamedList, mergeGoneMaps, applyExtrasGone, mergeTrips, extraNameKey, mergeWeeksPreferFuller, mergeCheckedMaps, checkedCount, weekFillCount, slotFilled, slotTombstone, stampRemovedSlot, slotOpenForProposal, proposedMealSlot, normalizeCookSteps, mealStateRank, healMealsBoughtFromTrips, slotTime
  };
  Object.assign(root, api);
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(globalThis);
