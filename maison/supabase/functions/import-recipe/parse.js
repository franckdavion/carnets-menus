// Parseur d'import web : JSON-LD (Marmiton, 750g…) puis __NEXT_DATA__ (Jow).
// Aligné sur robot.mjs. Pas de robots.txt : trop de sites bloquent le robot cloud.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 CarnetDeMenus/1.0";
const MEAT = /(b(?:œ|oe)uf|veau|agneau|porc|lardon|jambon|saucisse|chorizo|bacon|poulet|dinde|canard|volaille|saumon|cabillaud|thon|crevette|poisson|colin|merlu|truite|sardine|maquereau|moule|steak)/i;
const GUESS = [
  [/(?:^|[^a-zà-ÿœ])(?:poulet|bœuf|boeuf|porc|veau|agneau|lardon|jambon|saumon|thon|cabillaud|poisson|crevette|saucisse|steak|dinde|canard)/i, "Boucherie & poisson"],
  [/(?:^|[^a-zà-ÿœ])(?:lait|crème|creme|beurre|fromage|gruyère|gruyere|emmental|parmesan|mozza|cheddar|yaourt|œuf|oeuf|pâte brisée|pâte feuilletée|feta|chèvre)/i, "Crémerie"],
  [/(?:^|[^a-zà-ÿœ])(?:pain|baguette|brioche|tortilla)/i, "Boulangerie"],
  [/(?:^|[^a-zà-ÿœ])(?:surgel|glace|petits pois surg)/i, "Surgelés"],
  [/(?:^|[^a-zà-ÿœ])(?:oignon|ail|tomate|carotte|courgette|poivron|pomme|salade|citron|champignon|épinard|epinard|brocoli|potiron|courge|avocat|poireau|herbe|persil|ciboulette|basilic|banane|fruit|légume|legume|aubergine|patate|navet|chou|potimarron|butternut|citrouille|endive|fenouil|radis|betterave|échalote|gingembre|haricots verts|petits pois frais|concombre|melon|fraise|framboise|orange|clémentine|mangue|kiwi|raisin|coriandre|menthe|thym|romarin|laurier|cébette|ciboule)/i, "Fruits & légumes"]
];
const NB = "(?![a-zà-ÿ])";
const UNIT_RE = [
  [new RegExp("^(?:kg|kilos?|kilogrammes?)\\.?" + NB, "i"), "kg"],
  [new RegExp("^(?:g|gr|grs|grammes?)\\.?" + NB, "i"), "g"],
  [new RegExp("^(?:ml|millilitres?)\\.?" + NB, "i"), "ml"],
  [new RegExp("^(?:cl|centilitres?)\\.?" + NB, "i"), "cl"],
  [new RegExp("^(?:dl|d(?:é|e)cilitres?)\\.?" + NB, "i"), "dl"],
  [new RegExp("^(?:l|litres?)\\.?" + NB, "i"), "l"],
  [new RegExp("^(?:cuill?(?:è|e)res?|cuill?\\.?|c\\.?)\\s*(?:à|a)[\\s.]*(?:soupe|s)\\.?" + NB, "i"), "c. à s."],
  [new RegExp("^(?:càs|cas|cs|tbsp)" + NB, "i"), "c. à s."],
  [new RegExp("^(?:cuill?(?:è|e)res?|cuill?\\.?|c\\.?)\\s*(?:à|a)[\\s.]*(?:caf(?:é|e)|c)\\.?" + NB, "i"), "c. à c."],
  [new RegExp("^(?:càc|cac|cc|tsp)" + NB, "i"), "c. à c."],
  [new RegExp("^pinc(?:é|e)es?" + NB, "i"), "pincée"],
  [new RegExp("^bottes?" + NB, "i"), "botte"],
  [new RegExp("^tranches?" + NB, "i"), "tranche"],
  [new RegExp("^bo(?:î|i)tes?" + NB, "i"), "boîte"],
  [new RegExp("^sachets?" + NB, "i"), "sachet"]
];
const FRAC = { "½": ".5", "¼": ".25", "¾": ".75", "⅓": ".33", "⅔": ".67", "⅛": ".125" };
const QTY = "(\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])";
const WORDNUM = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, douze: 12, demi: 0.5, "une demi": 0.5 };

function pnum(s) {
  s = String(s).replace(/[½¼¾⅓⅔⅛]/g, m => FRAC[m]).replace(",", ".").trim();
  let m;
  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + +m[2] / +m[3];
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return +m[1] / +m[2];
  if ((m = s.match(/^(\d+)\.(\d+)$/))) return parseFloat(s);
  if ((m = s.match(/^(\d+)(\.\d+)?$/))) return parseFloat(s);
  return NaN;
}
function cleanName(n) {
  return n.replace(/^\s*(de\s+|d['’]\s*|des\s+|du\s+)/i, "").replace(/\s+/g, " ").replace(/[.;,:]+$/, "").trim();
}
function unitAndName(rest) {
  rest = rest.trim();
  for (const [re, u] of UNIT_RE) {
    const m = rest.match(re);
    if (m) return { u, n: cleanName(rest.slice(m[0].length)) };
  }
  return { u: "pièce", n: cleanName(rest) };
}
function guessRayon(n) {
  const g = GUESS.find(([re]) => re.test(n));
  return g ? g[1] : "Épicerie";
}
function parseIng(line) {
  let l = String(line || "").replace(/^[\s•·\-–—*▪◦○●✓☐]+/, "").replace(/\s+/g, " ").trim();
  if (!l) return null;
  let m, q = 0, u = "pièce", n = l;
  if ((m = l.match(new RegExp("^" + QTY + "\\s*(.*)$")))) {
    q = pnum(m[1].replace(/\s+(?=[½¼¾⅓⅔⅛])/, ""));
    ({ u, n } = unitAndName(m[2]));
    if (isNaN(q)) q = 0;
  } else if ((m = l.match(/^(une demi|un|une|deux|trois|quatre|cinq|six|sept|huit|dix|douze|demi)\s+(.*)$/i))) {
    q = WORDNUM[m[1].toLowerCase()];
    ({ u, n } = unitAndName(m[2]));
  } else {
    n = cleanName(l);
  }
  if (u === "dl") { q = q * 10; u = "cl"; }
  n = n.replace(/\s*\((?:facultatif|optionnel)\)/i, "").trim();
  if (!n) return null;
  if (n.length > 1 && n.slice(1) !== n.slice(1).toUpperCase()) n = n.charAt(0).toLowerCase() + n.slice(1);
  return { q: Math.round(q * 100) / 100, u, n, r: guessRayon(n) };
}

function decode(t) {
  return String(t || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, " ").trim();
}
function findRecipe(node) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const x of node) { const r = findRecipe(x); if (r) return r; }
    return null;
  }
  const typ = node["@type"];
  if (typ === "Recipe" || (Array.isArray(typ) && typ.includes("Recipe"))) return node;
  for (const k of ["@graph", "mainEntity", "itemListElement"]) {
    const r = findRecipe(node[k]);
    if (r) return r;
  }
  return null;
}
function isoMinutes(v) {
  const m = String(v || "").match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return 0;
  return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
}
function yieldOf(y) {
  const s = Array.isArray(y) ? y.join(" ") : String(y || "");
  const m = s.match(/\d+/);
  return m ? +m[0] : 4;
}
function stepsFrom(ins) {
  const out = [];
  const walk = x => {
    if (!x) return;
    if (typeof x === "string") { const t = decode(x); if (t) out.push(t); return; }
    if (Array.isArray(x)) return x.forEach(walk);
    if (x.itemListElement) return walk(x.itemListElement);
    if (x.text || x.name) out.push(decode(x.text || x.name));
  };
  walk(ins);
  return out.filter(Boolean).map(s => s.replace(/^(?:(?:é|e)tape\s*)?\d+\s*[.):\-–]?\s*/i, ""));
}
function catOf(name, ings, minutes, cat) {
  const c = (Array.isArray(cat) ? cat.join(" ") : String(cat || "")).toLowerCase(), n = String(name || "").toLowerCase();
  if (/dessert|g(?:â|a)teau|tarte (?:aux|au) (?:pommes|poires|fraises|chocolat|citron)|cr(?:ê|e)pe|cookie|mousse au|clafoutis|crumble/.test(c + " " + n)) return "Dessert";
  if (/soupe|velout(?:é|e)|potage|bouillon|gaspacho/.test(c + " " + n)) return "Soupe";
  if (!MEAT.test(ings.join(" ") + " " + n)) return "Végé";
  if (minutes && minutes <= 30) return "Rapide";
  return "Plat";
}
function finish(x) {
  if (!x.name || !x.ingTexts.length) return null;
  const ing = x.ingTexts.map(parseIng).filter(Boolean);
  if (!ing.length) return null;
  return {
    name: x.name,
    cat: catOf(x.name, x.ingTexts, x.time, x.cat),
    time: Math.round(x.time || 0),
    serves: x.serves || 4,
    ing,
    steps: Array.isArray(x.steps) ? x.steps.join("\n") : String(x.steps || ""),
    source: x.url || "",
    image: typeof x.image === "string" ? x.image : ""
  };
}
function fromSchema(r, url) {
  const name = decode(r.name);
  const ingTexts = (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : Array.isArray(r.ingredients) ? r.ingredients : []).map(decode).filter(Boolean);
  const minutes = isoMinutes(r.totalTime) || (isoMinutes(r.prepTime) + isoMinutes(r.cookTime));
  const img = Array.isArray(r.image) ? r.image[0] : r.image;
  return finish({
    name, serves: yieldOf(r.recipeYield), time: minutes, ingTexts,
    steps: stepsFrom(r.recipeInstructions), cat: r.recipeCategory,
    image: typeof img === "object" && img ? img.url : img, url
  });
}
function fromNextData(html, url) {
  const m = html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let data; try { data = JSON.parse(m[1]); } catch { return null; }
  let found = null;
  const seen = new Set();
  const walk = o => {
    if (found || !o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (!Array.isArray(o) && (o.title || o.name) && Array.isArray(o.ingredients) && o.ingredients.length && (o.directions || o.steps || o.instructions)) { found = o; return; }
    for (const v of Object.values(o)) walk(v);
  };
  walk(data);
  if (!found) return null;
  const unitName = u => !u ? "" : typeof u === "string" ? u : (u.abbreviation || u.abbr || u.name || u.label || "");
  const ingTexts = found.ingredients.map(i => {
    if (typeof i === "string") return decode(i);
    const name = i.name || i.label || (i.ingredient && (i.ingredient.name || i.ingredient.label)) || "";
    const q = i.quantity ?? i.qty ?? i.amount ?? i.quantityPerCover ?? "";
    return decode([q, unitName(i.unit), name].filter(x => x !== "" && x != null).join(" "));
  }).filter(Boolean);
  const steps = stepsFrom((found.directions || found.steps || found.instructions || []).map(s => typeof s === "string" ? s : (s.label || s.text || s.description || s.name || "")));
  const serves = +(found.coversCount || found.covers || found.servings || found.yield || 0) || 4;
  const minutes = (+found.preparationTime || 0) + (+found.cookingTime || 0) + (+found.restingTime || 0) || +found.totalTime || 0;
  return finish({ name: decode(found.title || found.name), serves, time: minutes, ingTexts, steps, cat: "", image: found.imageUrl || found.image, url });
}

export function parseImportedHtml(html, url) {
  const blocks = [...String(html || "").matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(x => x[1]);
  for (const b of blocks) {
    let j; try { j = JSON.parse(b.trim()); } catch { continue; }
    const r = findRecipe(j);
    if (r) { const rec = fromSchema(r, url); if (rec) return rec; }
  }
  const nd = fromNextData(html, url);
  if (nd) return nd;
  throw new Error("Recette non reconnue sur cette page. Collez le texte de la recette.");
}

export async function importOne(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error("Adresse invalide");
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "fr-FR,fr;q=0.9" }, redirect: "follow" });
  if (!res.ok) throw new Error("La page a répondu " + res.status);
  return parseImportedHtml(await res.text(), url);
}

export { parseIng, catOf, fromNextData };