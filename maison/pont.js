"use strict";
/* Pont Carnet de menus ⇄ Maisonnée.
   Chargé par la page du Carnet, après son propre script. Quand le compte connecté a relié son Carnet
   à un foyer Maisonnée (households.carnet_user), il synchronise dans les deux sens :
   - les repas, de la semaine passée à 4 semaines devant ;
   - la liste de courses : articles calculés par le Carnet (repas validés), articles ajoutés à la main, coches.
   Il ajoute aussi un bouton « Maisonnée » en haut du Carnet pour revenir dans l'autre appli.
   Invariants courses : (1) extra présent dans le carnet → jamais retiré du carnet par le pont ;
   (2) pas de delete côté DB ingrédients si recettes non chargées ou liste carnet partielle (carnetLooksEmpty) ;
   (3) pas de delete pendant une fenêtre d'édition locale (saveMenu) ;
   (4) E3 : menu.extras n'écrit plus shopping_items — ajouts/modifs manuels = ledger/RPC uniquement ;
   (5) E4.1 : projection unidirectionnelle shopping_items → menu.extras (compat anciens clients) ;
       jamais extras → shopping_items (E3) ; extrasGone / tombstones bloquent toute projection ;
   (6) avec registre RPC : une suppression locale ou cloud prime — jamais réinjecter un manuel retiré ;
   (7) E3/E4 : mzShopNow ne seed plus depuis menu.extras (anti-boucle / anti-réinjection). */
(() => {
  const P = { cloudOk: false, busy: false, again: false, timer: null, skip: false, userEdit: false, editUntil: 0, me: null, meFor: "", map: null, mapAt: 0, hid: null };
  const localEdit = () => P.userEdit || Date.now() < P.editUntil;
  function finishRestoreHold() {
    try { return Number(localStorage.getItem("cx_finish_restore_until") || 0) > Date.now(); } catch (e) { return false; }
  }
  /* Clé norm(name) — alignée sur extraForget / extrasGone, pas sur carnet: */
  function manualExtraSuppressed(k) {
    if (!k) return false;
    const xKey = "x:" + k;
    /* Le registre compare les dates (article rajouté après son retrait) : il décide seul quand il est là. */
    if (typeof cmShopTombstoned === "function") return cmShopTombstoned(xKey) || (typeof cmShopRemoved === "function" && cmShopRemoved(xKey));
    try {
      const gone = menu.extrasGone;
      if (gone && Number(gone[k]) > 0) return true;
    } catch (e) {}
    try {
      const sg = menu.shopGone;
      if (sg && Number(sg[xKey]) > 0) return true;
    } catch (e) {}
    if (typeof cmShopTombstoned === "function" && cmShopTombstoned(xKey)) return true;
    if (typeof cmShopRemoved === "function" && cmShopRemoved(xKey)) return true;
    return false;
  }
  const recipesReady = () => typeof recipes !== "undefined" && Object.keys(recipes || {}).length > 0;
  // only after this copy has received the shared carnet once: a copy still showing what it had in memory
  // (phone just reopened, new device) must not send its old week to Maisonnée
  const ready = () => typeof cloud !== "undefined" && typeof cloudOn === "function" && cloudOn() && typeof menu !== "undefined" && P.cloudOk;

  /* ---------- button back to Maisonnée ---------- */
  function addBackButton() {
    const host = document.querySelector("header.top .top-r") || document.querySelector("header.top");
    if (!host || document.getElementById("mzBack")) return;
    const a = document.createElement("a");
    a.id = "mzBack"; a.href = "maison/"; a.textContent = "🏠 Maisonnée";
    a.setAttribute("aria-label", "Revenir dans Maisonnée");
    a.style.cssText = "display:inline-flex;align-items:center;gap:4px;padding:6px 12px;border-radius:999px;border:1px solid currentColor;font-size:14px;font-weight:700;text-decoration:none;color:inherit;white-space:nowrap;opacity:.9";
    try {
      if (new URLSearchParams(location.search).get("depuis") === "maisonnee") {
        a.textContent = "← Maisonnée";
        a.style.background = "var(--accent,#2F8FA6)";
        a.style.color = "#fff";
        a.style.borderColor = "transparent";
        a.style.opacity = "1";
      }
    } catch (_) {}
    a.addEventListener("click", ev => {
      ev.preventDefault();
      try { location.assign(new URL("maison/", location.href).href); }
      catch (_) { location.assign("maison/"); }
    });
    host.insertBefore(a, host.firstChild);
  }

  /* ---------- recipe ids: Carnet key (legacy id or "c-<uuid>") ⇄ Supabase uuid ---------- */
  async function loadMap(sb) {
    if (P.map && Date.now() - P.mapAt < 10 * 60e3) return;
    const k2u = {}, u2k = {};
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("recipes").select("id,legacy_id").range(from, from + 999);
      if (error || !data) break;
      for (const r of data) { const k = r.legacy_id || "c-" + r.id; k2u[k] = r.id; u2k[r.id] = k; }
      if (data.length < 1000) break;
    }
    P.map = { k2u, u2k }; P.mapAt = Date.now();
  }
  const uuidToKey = u => (P.map && P.map.u2k[u]) || "c-" + u;
  const keyToUuid = k => (P.map && P.map.k2u[k]) || (k.startsWith("c-") ? k.slice(2) : null);
  const AISLES = [...(typeof window !== "undefined" && window.MAISON_SHOP_AISLES || ["Fruits & légumes", "Boulangerie", "Boucherie & poisson", "Crémerie", "Épicerie", "Surgelés", "Boissons", "Hygiène & maison", "Divers"])];
  const aisleOf = r => AISLES.includes(r) ? r : "Divers";
  const carnetMealSig = sl => {
    if (!sl || sl.__removed) return "";
    if (sl.id && typeof recipes !== "undefined" && recipes[sl.id]) return "R:" + sl.id;
    const lab = (typeof slotDishName === "function" ? slotDishName(sl) : "") || sl.label || "";
    return lab ? "T:" + lab : "";
  };
  const slotHasPlan = sl => !!(sl && !sl.__removed && (sl.left || sl.note || sl.id || sl.label));

  /* ---------- the sync ---------- */
  async function pontSync() {
    if (!ready()) return;
    if (typeof cmDiagOutboundSuspended === "function" && cmDiagOutboundSuspended()) return;
    if (P.busy) { P.again = true; return; }
    P.busy = true;
    try {
      const sb = cloud.sb, uid = cloud.user.id;
      const { data: hs, error: he } = await sb.from("households").select("id,carnet_user").eq("carnet_user", cloud.owner || uid).limit(1);
      if (he || !hs || !hs.length) { P.hid = null; return; }
      const hid = P.hid = hs[0].id;
      await loadMap(sb);
      const start = addDays(mondayOf(new Date()), -7), from = ymd(start), to = ymd(addDays(new Date(), 27));
      const [ml, sh] = await Promise.all([
        sb.from("meals").select("*").eq("household_id", hid).gte("day", from).lte("day", to),
        sb.from("shopping_items").select("*").eq("household_id", hid)
      ]);
      if (ml.error || sh.error) throw ml.error || sh.error;
      if (typeof cmShopNoteServerRows === "function") cmShopNoteServerRows(sh.data || []);

      if (!P.me || P.meFor !== uid) {
        let me = null;
        try { if (window.parent && window.parent !== window && window.parent.S && window.parent.S.me) me = window.parent.S.me; } catch (e) {}
        if (!me) { const { data: mm } = await sb.from("household_members").select("id").eq("household_id", hid).eq("user_id", uid).maybeSingle(); me = mm && mm.id; }
        if (me) { P.me = me; P.meFor = uid; }
      }
      const before = JSON.stringify([menu.weeks, menu.extras, menu.checked, menu.mzBase]);
      const base = menu.mzBase && menu.mzBase.hid === hid ? JSON.parse(JSON.stringify(menu.mzBase)) : { hid, meals: {}, extras: {}, checked: {} };
      const ops = [], authored = [], now = new Date().toISOString();
      const shopRpc = typeof cmCommitShop === "function";
      const shopInsert = row => {
        if (shopRpc) return;
      };
      let pulled = 0;
      const previewShopOnly = typeof cmPreviewAbShopOnly === "function" && cmPreviewAbShopOnly();

      /* 1. meals: each side's change goes to the other; if both changed, the Carnet (open now) wins */
      const M = {};
      for (const m of ml.data) M[m.day + "|" + m.slot] = m;
      if (!previewShopOnly) {
      // a meal saved in Maisonnée by name (recipe not in the common book) is the same Carnet recipe when the name matches
      const byName = {};
      for (const [id, r] of Object.entries(recipes)) if (r && r.name && !byName[norm(r.name)]) byName[norm(r.name)] = id;
      for (let d = new Date(start); ymd(d) <= to; d = addDays(d, 1)) {
        const day = ymd(d), wk = ymd(mondayOf(d)), dn = DAYS[(d.getDay() + 6) % 7];
        for (const [slot] of MEALS) {
          const k = day + "|" + slot, sk = slotKey(dn, slot), sl = ((menu.weeks || {})[wk] || {})[sk];
          const cSig = typeof MzMeals !== "undefined" ? MzMeals.slotSig(sl, recipes, norm) : carnetMealSig(sl);
          const mm = M[k];
          let mSig = "";
          if (mm && mm.recipe_id) mSig = "R:" + uuidToKey(mm.recipe_id);
          else if (mm && mm.label) {
            const lab = String(mm.label);
            if (lab.startsWith("Restes · ")) mSig = "L:" + lab.slice(9).trim();
            else if (sl && sl.note && norm(sl.note) === norm(lab)) mSig = "N:" + sl.note.trim();
            else if (sl && sl.left && norm(sl.left) === norm(lab.replace(/^Restes ·\s*/i, ""))) mSig = "L:" + sl.left.trim();
            else {
              const n = norm(lab);
              mSig = sl && recipes[sl.id] && norm(recipes[sl.id].name) === n ? "R:" + sl.id : byName[n] ? "R:" + byName[n] : "N:" + lab.trim();
            }
          }
          const b = base.meals[k];
          let cNew = cSig, mNew = mSig;
          const wkObj = (menu.weeks || {})[wk] || {};
          const wkFill = typeof weekFillCount === "function" ? weekFillCount(wkObj) : Object.keys(wkObj).filter(x => !String(x).startsWith("__")).length;
          const wkRemoved = Object.values(wkObj).filter(s => s && s.__removed).length;
          if (!cSig && mSig && localEdit()) { cNew = ""; mNew = ""; }
          else if (!cSig && mSig && wkFill === 0 && wkRemoved === 0) { cNew = mSig; mNew = mSig; }
          else if (!b) { if (cSig && cSig !== mSig) mNew = cSig; else if (!cSig && mSig && !(sl && sl.__removed)) cNew = mSig; }
          else if (cSig !== b.c) {
            if (cSig) mNew = cSig;
            else if (sl && sl.__removed) mNew = "";
            else mNew = mSig || (b && b.m) || "";
          }
          else if (mSig !== b.m) cNew = mSig ? mSig : (localEdit() ? "" : cSig);
          if (cSig && mSig && cSig !== mSig) {
            const cT = typeof slotTime === "function" ? slotTime(sl) : Number(sl && (sl.edAt || sl.stAt)) || 0;
            const mT = mm && mm.updated_at ? Date.parse(mm.updated_at) : 0;
            const nM = mSig.startsWith("N:") || mSig.startsWith("L:");
            const nC = cSig.startsWith("N:") || cSig.startsWith("L:");
            if (mT > cT) { cNew = mSig; mNew = mSig; }
            else if (cT > mT) { cNew = cSig; mNew = cSig; }
            else if (nM && !nC) { cNew = mSig; mNew = mSig; }
            else if (nC && !nM) { cNew = cSig; mNew = cSig; }
          }
          if (sl && sl.__removed) {
            const mealT = mm && mm.updated_at ? Date.parse(mm.updated_at) : 0;
            const rm = Number(sl.rmAt) || 0;
            if (mSig && mealT > rm) { cNew = mSig; mNew = mSig; }
            else { cNew = ""; mNew = ""; }
          }
          if (mNew !== mSig) {
            if (!mNew) {
              if (mm && sl && sl.__removed) {
                await sb.from("meals").update({ drop_ok: true }).eq("id", mm.id);
                ops.push(sb.from("meals").delete().eq("id", mm.id));
              }
            }
            else {
              let row;
              if (typeof MzMeals !== "undefined" && /^(R:|N:|L:)/.test(mNew)) {
                row = MzMeals.rowFromSig(mNew, hid, day, slot, keyToUuid, recipes, now);
              } else if (mNew.startsWith("R:")) {
                const key = mNew.slice(2), ru = keyToUuid(key);
                const lab = ru ? "" : (recipes[key] ? recipes[key].name : (sl && sl.label) || (mm && mm.label) || "");
                row = { household_id: hid, day, slot, recipe_id: ru || null, label: lab, updated_at: now };
              } else if (mNew.startsWith("T:")) {
                row = { household_id: hid, day, slot, recipe_id: null, label: mNew.slice(2), updated_at: now };
              }
              if (row) ops.push(sb.from("meals").upsert(row, { onConflict: "household_id,day,slot" }));
            }
          }
          if (cNew !== cSig) {
            if (!cNew && slotHasPlan(sl) && !(sl && sl.__removed) && !localEdit()) cNew = cSig;
          }
          if (cNew !== cSig) {
            menu.weeks = menu.weeks || {};
            if (!menu.weeks[wk]) menu.weeks[wk] = {};
            if (!cNew) { if (!(sl && sl.__removed) && !slotHasPlan(sl)) delete menu.weeks[wk][sk]; }
            else if (cNew.startsWith("N:")) {
              const at = mm && mm.updated_at ? Date.parse(mm.updated_at) : Date.now();
              menu.weeks[wk][sk] = Object.assign({}, sl || {}, { note: cNew.slice(2), keep: true, edAt: at });
              ["id", "left", "__removed", "rmAt"].forEach(f => delete menu.weeks[wk][sk][f]);
            }
            else if (cNew.startsWith("L:")) {
              const at = mm && mm.updated_at ? Date.parse(mm.updated_at) : Date.now();
              menu.weeks[wk][sk] = Object.assign({}, sl || {}, { left: cNew.slice(2), keep: true, edAt: at });
              ["id", "note", "__removed", "rmAt"].forEach(f => delete menu.weeks[wk][sk][f]);
            }
            else if (cNew.startsWith("R:")) {
              const key = cNew.slice(2), lab = (mm && mm.label) || (sl && sl.label) || "";
              const nice = (recipes[key] && recipes[key].name) || (lab && lab !== key ? lab : "");
              if (recipes[key]) menu.weeks[wk][sk] = Object.assign({}, sl && sl.id === key ? sl : {}, { id: key, label: nice, n: (sl && sl.n) || menu.people || 4, lock: !!(sl && sl.lock) });
              else menu.weeks[wk][sk] = Object.assign({}, sl || {}, { id: key, label: nice, n: (sl && sl.n) || menu.people || 4 });
              ["__removed", "rmAt", "note", "left"].forEach(f => delete menu.weeks[wk][sk][f]);
            } else if (cNew.startsWith("T:")) {
              const lab = cNew.slice(2);
              menu.weeks[wk][sk] = Object.assign({}, sl || {}, { label: lab, n: (sl && sl.n) || menu.people || 4 });
              if (sl && sl.id) menu.weeks[wk][sk].id = sl.id;
            } else cNew = cSig;
            if (cNew !== cSig) pulled++;
          }
          base.meals[k] = { c: cNew, m: mNew };
        }
      }
      for (const k of Object.keys(base.meals)) if (k.slice(0, 10) < from) delete base.meals[k];
      }

      /* 2. shopping list */
      const items = typeof shopping === "function" ? shopping(true) : [];
      const C = {}; for (const i of items) C[i.key] = i;
      const rowsC = {}, rowsX = {};
      P.lastShopRows = Array.isArray(sh.data) ? sh.data.slice() : [];
      for (const r of sh.data) {
        const src = r.source || "";
        if (src.startsWith("carnet:")) { const key = src.slice(7); if (rowsC[key]) { if (!shopRpc && !finishRestoreHold()) ops.push(sb.from("shopping_items").delete().eq("id", r.id)); } else rowsC[key] = r; }
        else if (!src.startsWith("menu:")) { const key = norm(r.name); if (rowsX[key]) { if (!shopRpc && !finishRestoreHold()) ops.push(sb.from("shopping_items").delete().eq("id", r.id)); } else rowsX[key] = r; }
      }
      // 2a. ingredients of the validated meals: the Carnet decides the list, ticks go both ways
      for (const [key, i] of Object.entries(C)) {
        const r = rowsC[key], cDone = !!(menu.checked || {})[key], b = base.checked[key];
        let done = cDone;
        if (r) {
          const mDone = !!r.done;
          if (!localEdit() && b !== undefined && cDone === b && mDone !== b) {
            done = mDone; menu.checked = Object.assign({}, menu.checked);
            if (done) {
              menu.checked[key] = true;
              (menu.checkedQty||(menu.checkedQty={}))[key] = i.q;
            } else {
              delete menu.checked[key];
              if(menu.checkedQty)delete menu.checkedQty[key];
            }
            pulled++;
          }           else if (!(typeof LS !== "undefined" && Date.now() < (LS.get("cm_shop_edit", 0) || 0)) && !cDone && mDone
            && !(typeof cmShopRemoved === "function" && cmShopRemoved("carnet:" + key))) {
            done = true;
            menu.checked = Object.assign({}, menu.checked, { [key]: true });
            (menu.checkedQty||(menu.checkedQty={}))[key] = i.q;
          }
          const want = { name: i.n, qty: fmt(i.q, i.u) || "", aisle: aisleOf(i.r), done };
          if (!shopRpc && (r.name !== want.name || r.qty !== want.qty || r.aisle !== want.aisle || !!r.done !== done)) ops.push(sb.from("shopping_items").update(want).eq("id", r.id));
        } else shopInsert({ household_id: hid, name: i.n, qty: fmt(i.q, i.u) || "", aisle: aisleOf(i.r), done: cDone, source: "carnet:" + key });
        base.checked[key] = done;
      }
      // Ne pas vider la base si le Carnet n'a calculé qu'une poignée d'ingrédients (iframe/recettes pas prêts).
      const cN = Object.keys(C).length, rN = Object.keys(rowsC).length;
      const shopIncomplete = !items.complete || items.blocked || items.recipesPending || items.calculated === false;
      const carnetLooksEmpty = !recipesReady() || (cN < 8 && rN >= 12 && cN < rN * 0.35);
      for (const [key, r] of Object.entries(rowsC)) if (!C[key]) {
        const carnetKey = "carnet:" + key;
        const carnetRemoved = typeof cmShopRemoved === "function" && cmShopRemoved(carnetKey);
        if (carnetRemoved) {
          if (shopRpc && typeof cmNoteShop === "function") {
            cmNoteShop(carnetKey, r, Object.assign({}, r, { removed: true, source: carnetKey }), ["removed"]);
          } else if (!shopRpc) ops.push(sb.from("shopping_items").delete().eq("id", r.id));
          delete base.checked[key];
          continue;
        }
        if (localEdit() || carnetLooksEmpty || shopIncomplete || finishRestoreHold()) continue;
        if (!shopRpc) ops.push(sb.from("shopping_items").delete().eq("id", r.id)); delete base.checked[key];
      }
      // 2b. manuels : SoT = shopping_items. menu.extras = projection compat E4.1 (lecture anciens clients).
      if (typeof cmHonorExtrasGone === "function") cmHonorExtrasGone((menu && menu.extrasGone) || {});
      if (typeof cmHonorShopGone === "function") cmHonorShopGone((menu && menu.shopGone) || {});
      let ex = (menu.extras || []).slice(), exChanged = false;
      const CE = {}; for (const x of ex) if (x && x.t) CE[norm(x.t)] = x;
      for (const k of new Set([...Object.keys(CE), ...Object.keys(rowsX), ...Object.keys(base.extras)])) {
        const c = CE[k], r = rowsX[k], inB = Object.prototype.hasOwnProperty.call(base.extras, k), b = base.extras[k];
        if (c && r) {
          const cD = !!c.done, mD = !!r.done; let done = cD;
          /* Hors édition locale : shopping_items gagne (projection compat) ; jamais d'update DB depuis extras si shopRpc. */
          if (!localEdit() && mD !== cD) {
            done = mD;
            ex = ex.map(x => x === c ? Object.assign({}, x, { t: r.name || c.t, done: mD }) : x);
            exChanged = true;
            pulled++;
          } else if (!localEdit() && inB && cD === b && mD !== b) {
            done = mD;
            ex = ex.map(x => x === c ? Object.assign({}, x, { done: mD }) : x);
            exChanged = true;
            pulled++;
          } else if (cD !== mD && !shopRpc) ops.push(sb.from("shopping_items").update({ done: cD }).eq("id", r.id));
          base.extras[k] = done;
        } else if (c) {
          if (!r) {
            /* E3 : ne jamais réinjecter menu.extras → shopping_items (shopInsert / ledger). */
            if (manualExtraSuppressed(k) || (typeof cmShopRemoved === "function" && cmShopRemoved("x:" + k))) {
              ex = ex.filter(x => norm(x.t) !== k);
              exChanged = true;
              pulled++;
              delete base.extras[k];
            } else if (typeof cmShopOpen === "function" && cmShopOpen("x:" + k) && !cmShopRemoved("x:" + k)) {
              base.extras[k] = !!c.done;
            } else {
              /* Ancien client / orphelin local : conserver sans write DB. */
              base.extras[k] = !!c.done;
            }
          }
        } else if (r) {
          const xKey = "x:" + k;
          if (typeof cmShopOpen === "function" && cmShopOpen(xKey) && !cmShopRemoved(xKey)) {
            base.extras[k] = !!r.done;
            continue;
          }
          if (manualExtraSuppressed(k) || (typeof cmShopRemoved === "function" && cmShopRemoved(xKey))) {
            if (shopRpc && typeof cmNoteShop === "function") {
              cmNoteShop(xKey, r, Object.assign({}, r, { name: r.name, source: "x", removed: true }), ["removed"]);
            } else if (!shopRpc) ops.push(sb.from("shopping_items").delete().eq("id", r.id));
            delete base.extras[k];
          } else if (localEdit()) {
            base.extras[k] = !!r.done;
          } else {
            /* E4.1 : projection unidirectionnelle shopping_items → menu.extras (anciens clients).
               Conditions : pas tombstoné, pas d'écriture retour (mzShopNow / shopInsert E3). */
            const wantDone = !!r.done;
            const wantName = r.name || k;
            const existing = ex.find(x => x && norm(x.t) === k);
            if (!existing) {
              ex.push({ t: wantName, done: wantDone });
              exChanged = true;
              pulled++;
            } else if (!!existing.done !== wantDone || String(existing.t) !== String(wantName)) {
              ex = ex.map(x => (x && norm(x.t) === k) ? Object.assign({}, x, { t: wantName, done: wantDone }) : x);
              exChanged = true;
              pulled++;
            }
            base.extras[k] = wantDone;
          }
        } else delete base.extras[k];
      }
      if (exChanged) menu.extras = ex;
      let shopDaysPruned = false;
      if (!localEdit() && Array.isArray(menu.shopDays) && menu.shopDays.length) {
        const cut = ymd(addDays(new Date(), -2));
        const sd = menu.shopDays, vd = menu.shopViewDays;
        const ns = sd.filter(k => k >= cut), nv = Array.isArray(vd) ? vd.filter(k => k >= cut) : vd;
        if (ns.length < sd.length || (Array.isArray(vd) && nv.length < vd.length)) {
          if (ns.length) menu.shopDays = ns;
          if (Array.isArray(vd) && nv.length) menu.shopViewDays = nv;
          shopDaysPruned = true;
        }
      }

      if (!finishRestoreHold() && shopRpc && typeof mzShopNow === "function" && typeof cmNoteShopDiff === "function" && typeof cmCommitShop === "function") {
        const now = mzShopNow();
        const trusted = shopProjectionTrusted(now);
        if (trusted) {
          const sent = await shopSnapWithoutMissing(sb, cloud.owner || uid, P.shopSnap, now, P.lastShopRows);
          cmNoteShopDiff(sent, now, {
            keepCarnet: !shopProjectionTrusted(P.shopSnap),
            allowCarnetRemove: shopProjectionTrusted(P.shopSnap)
          });
          const shopRes = await cmCommitShop(sb, hid);
          if (!shopRes || !shopRes.ok) console.warn("Pont projection commit", shopRes && shopRes.message);
          else P.shopSnap = now;
        }
      }
      if (authored.length && authored.length <= 15 && P.me) for (const row of authored) row.added_by = P.me;
      const res = await Promise.all(ops);
      const bad = res.find(r => r && r.error);
      if (bad) throw bad.error;
      menu.mzBase = base;
      if (shopDaysPruned || JSON.stringify([menu.weeks, menu.extras, menu.checked, menu.mzBase]) !== before) {
        P.skip = true; saveMenu();
        if (typeof render === "function") render();
        if (pulled && typeof toast === "function") toast("🏠 Mis à jour depuis Maisonnée");
      }
    } catch (e) { console.warn("Pont Maisonnée :", e); }
    finally { P.busy = false; P.userEdit = false; if (P.again) { P.again = false; soon(1500); } }
  }
  function soon(ms) { clearTimeout(P.timer); P.timer = setTimeout(pontSync, ms); }

  /* Catalogue / « En plus » : the household list is shopping_items. Write immediately so a later
     cloud merge of user_state cannot drop a product that never reached the DB. */
  /* Une ligne calculée mais absente de la liste partagée (envoi manqué une fois) doit repartir : on la retire du
     « déjà envoyé ». Seulement si le serveur est d'accord sur les repas en courses, pour ne jamais faire revenir un repas retiré ailleurs.
     Les retraits volontaires (✕, vider la liste) restent protégés par cmNoteShopDiff. */
  function shopMealsOnList(m) {
    const out = [];
    for (const [wk, slots] of Object.entries((m && m.weeks) || {})) {
      for (const [k, s] of Object.entries(slots || {})) {
        if (!s || s.__removed || !(s.lock || s.mealState === "En courses")) continue;
        const day = ymd(addDays(parseYmd(wk), Math.max(0, DAYS.indexOf(String(k).split("|")[0]))));
        if (day < ymd(new Date())) continue;
        out.push([wk, k, s.id || "", s.entree || "", s.dessert || "", s.n || "", [].concat(s.noIng || []).sort()]);
      }
    }
    return JSON.stringify(out.sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)));
  }
  /* Ce qui est déjà acheté (ou couvert) doit aussi concorder : sinon un téléphone en retard ferait revenir des achats. */
  function shopCovered(m) {
    const today = ymd(new Date());
    return JSON.stringify(Object.entries((m && m.bought) || {}).filter(([, b]) => b && b.until >= today)
      .map(([k, b]) => [k, Number(b.q) || 0]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }
  async function shopSnapWithoutMissing(sb, uid, snap, now, rows) {
    const onServer = k => (rows || []).some(r => { const s = String((r && r.source) || ""); return s === k || s.startsWith(k + "#"); });
    const missing = new Set((now || []).map(i => String((i && i.k) || ""))
      .filter(k => k.startsWith("carnet:") && !(menu.checked || {})[k.slice(7)] && !onServer(k)));
    if (!missing.size || !Array.isArray(snap)) return snap || [];
    const { data, error } = await sb.from("user_state").select("menu").eq("user_id", uid).maybeSingle();
    const remote = data && data.menu && data.menu.menu;
    if (error || !remote || remote.shopHold || shopMealsOnList(remote) !== shopMealsOnList(menu) || shopCovered(remote) !== shopCovered(menu)) return snap;
    const ticked = remote.checked || {};
    return snap.filter(i => { const k = String((i && i.k) || ""); return !missing.has(k) || ticked[k.slice(7)]; });
  }
  function shopProjectionTrusted(list) {
    return !!(list && list.complete && list.calculated && !list.blocked && !list.recipesPending);
  }
  function mzShopManualServerRows() {
    const seen = new Set(), out = [];
    const add = r => {
      if (!r || !r.name) return;
      const src = String(r.source || "x");
      if (src.startsWith("carnet:") || src.startsWith("menu:")) return;
      const k = "x:" + norm(r.name);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({
        k, name: r.name, qty: r.qty || "", unit: r.unit || "",
        done: !!r.done,
        aisle: r.aisle || (typeof shopResolveAisle === "function" ? shopResolveAisle(r.name, "Divers") : "Divers"),
        source: src === "x" || src.startsWith("x:") ? "x" : "x",
        have_until: r.have_until == null ? null : r.have_until,
        removed: false
      });
    };
    try {
      const p = window.parent && window.parent !== window ? window.parent : null;
      if (p && p.S) {
        const rows = Array.isArray(p.S._shopServer) ? p.S._shopServer : (Array.isArray(p.S.shop) ? p.S.shop : []);
        rows.forEach(add);
      }
    } catch (e) {}
    if (Array.isArray(P.lastShopRows)) P.lastShopRows.forEach(add);
    return out;
  }
  function mzShopNow() {
    /* Projection complète (shopping(true)) : les ingrédients isHave restent dans le snapshot
       même s'ils sont masqués à l'écran. shopHold / mz_shop_hold : voir shoppingHoldReason. */
    const items = [];
    let calculated = false, complete = false, blocked = false, reason = "", recipesPending = false;
    try {
      if (typeof shopping !== "function") {
        items.calculated = false;
        items.complete = false;
        items.blocked = true;
        items.blockReason = "not_ready";
        return items;
      }
      const list = shopping(true);
      calculated = list && list.calculated !== false;
      complete = !!(list && list.complete);
      blocked = !!(list && list.blocked);
      reason = (list && list.blockReason) || "";
      recipesPending = !!(list && list.recipesPending);
      items.weeksState = (list && list.weeksState) || "";
      items.daysState = (list && list.daysState) || "";
      if (complete && calculated && !blocked) {
        let live = [];
        try {
          if (window.parent && window.parent !== window && window.parent.S && Array.isArray(window.parent.S.shop)) live = window.parent.S.shop;
        } catch (e) {}
        if (!live.length && Array.isArray(P.lastShopRows)) live = P.lastShopRows;
        const rowOf = (source) => live.find(r => r && String(r.source || "") === source) || null;
        const doneOf = (source) => !!(rowOf(source) && rowOf(source).done);
        const haveOf = (source) => {
          const row = rowOf(source);
          if (!row || row.have_until == null) return null;
          return row.have_until;
        };
        for (const i of list) {
          if (!i || !i.key) continue;
          const source = "carnet:" + i.key;
          items.push({
            k: source,
            name: (menu.shopNameOverrides && menu.shopNameOverrides[i.key]) || i.n || "",
            qty: typeof fmt === "function" ? (fmt(i.q, i.u) || "") : String(i.q || ""),
            unit: i.u || "",
            done: doneOf(source),
            aisle: (typeof shopResolveAisle === "function" ? shopResolveAisle(i.n, i.r) : i.r) || "",
            source,
            have_until: haveOf(source),
            removed: false
          });
        }
      }
    } catch (e) { calculated = false; complete = false; blocked = true; reason = "error"; }
    /* E3 : manuels = shopping_items / parent S.shop uniquement.
       menu.extras n'alimente plus la projection (évite réinjection d'articles retirés). */
    const keys = new Set();
    for (const row of mzShopManualServerRows()) {
      if (!row || !row.k || keys.has(row.k)) continue;
      if (manualExtraSuppressed(norm(row.name)) || (typeof cmShopRemoved === "function" && cmShopRemoved(row.k))) continue;
      keys.add(row.k);
      items.push(row);
    }
    items.calculated = calculated;
    items.complete = complete;
    items.blocked = blocked;
    items.blockReason = reason;
    items.recipesPending = recipesPending;
    return items;
  }
  let shopCommitFlight = null;
  async function cmFlushShopIfPending() {
    if (shopCommitFlight) return shopCommitFlight;
    const run = (async () => {
      if (typeof cloud === "undefined" || !cloud.sb || !cloud.user || typeof menu === "undefined") {
        return { ok: true, skipped: true, reason: "no_cloud" };
      }
      if (typeof cmHasShopPending === "function" && !cmHasShopPending()) {
        return { ok: true, skipped: true, empty: true };
      }
      try {
        const sb = cloud.sb, uid = cloud.user.id;
        let hid = P.hid;
        if (!hid) {
          const { data: hs } = await sb.from("households").select("id").eq("carnet_user", cloud.owner || uid).limit(1);
          if (!hs || !hs.length) return { ok: true, skipped: true, reason: "no_hhid" };
          hid = P.hid = hs[0].id;
        }
        if (typeof cmHonorExtrasGone === "function") cmHonorExtrasGone((menu && menu.extrasGone) || {});
      if (typeof cmHonorShopGone === "function") cmHonorShopGone((menu && menu.shopGone) || {});
        if (typeof cmCommitShop !== "function") {
          console.warn("cmFlushShopIfPending", "Registre indisponible");
          return { ok: false, message: "Registre indisponible" };
        }
        const shopRes = await cmCommitShop(sb, hid);
        if (!shopRes || !shopRes.ok) console.warn("cmFlushShopIfPending", shopRes && shopRes.message);
        return shopRes || { ok: false };
      } catch (e) {
        console.warn("cmFlushShopIfPending", e);
        return { ok: false, message: (e && e.message) || "flush" };
      }
    })();
    shopCommitFlight = run;
    try {
      return await run;
    } finally {
      if (shopCommitFlight === run) shopCommitFlight = null;
    }
  }
  window.cmFlushShopIfPending = cmFlushShopIfPending;

  async function extrasFlush() {
    return cmFlushShopIfPending();
  }

  async function householdFinishShop() {
    P.userEdit = true;
    P.editUntil = Date.now() + 90e3;
    if (typeof cmFlushShopIfPending === "function") {
      const shopRes = await cmFlushShopIfPending();
      if (!shopRes || !shopRes.ok) console.warn("Pont householdFinishShop", shopRes && shopRes.message);
      soon(400);
      return shopRes;
    }
    soon(400);
    return { ok: true, skipped: true };
  }
  window.householdFinishShop = householdFinishShop;

  let pushT = null;
  async function mealsPushFromCarnet() {
    if (typeof cmPreviewAbShopOnly === "function" && cmPreviewAbShopOnly()) {
      return { ok: true, skipped: true, reason: "preview_shop_only" };
    }
    if (!ready() || typeof MzMeals === "undefined") return { ok: true, skipped: true };
    try {
      const sb = cloud.sb, uid = cloud.user.id;
      const { data: hs } = await sb.from("households").select("id,carnet_user").eq("carnet_user", cloud.owner || uid).limit(1);
      if (!hs || !hs.length) return { ok: true, skipped: true };
      await MzMeals.projectMeals(sb, hs[0].id, menu, recipes, { norm });
      return { ok: true };
    } catch (e) {
      console.warn("Projection repas (carnet)", e);
      return { ok: false, message: (e && e.message) || "projection" };
    }
  }
  function pushSoon() { clearTimeout(pushT); pushT = setTimeout(mealsPushFromCarnet, 700); }
  window.mealsPushFromCarnet = mealsPushFromCarnet;

  /* ---------- when to sync: after the Carnet's own cloud sync, after each change, every minute ---------- */
  if (typeof saveMenu === "function") {
    const orig = saveMenu;
    window.saveMenu = function () {
      const r = orig.apply(this, arguments);
      if (P.skip) {
        P.skip = false;
        return r;
      }
      try {
        const now = mzShopNow();
        const trusted = shopProjectionTrusted(now) && now.calculated && !now.blocked && !now.recipesPending;
        const snapOk = shopProjectionTrusted(P.shopSnap);
        if (typeof cmNoteShopDiff === "function") {
          cmNoteShopDiff(P.shopSnap || [], now, {
            keepCarnet: !trusted || !snapOk,
            allowCarnetRemove: trusted && snapOk
          });
        }
        if (trusted) P.shopSnap = now;
      } catch (e) {}
      P.userEdit = true; P.editUntil = Date.now() + 90e3; extrasFlush(); soon(1200); pushSoon();
      return r;
    };
  }
  if (typeof cloudSync === "function") {
    const orig = cloudSync;
    window.cloudSync = async function () { const r = await orig.apply(this, arguments); if (!cloud.msg) P.cloudOk = true; soon(400); pushSoon(); return r; };
  }
  // Hidden iframe is never "visible"; follow the parent tab instead.
  const pageVisible = () => {
    try { if (window.frameElement && window.parent && window.parent.document) return window.parent.document.visibilityState === "visible"; } catch (e) {}
    return document.visibilityState === "visible";
  };
  const bgIdle = () => { try { return window.frameElement && !(window.parent && window.parent.mzRepasActive); } catch (e) { return false; } };
  setInterval(() => {
    if (!pageVisible()) return;
    if (!bgIdle()) pontSync();
  }, 45e3);
  window.pontSync = pontSync;
  window.mzShopPont = P;
  window.mzShopNow = mzShopNow;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addBackButton); else addBackButton();
  setTimeout(() => {
    try {
      if (!P.shopSnap) {
        const now = mzShopNow();
        if (shopProjectionTrusted(now)) P.shopSnap = now;
      }
    } catch (e) {}
  }, 0);
  setTimeout(pontSync, 4000);
})();
