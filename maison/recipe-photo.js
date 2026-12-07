"use strict";
/* Photos de recettes depuis Maisonnée — interface locale, moteur Carnet (store + cloud). */

const MZ_CROP_W = 780, MZ_CROP_H = 520;
const MZ_PH_BAD = /\b(map|carte|plan|locator|location|localisation|situation|blason|armoiries|coat[ _]of[ _]arms|flag|drapeau|logo|icon|ic[oô]ne|diagram|sch[ée]ma|chart|graph|signature|portrait|panneau|sign|stamp|timbre|carton|poster|affiche|book|livre|page|scan|osm|relief|commune|village|church|[ée]glise|ch[aâ]teau|street|rue|gare|station|vache|cow|bull|cattle|ox|taureau|b[œo]euf[ _]?(de|du)?[ _]?(race|breed))\b|logo_|_logo|kfc|kentucky|bowles|camilla/i;
const MZ_PH_PLACE = /commune|ville|village|hameau|rivi[eè]re|fleuve|d[ée]partement|r[ée]gion|pays|personnalit|footballeur|joueur|homme politique|femme politique|chanteu|acteur|actrice|r[ée]alisat|film|album|chanson|groupe|entreprise|soci[ée]t[ée]|famille|genre|esp[eè]ce|race|navire|[ée]mission|s[ée]rie|roman|personnage/i;
let mzPhotoCtx = null;
let mzPhotoCrop = null;
let mzPhotoWebCands = [];
let mzPhotoWebReq = 0;
let mzPhotoWebMode = "google";

function mzPhotoEsc(s) { return typeof esc === "function" ? esc(s) : String(s || "").replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])); }

function mzPhotoRecipeId(slotK) {
  let id = "";
  if (CK && CK.ready) {
    try {
      id = cj(`(()=>{const s=W()[${JSON.stringify(slotK)}];return s&&s.id?s.id:""})()`);
    } catch (_) {}
  }
  if (id) return id;
  try {
    const x = (typeof weekSlots === "function" ? weekSlots(rWeek) : {})[slotK];
    const s = x && x.s;
    if (s && s.id) return s.id;
  } catch (_) {}
  return "";
}

function mzPhotoRecipeName(id, slotK) {
  if (CK && CK.ready) {
    try {
      const n = cj(`(()=>{const r=recipes[${JSON.stringify(id)}];return r&&r.name?r.name:""})()`);
      if (n) return n;
    } catch (_) {}
  }
  try {
    const x = slotK && (typeof weekSlots === "function" ? weekSlots(rWeek) : {})[slotK];
    if (x && x.name) return x.name;
  } catch (_) {}
  const b = typeof mzBookRecipe === "function" ? mzBookRecipe(id) : null;
  return (b && b.name) || "";
}

async function mzPhotoEvalAsync(code) {
  if (!CK.ready || !CK.frame) throw new Error("Carnet indisponible.");
  const p = CK.frame.contentWindow.eval(code);
  if (p && typeof p.then === "function") return await p;
  return p;
}

async function mzRecipePhotoSaveShared(id, dataUrl) {
  return mzPhotoEvalAsync(`(async()=>{
    if(typeof recipePhotoSaveShared!=="function") throw new Error("Moteur photo indisponible");
    return await recipePhotoSaveShared(${JSON.stringify(id)}, ${JSON.stringify(dataUrl)});
  })()`);
}

function mzPhotoPickOpen(slotK) {
  const id = mzPhotoRecipeId(slotK);
  if (!id) { toast("Recette introuvable."); return; }
  if (typeof carnetBoot === "function") carnetBoot();
  mzPhotoCtx = { slotK, recipeId: id, saving: false };
  rPushSheetBack(() => mealSlotSheet(slotK), "meal");
  const name = mzPhotoRecipeName(id, slotK);
  openMealSheet("Photo du plat", `
    <p class="muted small" style="margin-top:6px">${mzPhotoEsc(name)} — la photo sera partagée avec tout le foyer (Carnet et Maisonnée).</p>
    <div class="mz-photo-pick">
      <label class="btn primary mz-photo-file">📷 Choisir une image<input type="file" accept="image/*" class="mz-photo-file-in" hidden></label>
      <button type="button" class="btn" data-act="rPhotoWebBtn">🔎 Google Images &amp; Web</button>
      <button type="button" class="btn" data-act="rPhotoPasteBtn">📋 Coller depuis le presse-papiers</button>
      <p class="muted small" style="margin:10px 0 6px">Sur iPhone : restez appuyé dans le cadre ci-dessous, puis « Coller ».</p>
      <div class="mz-photo-paste paste-zone" id="mzPhotoPaste" contenteditable="true" role="textbox" aria-label="Coller l'image ici" inputmode="none">Restez appuyé ici → Coller</div>
      <p class="muted small" id="mzPhotoPickMsg" hidden></p>
    </div>
    <div class="sheet-sticky btns"><button type="button" class="btn block" data-act="rPhotoCancel">Annuler</button></div>`, { fullScreen: true });
  const paste = document.getElementById("mzPhotoPaste");
  if (paste) {
    paste.addEventListener("paste", mzPhotoOnPaste, { once: false });
    paste.addEventListener("beforeinput", e => { if (e.inputType !== "insertFromPaste") e.preventDefault(); });
  }
}

function mzPhotoPickMsg(t) {
  const el = document.getElementById("mzPhotoPickMsg");
  if (!el) return;
  el.textContent = t || "";
  el.hidden = !t;
}

function mzPhotoWebMsg(t) {
  const el = document.getElementById("mzPhotoWebMsg");
  if (!el) return;
  el.textContent = t || "";
  el.hidden = !t;
}

function mzPhotoPhApi() {
  return typeof carnetPhotos !== "undefined" ? carnetPhotos : null;
}

function mzPhotoPhQueries(name) {
  const P = mzPhotoPhApi();
  if (P && P.searchQueries) return P.searchQueries(name);
  return [String(name || "").trim()].filter(Boolean);
}

function mzPhotoPhRank(name, list) {
  const P = mzPhotoPhApi();
  if (!P || !P.rank) return list || [];
  return P.rank(name, list || [], "picker");
}

async function mzPhotoFindWebLocal(recipeName, max) {
  const name = String(recipeName || "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const out = [];
  const seen = new Set();
  const add = x => { if (x && x.u && !seen.has(x.u)) { seen.add(x.u); out.push(x); } };
  const qs = mzPhotoPhQueries(name);
  const head = name.split(/,| & | et | aux | au | à la | à l'| sauce /i)[0].trim();
  const want = max || 16;
  for (const t of [...new Set([name, head])]) {
    try {
      const x = await fetch("https://fr.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(t.replace(/ /g, "_")));
      if (x.ok) {
        const d = await x.json();
        if (d && d.type === "standard" && d.thumbnail && d.thumbnail.source && !MZ_PH_PLACE.test(d.description || "") && !MZ_PH_BAD.test((d.title || "") + " " + (d.description || "") + " " + d.thumbnail.source)) {
          const o = d.originalimage || {};
          add({
            u: o.source && o.width && o.width <= 1600 ? o.source : (o.width > 640 ? d.thumbnail.source.replace(/\/\d+px-/, "/640px-") : d.thumbnail.source),
            page: d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page,
            src: "Wikipédia",
            title: d.title || "",
            desc: d.description || "",
            extract: d.extract || ""
          });
        }
      }
    } catch (_) {}
  }
  for (const q of qs) {
    if (out.length >= 12) break;
    try {
      const x = await fetch("https://fr.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=0&gsrlimit=8&prop=pageimages|description|extracts&exintro=1&explaintext=1&piprop=thumbnail&pithumbsize=640&gsrsearch=" + encodeURIComponent(q));
      if (x.ok) {
        const d = await x.json();
        const pages = Object.values((d.query || {}).pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
        for (const pg of pages) {
          const blob = (pg.title || "") + " " + (pg.description || "") + " " + (pg.extract || "") + " " + ((pg.thumbnail || {}).source || "");
          if (pg.thumbnail && pg.thumbnail.source && !MZ_PH_PLACE.test(pg.description || "") && !MZ_PH_BAD.test(blob)) {
            add({ u: pg.thumbnail.source, page: "https://fr.wikipedia.org/wiki/" + encodeURIComponent((pg.title || "").replace(/ /g, "_")), src: "Wikipédia", title: pg.title || "", desc: pg.description || "", extract: pg.extract || "" });
          }
        }
      }
    } catch (_) {}
  }
  for (const q of qs) {
    if (out.length >= 16) break;
    try {
      const x = await fetch("https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=" + want + "&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640&gsrsearch=" + encodeURIComponent(q + " filetype:bitmap"));
      if (!x.ok) continue;
      const d = await x.json();
      const pages = Object.values((d.query || {}).pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
      for (const pg of pages) {
        const ii = (pg.imageinfo || [])[0];
        if (!ii || !ii.thumburl || /\.(svg|gif|tiff?|pdf|djvu)$/i.test(pg.title || "")) continue;
        const meta = ii.extmetadata || {};
        const cap = (meta.ImageDescription && meta.ImageDescription.value) || "";
        const obj = (meta.ObjectName && meta.ObjectName.value) || "";
        const blob = (pg.title || "") + " " + cap + " " + obj + " " + ii.thumburl;
        if (!MZ_PH_BAD.test(blob)) add({ u: ii.thumburl, page: ii.descriptionurl, src: "Wikimedia Commons", title: pg.title || "", desc: cap, extract: obj });
      }
    } catch (_) {}
  }
  if (out.length < want) {
    for (const q of qs.slice(0, 2)) {
      try {
        const x = await fetch("https://api.openverse.org/v1/images/?page_size=16&mature=false&q=" + encodeURIComponent(q || name));
        if (x.ok) {
          const d = await x.json();
          for (const it of d.results || []) {
            const tags = (it.tags || []).map(t => t.name || "").join(" ");
            if (MZ_PH_BAD.test((it.title || "") + " " + tags)) continue;
            const u = it.url && /\.(jpe?g|png|webp)(\?|$)/i.test(it.url) ? it.url : it.thumbnail;
            if (u) add({ u, page: it.foreign_landing_url || it.url, src: it.source ? ("Openverse · " + it.source) : "Openverse", title: it.title || "", desc: tags });
          }
        }
      } catch (_) {}
    }
  }
  return mzPhotoPhRank(name, out).slice(0, want);
}

async function mzPhotoFindWeb(recipeName, max) {
  if (CK && CK.ready) {
    try {
      const list = await mzPhotoEvalAsync(`(async()=>{if(typeof findPhotos!=="function")return[];return await findPhotos({name:${JSON.stringify(String(recipeName||"").trim())}},${max || 16});})()`);
      if (Array.isArray(list) && list.length) return list;
    } catch (_) {}
  }
  return mzPhotoFindWebLocal(recipeName, max);
}

function mzPhotoWebRender() {
  const grid = document.getElementById("mzPhotoWebGrid");
  if (!grid) return;
  grid.innerHTML = mzPhotoWebCands.map((x, i) => `
    <button type="button" class="mz-photo-web-item" data-act="rPhotoWebPick" data-i="${i}" aria-label="${mzPhotoEsc(x.title || x.src || "Photo " + (i + 1))}">
      <img src="${mzPhotoEsc(x.u)}" alt="" loading="lazy" decoding="async">
      <span class="muted small mz-photo-web-cap">${mzPhotoEsc(x.src || "")}</span>
    </button>`).join("");
  grid.querySelectorAll("img").forEach(img => {
    img.addEventListener("error", () => { img.closest(".mz-photo-web-item")?.remove(); }, { once: true });
  });
}

async function mzPhotoWebSearch(q, first) {
  if (!mzPhotoCtx) return;
  q = String(q != null ? q : "").trim();
  if (!q) { mzPhotoWebMsg("Indiquez un plat à rechercher."); return; }
  const req = ++mzPhotoWebReq;
  mzPhotoWebMsg("Recherche de photos…");
  const grid = document.getElementById("mzPhotoWebGrid");
  if (grid) grid.innerHTML = "";
  let list = [];
  try {
    list = await mzPhotoFindWeb(q, 16);
  } catch (_) {
    if (req !== mzPhotoWebReq) return;
    mzPhotoWebMsg("Recherche impossible (réseau ou service indisponible). Réessayez.");
    return;
  }
  if (req !== mzPhotoWebReq) return;
  mzPhotoWebCands = list || [];
  mzPhotoWebRender();
  if (!mzPhotoWebCands.length) {
    mzPhotoWebMsg(first ? "Aucune image pertinente pour ce plat : précisez la recherche (ingrédient + « recette »)." : "Aucun résultat : essayez d'autres mots.");
    return;
  }
  mzPhotoWebMsg("Touchez une image. Après recadrage, elle sera enregistrée pour tout le foyer (comme une photo prise par vous).");
}

function mzPhotoWebQuery() {
  const el = document.getElementById("mzPhotoWebQ");
  return String(el && el.value || "").trim();
}

function mzPhotoWebGoogleHref(q) {
  q = String(q || "").trim();
  if (!q) q = "plat";
  return "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(q + " recette");
}

function mzPhotoWebSyncGoogle() {
  const a = document.getElementById("mzPhotoWebGoogleLink");
  if (a) a.href = mzPhotoWebGoogleHref(mzPhotoWebQuery());
}

function mzPhotoWebSetMode(mode) {
  mzPhotoWebMode = mode === "libres" ? "libres" : "google";
  document.querySelectorAll("[data-act='rPhotoWebMode']").forEach(el => {
    el.setAttribute("aria-pressed", String(el.dataset.v === mzPhotoWebMode));
  });
  const g = document.getElementById("mzPhotoWebGoogle");
  const l = document.getElementById("mzPhotoWebLibres");
  if (g) g.hidden = mzPhotoWebMode !== "google";
  if (l) l.hidden = mzPhotoWebMode !== "libres";
  if (mzPhotoWebMode === "libres") {
    const q = mzPhotoWebQuery() || mzPhotoRecipeName(mzPhotoCtx && mzPhotoCtx.recipeId, mzPhotoCtx && mzPhotoCtx.slotK);
    if (!mzPhotoWebCands.length) mzPhotoWebSearch(q, true);
  } else {
    mzPhotoWebSyncGoogle();
    mzPhotoWebMsg("Ouvrez Google Images, choisissez une photo, puis revenez ici pour la coller ou l'importer.");
  }
}

function mzPhotoWebOpen() {
  if (!mzPhotoCtx) return;
  const name = mzPhotoRecipeName(mzPhotoCtx.recipeId, mzPhotoCtx.slotK);
  rPushSheetBack(() => mzPhotoPickOpen(mzPhotoCtx.slotK), "pick");
  const q = name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const gHref = mzPhotoWebGoogleHref(q);
  openMealSheet("Chercher une photo", `
    <p class="muted small" style="margin-top:6px">L'image finale sera recadrée puis enregistrée pour tout le foyer (même mécanisme que vos photos actuelles).</p>
    <div class="chips mz-photo-web-tabs" role="tablist" style="margin:10px 0 6px">
      <button type="button" class="chip" data-act="rPhotoWebMode" data-v="google" aria-pressed="true">Google Images</button>
      <button type="button" class="chip" data-act="rPhotoWebMode" data-v="libres" aria-pressed="false">Banques libres</button>
    </div>
    <div id="mzPhotoWebGoogle">
      <p class="muted small" style="margin:0 0 10px">Google n'autorise pas l'affichage de ses vignettes dans une autre application : pas de grille intégrée sans leur API payante côté serveur. Le parcours fiable reste d'ouvrir Google Images, puis de revenir dans cette feuille.</p>
      <div class="field">
        <label class="label" for="mzPhotoWebQ">Recherche</label>
        <input type="search" id="mzPhotoWebQ" class="search" value="${mzPhotoEsc(q)}" enterkeyhint="search" autocomplete="off" placeholder="Nom du plat…">
      </div>
      <a class="btn primary block mz-photo-google-go" id="mzPhotoWebGoogleLink" href="${mzPhotoEsc(gHref)}" target="_blank" rel="noopener noreferrer" style="margin:10px 0">🔎 Ouvrir Google Images</a>
      <p class="muted small" style="margin:0 0 8px"><strong>Sur iPhone</strong> : touchez une vignette → ouvrez en grand → <strong>Enregistrer l'image</strong> (ou restez appuyé → <strong>Copier</strong>). Revenez à Maisonnée (ne fermez pas l'app).</p>
      <label class="btn block mz-photo-file" style="margin:6px 0">🖼️ Choisir dans mes photos<input type="file" accept="image/*" class="mz-photo-file-in" hidden></label>
      <button type="button" class="btn block" data-act="rPhotoPasteBtn" style="margin:6px 0">📋 Coller depuis le presse-papiers</button>
      <p class="muted small" style="margin:10px 0 6px">Ou restez appuyé dans le cadre, puis « Coller » :</p>
      <div class="mz-photo-paste paste-zone" id="mzPhotoWebPaste" contenteditable="true" role="textbox" aria-label="Coller l'image ici" inputmode="none">Restez appuyé ici → Coller</div>
      <div class="field" style="margin-top:12px">
        <span class="label">Lien direct d'une image (https)</span>
        <div class="extra-form" style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="mzPhotoWebUrl" type="url" class="search" placeholder="https://…" inputmode="url" autocomplete="off" autocapitalize="off" style="flex:1;min-width:0">
          <button type="button" class="btn" data-act="rPhotoWebUrlOk">Utiliser</button>
        </div>
      </div>
    </div>
  <div id="mzPhotoWebLibres" hidden>
    <p class="muted small" style="margin:0 0 8px">Wikipédia, Wikimedia Commons et Openverse — illustrations libres, sélectionnables ici.</p>
    <button type="button" class="btn block" data-act="rPhotoWebSearch" style="margin-bottom:8px">Relancer la recherche (banques libres)</button>
    <div class="mz-photo-web-grid" id="mzPhotoWebGrid" role="list"></div>
  </div>
    <p class="muted small" id="mzPhotoWebMsg" style="margin:12px 0 4px" hidden></p>
    <div class="sheet-sticky btns">
      <button type="button" class="btn block" data-act="rPhotoWebBack">← Retour</button>
    </div>`, { fullScreen: true });
  mzPhotoWebCands = [];
  const qIn = document.getElementById("mzPhotoWebQ");
  if (qIn) qIn.addEventListener("input", () => mzPhotoWebSyncGoogle());
  const wp = document.getElementById("mzPhotoWebPaste");
  if (wp) {
    wp.addEventListener("paste", mzPhotoOnPaste, { once: false });
    wp.addEventListener("beforeinput", e => { if (e.inputType !== "insertFromPaste") e.preventDefault(); });
  }
  mzPhotoWebSetMode("google");
}

async function mzPhotoWebUrlOk() {
  if (!mzPhotoCtx) return;
  const inp = document.getElementById("mzPhotoWebUrl");
  let u = String(inp && inp.value || "").trim();
  if (!u) { mzPhotoWebMsg("Collez l'adresse https:// de l'image."); return; }
  u = u.replace(/^http:/, "https:");
  if (!/^https:\/\//.test(u)) { mzPhotoWebMsg("Seules les adresses https:// sont acceptées."); return; }
  const ok = await mzPhotoUsePastedSrc(u);
  if (!ok) mzPhotoWebMsg("Cette image n'a pas pu être chargée (droits ou restriction du site). Enregistrez-la dans Photos, ou essayez une banque libre.");
}

async function mzPhotoWebPick(i) {
  if (!mzPhotoCtx) return;
  const c = mzPhotoWebCands[+i];
  if (!c || !c.u) { toast("Image introuvable."); return; }
  mzPhotoPickMsg("");
  const ok = await mzPhotoUsePastedSrc(c.u);
  if (!ok) mzPhotoWebMsg("Cette image ne peut pas être chargée ici (restriction du site). Essayez une autre vignette, ou enregistrez-la dans Photos puis « Choisir une image ».");
}

function mzPhotoLoadImg(src, cors) {
  return new Promise((ok, ko) => {
    const i = new Image();
    if (cors) i.crossOrigin = "anonymous";
    i.onload = () => ok(i);
    i.onerror = () => ko(new Error("Image illisible"));
    i.src = src;
  });
}

async function mzPhotoFromFile(file) {
  if (!file || !mzPhotoCtx) return;
  const url = URL.createObjectURL(file);
  try { await mzPhotoOpenCrop(url, true); }
  catch (_) { toast("Cette image n'a pas pu être lue."); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}

async function mzPhotoFromDataUrl(dataUrl) {
  if (!dataUrl || !mzPhotoCtx) return;
  try { await mzPhotoOpenCrop(dataUrl, false); }
  catch (_) { toast("Cette image n'a pas pu être lue."); }
}

async function mzPhotoUsePastedSrc(src) {
  if (!src || !mzPhotoCtx) return false;
  if (/^(data:image|blob:)/.test(src)) {
    try {
      const bl = await (await fetch(src)).blob();
      if (bl.size && /^image\//.test(bl.type || "image/jpeg")) {
        await mzPhotoFromFile(new File([bl], "photo", { type: bl.type || "image/jpeg" }));
        return true;
      }
    } catch (_) {}
    return false;
  }
  if (/^https?:\/\//.test(src)) {
    try {
      const img = await mzPhotoLoadImg(src.replace(/^http:/, "https:"), true);
      const t = document.createElement("canvas");
      t.width = 2; t.height = 2;
      t.getContext("2d").drawImage(img, 0, 0, 2, 2);
      t.toDataURL();
      await mzPhotoOpenCrop(img.src, false);
      return true;
    } catch (_) {
      toast("Ce site bloque le recadrage ici : enregistrez l'image dans Photos, puis « Choisir une image ».");
      return false;
    }
  }
  return false;
}

async function mzPhotoOnPaste(e) {
  if (!mzPhotoCtx) return;
  const dt = e.clipboardData;
  const f = [...(dt && dt.files || [])].find(x => !x.type || x.type.startsWith("image/"))
    || [...(dt && dt.items || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean)[0];
  const html = dt && dt.getData("text/html") || "";
  const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  const t = String((dt && (dt.getData("text/uri-list") || dt.getData("text/plain"))) || "").trim().split(/\s+/)[0] || "";
  const src = m ? m[1].replace(/&amp;/g, "&") : (/^(https?:\/\/|data:image)\S+$/.test(t) ? t : "");
  if (f) { e.preventDefault(); await mzPhotoFromFile(f.type ? f : new File([f], "photo", { type: "image/jpeg" })); return; }
  if (src) { e.preventDefault(); const ok = await mzPhotoUsePastedSrc(src); if (!ok) mzPhotoPickMsg("Collage non reconnu. Essayez « Choisir une image »."); return; }
  const zone = e.currentTarget;
  zone.textContent = "";
  setTimeout(async () => {
    const img = zone.querySelector("img");
    const ok = img && await mzPhotoUsePastedSrc(img.currentSrc || img.src);
    if (!ok) mzPhotoPickMsg("Collage non reconnu. Enregistrez l'image dans Photos puis choisissez-la.");
  }, 150);
}

async function mzPhotoPasteClipboard() {
  if (!mzPhotoCtx) return;
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const ty = it.types.find(t => t.startsWith("image/"));
        if (ty) {
          const blob = await it.getType(ty);
          await mzPhotoFromFile(new File([blob], "photo", { type: ty }));
          return;
        }
        if (it.types.includes("text/plain")) {
          const text = (await (await it.getType("text/plain")).text()).trim();
          if (/^https?:\/\//.test(text)) { await mzPhotoUsePastedSrc(text); return; }
        }
      }
    } else if (navigator.clipboard && navigator.clipboard.readText) {
      const text = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\//.test(text)) { await mzPhotoUsePastedSrc(text); return; }
    }
    mzPhotoPickMsg("Rien à coller automatiquement : restez appuyé dans le cadre ou choisissez un fichier.");
    const z = document.getElementById("mzPhotoPaste");
    if (z) z.focus();
  } catch (_) {
    mzPhotoPickMsg("Collez manuellement dans le cadre (appui long → Coller).");
    const z = document.getElementById("mzPhotoPaste");
    if (z) z.focus();
  }
}

function mzPhotoCropDims() {
  const r = mzPhotoCrop.rot % 2;
  const iw = r ? mzPhotoCrop.img.height : mzPhotoCrop.img.width;
  const ih = r ? mzPhotoCrop.img.width : mzPhotoCrop.img.height;
  return { iw, ih };
}

function mzPhotoClampCrop(W, H) {
  const { iw, ih } = mzPhotoCropDims();
  const b = mzPhotoCrop.fit === "cover" ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
  const s = b * mzPhotoCrop.z;
  const lx = Math.abs(iw * s - W) / 2 / W, ly = Math.abs(ih * s - H) / 2 / H;
  mzPhotoCrop.ox = Math.max(-lx, Math.min(lx, mzPhotoCrop.ox));
  mzPhotoCrop.oy = Math.max(-ly, Math.min(ly, mzPhotoCrop.oy));
  return s;
}

function mzPhotoPaintCrop(cv, W, H) {
  const c = cv.getContext("2d");
  const s = mzPhotoClampCrop(W, H);
  c.fillStyle = "#EEEAE0";
  c.fillRect(0, 0, W, H);
  c.save();
  c.translate(W / 2 + mzPhotoCrop.ox * W, H / 2 + mzPhotoCrop.oy * H);
  c.rotate(mzPhotoCrop.rot * Math.PI / 2);
  c.imageSmoothingQuality = "high";
  c.drawImage(mzPhotoCrop.img, -mzPhotoCrop.img.width * s / 2, -mzPhotoCrop.img.height * s / 2, mzPhotoCrop.img.width * s, mzPhotoCrop.img.height * s);
  c.restore();
}

function mzPhotoDrawCrop() {
  if (!mzPhotoCrop) return;
  const st = document.getElementById("mzPhotoCropStage");
  const cv = document.getElementById("mzPhotoCropCv");
  const zoom = document.getElementById("mzPhotoCropZoom");
  if (!st || !cv) return;
  const d = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(st.clientWidth * d) || 600;
  const H = Math.round(W * 2 / 3);
  cv.width = W; cv.height = H;
  mzPhotoPaintCrop(cv, W, H);
  const cover = document.getElementById("mzPhotoCropCover");
  const contain = document.getElementById("mzPhotoCropContain");
  if (cover) cover.setAttribute("aria-pressed", mzPhotoCrop.fit === "cover");
  if (contain) contain.setAttribute("aria-pressed", mzPhotoCrop.fit === "contain");
  if (zoom) zoom.value = String(mzPhotoCrop.z);
}

async function mzPhotoOpenCrop(src, revokeObject) {
  if (!mzPhotoCtx) return;
  let img;
  if (/^https?:/.test(src)) {
    try {
      img = await mzPhotoLoadImg(src, true);
      const t = document.createElement("canvas");
      t.width = t.height = 2;
      t.getContext("2d").drawImage(img, 0, 0, 2, 2);
      t.toDataURL();
    } catch (_) {
      toast("Image inaccessible pour recadrage (enregistrez-la dans Photos puis réessayez).");
      return;
    }
  } else img = await mzPhotoLoadImg(src, false);
  mzPhotoCrop = { img, src, revokeObject, z: 1, ox: 0, oy: 0, rot: 0, fit: "contain" };
  rPushSheetBack(() => mzPhotoPickOpen(mzPhotoCtx.slotK), "pick");
  openMealSheet("Recadrer la photo", `
    <p class="muted small" style="margin:0 0 10px">Glissez pour placer le plat, zoomez. Validez pour enregistrer sur le carnet commun.</p>
    <div class="mz-photo-crop-stage" id="mzPhotoCropStage"><canvas id="mzPhotoCropCv"></canvas></div>
    <div class="crop-zoom"><span aria-hidden="true">➖</span><input type="range" id="mzPhotoCropZoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom"><span aria-hidden="true">➕</span></div>
    <div class="crop-btns">
      <button type="button" class="btn" data-act="rPhotoCropFit" data-v="cover" id="mzPhotoCropCover">Remplir le cadre</button>
      <button type="button" class="btn" data-act="rPhotoCropFit" data-v="contain" id="mzPhotoCropContain">Photo entière</button>
      <button type="button" class="btn" data-act="rPhotoCropRot">↻ Pivoter</button>
      <button type="button" class="btn" data-act="rPhotoCropReset">Recommencer</button>
    </div>
    <p class="muted small" id="mzPhotoSaveMsg" hidden></p>
    <div class="sheet-sticky btns">
      <button type="button" class="btn primary block" data-act="rPhotoCropOk" id="mzPhotoCropOk">Enregistrer la photo</button>
      <button type="button" class="btn block" data-act="rPhotoCropCancel">Annuler</button>
    </div>`, { fullScreen: true });
  requestAnimationFrame(() => {
    mzPhotoBindCropGestures();
    mzPhotoDrawCrop();
  });
}

function mzPhotoBindCropGestures() {
  const st = document.getElementById("mzPhotoCropStage");
  const zoom = document.getElementById("mzPhotoCropZoom");
  if (!st || st._mzCropBound) return;
  st._mzCropBound = true;
  const pts = new Map();
  let last = null;
  const dist = () => { const p = [...pts.values()]; return p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0; };
  st.addEventListener("pointerdown", e => {
    if (!mzPhotoCrop) return;
    st.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last = { d: dist(), x: e.clientX, y: e.clientY };
  });
  st.addEventListener("pointermove", e => {
    if (!mzPhotoCrop || !pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size > 1) {
      const d = dist();
      if (last && last.d) {
        mzPhotoCrop.z = Math.max(1, Math.min(4, mzPhotoCrop.z * d / last.d));
        const zin = document.getElementById("mzPhotoCropZoom");
        if (zin) zin.value = String(mzPhotoCrop.z);
      }
      last = { d };
    } else {
      const W = st.clientWidth, H = st.clientHeight;
      mzPhotoCrop.ox += (e.clientX - prev.x) / W;
      mzPhotoCrop.oy += (e.clientY - prev.y) / H;
    }
    mzPhotoDrawCrop();
  });
  const up = e => { pts.delete(e.pointerId); last = { d: dist() }; };
  st.addEventListener("pointerup", up);
  st.addEventListener("pointercancel", up);
  if (zoom) zoom.addEventListener("input", () => { if (!mzPhotoCrop) return; mzPhotoCrop.z = Number(zoom.value) || 1; mzPhotoDrawCrop(); });
}

async function mzPhotoCropConfirm() {
  if (!mzPhotoCrop || !mzPhotoCtx || mzPhotoCtx.saving) return;
  const btn = document.getElementById("mzPhotoCropOk");
  const msg = document.getElementById("mzPhotoSaveMsg");
  const cv = document.createElement("canvas");
  cv.width = MZ_CROP_W; cv.height = MZ_CROP_H;
  mzPhotoPaintCrop(cv, MZ_CROP_W, MZ_CROP_H);
  let data;
  try { data = cv.toDataURL("image/jpeg", 0.78); }
  catch (_) { toast("Cette photo ne peut pas être exportée."); return; }
  mzPhotoCtx.saving = true;
  if (btn) { btn.disabled = true; btn.textContent = "Enregistrement…"; }
  if (msg) { msg.hidden = false; msg.textContent = "Envoi vers le carnet commun…"; }
  try {
    const res = await mzRecipePhotoSaveShared(mzPhotoCtx.recipeId, data);
    if (!res || !res.ok) throw new Error((res && res.message) || "Photo non confirmée.");
    mzPhotoCrop = null;
    if (typeof S !== "undefined") S.recipes = null;
    toast(res.otherSyncPending
      ? "Photo enregistrée pour tout le foyer. D'autres modifications se synchronisent encore."
      : "Photo enregistrée pour tout le foyer.");
    mealSlotSheet(mzPhotoCtx.slotK);
    if (typeof softRender === "function") softRender();
  } catch (e) {
    console.warn("mzPhotoCropConfirm", e);
    if (msg) msg.textContent = (e && e.message) || "Échec de l'enregistrement. L'ancienne photo reste affichée tant que le serveur n'a pas confirmé.";
    toast((e && e.message) || "Photo non enregistrée.");
    if (btn) { btn.disabled = false; btn.textContent = "Réessayer l'enregistrement"; }
  } finally {
    if (mzPhotoCtx) mzPhotoCtx.saving = false;
  }
}

function mzPhotoCropCancel() {
  mzPhotoCrop = null;
  if (rHandleSheetBack()) return;
  if (mzPhotoCtx) mealSlotSheet(mzPhotoCtx.slotK);
}

document.addEventListener("change", e => {
  const inp = e.target.closest(".mz-photo-file-in");
  if (!inp || !inp.files || !inp.files[0]) return;
  mzPhotoFromFile(inp.files[0]);
  inp.value = "";
});

document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "rPhotoWebBtn") { e.stopPropagation(); mzPhotoWebOpen(); return; }
  if (act === "rPhotoWebMode") { e.stopPropagation(); mzPhotoWebSetMode(b.dataset.v); return; }
  if (act === "rPhotoWebUrlOk") { e.stopPropagation(); e.preventDefault(); mzPhotoWebUrlOk(); return; }
  if (act === "rPhotoWebSearch") { e.stopPropagation(); e.preventDefault(); mzPhotoWebSearch(mzPhotoWebQuery(), false); return; }
  if (act === "rPhotoWebBack") { e.stopPropagation(); if (typeof rHandleSheetBack === "function") rHandleSheetBack(); return; }
  if (act === "rPhotoWebPick") { e.stopPropagation(); mzPhotoWebPick(b.dataset.i); return; }
  if (act === "rPhotoPasteBtn") { e.stopPropagation(); mzPhotoPasteClipboard(); return; }
  if (act === "rPhotoCancel") {
    e.stopPropagation();
    mzPhotoCtx = null;
    mzPhotoCrop = null;
    if (typeof rHandleSheetBack === "function") rHandleSheetBack();
    return;
  }
  if (act === "rPhotoCropCancel") { e.stopPropagation(); mzPhotoCropCancel(); return; }
  if (act === "rPhotoCropOk") { e.stopPropagation(); e.preventDefault(); mzPhotoCropConfirm(); return; }
  if (act === "rPhotoCropFit" && mzPhotoCrop) { mzPhotoCrop.fit = b.dataset.v === "cover" ? "cover" : "contain"; mzPhotoDrawCrop(); e.stopPropagation(); return; }
  if (act === "rPhotoCropRot" && mzPhotoCrop) { mzPhotoCrop.rot = (mzPhotoCrop.rot + 1) % 4; mzPhotoDrawCrop(); e.stopPropagation(); return; }
  if (act === "rPhotoCropReset" && mzPhotoCrop) { mzPhotoCrop.z = 1; mzPhotoCrop.ox = 0; mzPhotoCrop.oy = 0; mzPhotoCrop.rot = 0; mzPhotoDrawCrop(); e.stopPropagation(); return; }
});

window.mzPhotoPickOpen = mzPhotoPickOpen;