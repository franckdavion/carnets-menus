/* Favoris Courses partagés du foyer : table shopping_favorites, jamais shopping_items.
   Lecture cloud (repli user_state.dailyFav seulement si la table n'existe pas encore).
   Une fois la table active, dailyFav ne masque jamais la liste foyer.
   Écriture uniquement après ACK serveur. Hors ligne : pas de file. */
(function (root) {
  "use strict";
  const CACHE = "mz_shop_favs";
  const DEMO_SEED = [
    "Anti calcaire Lave linge", "Brioche", "Lait de vache", "Bananes", "Bonbons",
    "Jambon blanc", "Jambon cru", "Ail", "Croquettes chat", "Yaourts brebis",
    "Fromage blanc brebis", "Sauce soja salé", "Camembert", "Fromage", "Beurre salé",
    "Boite Mouchoirs", "Mir", "Huile de colza", "Pate spéculos", "Maizena",
    "Farine d’épeautre", "Cacao vanhouten"
  ];
  let rows = [];
  let tableReady = false;
  let loaded = false;
  let emojiColumn = false;

  function nk(s) {
    return String(s || "").trim().toLowerCase();
  }
  function urlIsolated() {
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("cm_demo_repas") === "1") return true;
      if (typeof location !== "undefined" && new URLSearchParams(location.search).get("demo") === "repas") return true;
      const m = typeof localStorage !== "undefined" ? localStorage.getItem("mz_mode") : "";
      if (m === "demo" || m === "\"demo\"") return true;
    } catch (e) {}
    return false;
  }
  function isolated() {
    try {
      if (urlIsolated()) return true;
      if (typeof root.mode === "string" && root.mode === "demo") return true;
      if (typeof root.repasDemoMode === "function" && root.repasDemoMode()) return true;
      const id = hid();
      if (id === "demo") return true;
    } catch (e) {}
    return false;
  }
  function names() {
    return rows.map(r => r.name).filter(Boolean);
  }
  function has(name) {
    const k = nk(name);
    return rows.some(r => r.name_key === k || nk(r.name) === k);
  }
  function cacheRead(house) {
    try {
      const o = JSON.parse(localStorage.getItem(CACHE) || "null");
      if (!o || (house && o.hid && o.hid !== house)) return [];
      if (Array.isArray(o.items) && o.items.length) {
        return o.items.map(r => ({
          name: r.name, name_key: r.name_key || nk(r.name), emoji: r.emoji || ""
        })).filter(r => r.name);
      }
      if (!Array.isArray(o.names)) return [];
      return o.names.map(n => ({ name: n, name_key: nk(n), emoji: "" }));
    } catch (e) { return []; }
  }
  function cacheWrite(house) {
    try {
      localStorage.setItem(CACHE, JSON.stringify({
        hid: house || "demo",
        names: names(),
        items: rows.map(r => ({ name: r.name, name_key: r.name_key || nk(r.name), emoji: r.emoji || "" }))
      }));
    } catch (e) {}
  }
  function seedDemo(house) {
    rows = DEMO_SEED.map(n => ({ name: n, name_key: nk(n), emoji: "" }));
    cacheWrite(house || "demo");
  }
  function fallbackFromCarnet() {
    try {
      if (typeof cj === "function" && typeof CK !== "undefined" && CK.ready) {
        const fav = cj("menu.dailyFav||[]");
        if (Array.isArray(fav) && fav.length) {
          return fav.map(n => ({ name: n, name_key: nk(n) }));
        }
      }
    } catch (e) {}
    return [];
  }
  function client() {
    return (typeof sb !== "undefined" && sb) || null;
  }
  function hid() {
    try { return (typeof S !== "undefined" && S.hh && S.hh.id) || null; } catch (e) { return null; }
  }
  function canWrite() {
    return !(typeof mzCloudFirst !== "undefined" && mzCloudFirst && !mzCloudFirst.canWriteMetier());
  }
  function missingTable(err) {
    const m = String((err && (err.message || err.code)) || "");
    return err && (err.code === "PGRST205" || err.code === "42P01" || /shopping_favorites|schema cache|does not exist/i.test(m));
  }
  function missingEmojiCol(err) {
    const m = String((err && (err.message || err.code || err.details)) || "");
    return err && (err.code === "PGRST204" || err.code === "42703" || /column.*emoji|emoji.*does not exist|schema cache/i.test(m));
  }
  function clipEmoji(em) {
    const t = String(em || "").trim();
    if (!t) return "";
    if (typeof TextEncoder !== "undefined" && new TextEncoder().encode(t).length > 64) return t.slice(0, 8);
    return t;
  }
  async function load() {
    const house = hid();
    if (isolated()) {
      const cached = cacheRead(house || "demo");
      rows = cached.length ? cached : [];
      if (!rows.length) seedDemo(house || "demo");
      tableReady = true;
      loaded = true;
      try { if (typeof S !== "undefined") S.shopFavs = names(); } catch (e) {}
      return names();
    }
    if (!house) return names();
    const db = client();
    if (!db) {
      rows = cacheRead(house);
      loaded = true;
      tableReady = false;
      return names();
    }
    let data = null, error = null;
    ({ data, error } = await db.from("shopping_favorites").select("id,name,name_key,emoji,updated_at").eq("household_id", house).order("name"));
    if (error && missingEmojiCol(error)) {
      emojiColumn = false;
      ({ data, error } = await db.from("shopping_favorites").select("id,name,name_key,updated_at").eq("household_id", house).order("name"));
    } else if (!error) emojiColumn = true;
    if (error) {
      tableReady = false;
      emojiColumn = false;
      const cached = cacheRead(house);
      const fb = fallbackFromCarnet();
      rows = cached.length ? cached : fb;
      loaded = true;
      return names();
    }
    tableReady = true;
    const cached = cacheRead(house);
    const cachedByKey = new Map(cached.map(r => [r.name_key || nk(r.name), r]));
    rows = (data || []).map(r => {
      const key = r.name_key || nk(r.name);
      const cloudEm = clipEmoji(r.emoji);
      const localEm = (cachedByKey.get(key) || {}).emoji || "";
      return {
        id: r.id, name: r.name, name_key: key,
        emoji: emojiColumn ? cloudEm : (cloudEm || localEm)
      };
    });
    cacheWrite(house);
    loaded = true;
    try { if (typeof S !== "undefined") S.shopFavs = names(); } catch (e) {}
    return names();
  }
  async function add(name) {
    const t = String(name || "").trim().slice(0, 80);
    if (!t) return { ok: false, message: "Nom vide" };
    if (!canWrite()) return (typeof mzCloudFirst !== "undefined" && mzCloudFirst) ? mzCloudFirst.refuse() : { ok: false, offline: true };
    if (has(t)) return { ok: true, applied: false, duplicate: true, names: names() };
    if (isolated()) {
      rows.push({ name: t, name_key: nk(t), emoji: "" });
      cacheWrite(hid() || "demo");
      try { if (typeof S !== "undefined") S.shopFavs = names(); } catch (e) {}
      return { ok: true, applied: true, names: names() };
    }
    const db = client(), house = hid();
    if (!db || !house) return { ok: false, message: "Connexion requise" };
    const { data, error } = await db.from("shopping_favorites").insert({
      household_id: house, name: t, name_key: nk(t)
    }).select("id,name,name_key").maybeSingle();
    if (error) {
      if (missingTable(error)) return { ok: false, code: "table_missing", message: "Table des favoris pas encore activée." };
      if (error.code === "23505") return load().then(() => ({ ok: true, duplicate: true, names: names() }));
      return { ok: false, message: error.message || "Favori non enregistré" };
    }
    if (data) rows.push({ id: data.id, name: data.name, name_key: data.name_key || nk(data.name) });
    cacheWrite(house);
    return { ok: true, applied: true, names: names() };
  }
  async function remove(name) {
    if (!canWrite()) return (typeof mzCloudFirst !== "undefined" && mzCloudFirst) ? mzCloudFirst.refuse() : { ok: false, offline: true };
    const db = client(), house = hid();
    if (isolated()) {
      const k = nk(name);
      rows = rows.filter(r => r.name_key !== k);
      cacheWrite(house || "demo");
      try { if (typeof S !== "undefined") S.shopFavs = names(); } catch (e) {}
      return { ok: true, applied: true, names: names() };
    }
    if (!db || !house) return { ok: false, message: "Connexion requise" };
    const k = nk(name);
    const { error } = await db.from("shopping_favorites").delete().eq("household_id", house).eq("name_key", k);
    if (error) {
      if (missingTable(error)) return { ok: false, code: "table_missing", message: "Table des favoris pas encore activée." };
      return { ok: false, message: error.message || "Favori non retiré" };
    }
    rows = rows.filter(r => r.name_key !== k);
    cacheWrite(house);
    return { ok: true, applied: true, names: names() };
  }
  async function toggle(name) {
    if (has(name)) return remove(name);
    return add(name);
  }
  function html() {
    const list = names();
    if (!list.length) {
      return `<div class="card" style="margin-top:12px"><strong>⭐ Favoris du foyer</strong><p class="muted small" style="margin:6px 0 0">Aucun pour l'instant. Ouvrez le catalogue et touchez ⭐. Ils ne remplissent pas la liste Courses.</p></div>`;
    }
    return `<div class="card mz-shop-favs" style="margin-top:12px"><div class="inline" style="justify-content:space-between"><strong>⭐ Favoris du foyer</strong><span class="muted small">${list.length}</span></div>
      <p class="muted small" style="margin:4px 0 8px">Partagés entre les membres. Touchez ★ pour retirer du catalogue, + pour ajouter à la liste Courses.</p>
      <div class="list">${list.map(t => `<div class="cx-item mz-fav-row"><span class="nm">${esc(emojiOf(t) || "")} ${esc(t)}</span><span class="mz-fav-acts"><button type="button" class="cx-have" data-act="cxFavStar" data-v="${esc(t)}" aria-pressed="true" aria-label="Retirer ${esc(t)} des favoris">★</button><button type="button" class="cx-have" data-act="catAdd" data-v="${esc(t)}" aria-label="Ajouter ${esc(t)} aux Courses">+</button></span></div>`).join("")}</div></div>`;
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", function (e) {
      const b = e.target && e.target.closest && e.target.closest("[data-act=cxFavStar]");
      if (!b) return;
      e.preventDefault();
      const t = b.getAttribute("data-v");
      toggle(t).then(function (r) {
        if (!r || r.ok === false) {
          try { if (typeof toast === "function") toast((r && r.message) || "Favori non enregistré"); } catch (err) {}
          return;
        }
        try {
          const sheet = document.getElementById("sheet");
          if (sheet && sheet.open && typeof catSheet === "function") {
            pending = true;
            catSheet(true);
          } else if (typeof render === "function") render();
        } catch (err) {}
      });
    });
  }

  async function setEmoji(name, emoji) {
    const k = nk(name);
    const em = clipEmoji(emoji);
    let row = rows.find(r => r.name_key === k || nk(r.name) === k);
    if (!row) return { ok: false, message: "Favori introuvable" };
    if (isolated()) {
      row.emoji = em;
      cacheWrite(hid() || "demo");
      return { ok: true, applied: true, emoji: em };
    }
    if (!canWrite()) return (typeof mzCloudFirst !== "undefined" && mzCloudFirst) ? mzCloudFirst.refuse() : { ok: false, offline: true };
    const db = client(), house = hid();
    if (!db || !house) {
      row.emoji = em;
      cacheWrite(house || "demo");
      return { ok: false, message: "Connexion requise", local: true };
    }
    if (!emojiColumn) {
      row.emoji = em;
      cacheWrite(house);
      return { ok: true, applied: false, pendingColumn: true, emoji: em };
    }
    const { data, error } = await db.from("shopping_favorites").update({
      emoji: em || null, updated_at: new Date().toISOString()
    }).eq("household_id", house).eq("name_key", k).select("id,name,name_key,emoji").maybeSingle();
    if (error) {
      if (missingEmojiCol(error)) {
        emojiColumn = false;
        row.emoji = em;
        cacheWrite(house);
        return { ok: true, applied: false, pendingColumn: true, emoji: em };
      }
      return { ok: false, message: error.message || "Icône non enregistrée" };
    }
    if (!data) return { ok: false, message: "Icône non confirmée dans le foyer" };
    row.emoji = clipEmoji(data.emoji);
    row.id = data.id || row.id;
    cacheWrite(house);
    return { ok: true, applied: true, emoji: row.emoji };
  }
  function emojiOf(name) {
    const k = nk(name);
    const row = rows.find(r => r.name_key === k || nk(r.name) === k);
    return (row && row.emoji) || "";
  }
  const api = { load, add, remove, toggle, names, has, html, setEmoji, emojiOf, isolated, tableReady: () => tableReady, loaded: () => loaded, emojiColumnReady: () => emojiColumn };
  root.mzShopFav = api;
  if (isolated()) {
    try { load(); } catch (e) {}
  }
  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
