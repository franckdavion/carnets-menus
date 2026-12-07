"use strict";
/* Projection du carnet commun (menu.weeks) → table Supabase meals.
   Une seule direction pour la famille : le carnet décide, meals sert l'accueil et le temps réel. */
(() => {
  const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const MEALS = ["midi", "soir"];
  const sk = (dn, slot) => dn + "|" + slot;
  const pad2 = n => String(n).padStart(2, "0");
  const ymd = d => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  const mondayOf = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

  function slotSig(sl, recipes, norm) {
    if (!sl || sl.__removed) return "";
    if (sl.id && recipes && recipes[sl.id]) return "R:" + sl.id;
    if (sl.id) return "R:" + sl.id;
    if (sl.note) return "N:" + String(sl.note).trim();
    if (sl.left) return "L:" + String(sl.left).trim();
    const lab = String(sl.label || "").trim();
    if (lab) return "N:" + lab;
    return "";
  }

  function rowFromSig(sig, hid, day, slot, keyToUuid, recipes, now) {
    if (!sig) return null;
    const base = { household_id: hid, day, slot, updated_at: now };
    if (sig.startsWith("R:")) {
      const key = sig.slice(2), ru = keyToUuid(key);
      return Object.assign(base, { recipe_id: ru || null, label: ru ? "" : String((recipes[key] && recipes[key].name) || "").slice(0, 80) });
    }
    if (sig.startsWith("N:")) return Object.assign(base, { recipe_id: null, label: sig.slice(2).slice(0, 80) });
    if (sig.startsWith("L:")) return Object.assign(base, { recipe_id: null, label: ("Restes · " + sig.slice(2)).slice(0, 80) });
    return null;
  }

  async function loadRecipeMap(sb) {
    const k2u = {};
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("recipes").select("id,legacy_id").range(from, from + 999);
      if (error || !data) break;
      for (const r of data) k2u[r.legacy_id || "c-" + r.id] = r.id;
      if (data.length < 1000) break;
    }
    return k => k2u[k] || (String(k).startsWith("c-") ? k.slice(2) : null);
  }

  async function projectMeals(sb, hid, menu, recipes, opts) {
    if (!sb || !hid || !menu) return { ok: false, reason: "missing" };
    const norm = opts && opts.norm ? opts.norm : s => String(s || "").trim().toLowerCase();
    const from = (opts && opts.from) || ymd(addDays(new Date(), -7));
    const to = (opts && opts.to) || ymd(addDays(new Date(), 27));
    const keyToUuid = await loadRecipeMap(sb);
    const now = new Date().toISOString();
    const { data: cur, error: le } = await sb.from("meals").select("id,day,slot,recipe_id,label,updated_at").eq("household_id", hid).gte("day", from).lte("day", to);
    if (le) throw le;
    const byKey = {};
    for (const m of cur || []) byKey[m.day + "|" + m.slot] = m;
    const weeks = menu.weeks || {};
    const ops = [];
    for (let d = new Date(from + "T12:00:00"); ymd(d) <= to; d = addDays(d, 1)) {
      const day = ymd(d), wk = ymd(mondayOf(d)), dn = DAYS[(d.getDay() + 6) % 7];
      if (!Object.prototype.hasOwnProperty.call(weeks, wk)) continue;
      const wkObj = weeks[wk] || {};
      let fill = 0, removed = 0;
      for (const [kk, s] of Object.entries(wkObj)) {
        if (!s || String(kk).startsWith("__")) continue;
        if (s.__removed && !(s.id || s.note || s.left || String(s.label || "").trim())) { removed++; continue; }
        if (s.id || s.note || s.left || String(s.label || "").trim()) fill++;
      }
      if (fill === 0 && !wkObj.__cleared && removed === 0) continue;
      for (const slot of MEALS) {
        const sl = wkObj[sk(dn, slot)];
        const sig = slotSig(sl, recipes, norm);
        const k = day + "|" + slot;
        const want = rowFromSig(sig, hid, day, slot, keyToUuid, recipes || {}, now);
        const have = byKey[k];
        if (!want) {
          if (have && sl && sl.__removed) {
            const marked = await sb.from("meals").update({ drop_ok: true }).eq("id", have.id);
            if (marked.error) throw marked.error;
            ops.push(sb.from("meals").delete().eq("id", have.id));
          }
          continue;
        }
        const ru = want.recipe_id;
        const hRu = have && have.recipe_id;
        const same = have && (hRu === ru || (!hRu && !ru && String(have.label || "") === String(want.label || "")));
        if (same) continue;
        const haveT = have && have.updated_at ? Date.parse(have.updated_at) : 0;
        const slT = sl && (Number(sl.edAt || sl.stAt) || 0);
        const haveNote = have && !have.recipe_id && String(have.label || "").trim();
        if (haveNote && want.recipe_id && haveT > slT) continue;
        ops.push(sb.from("meals").upsert(want, { onConflict: "household_id,day,slot" }));
      }
    }
    if (!ops.length) return { ok: true, n: 0 };
    const res = await Promise.all(ops);
    const bad = res.find(r => r && r.error);
    if (bad) throw bad.error;
    return { ok: true, n: ops.length };
  }

  const RANK = { "Proposé": 0, "Gardé": 1, "En courses": 2, "Courses faites": 3, "Terminé": 4 };
  function slotTime(s) {
    if (!s || typeof s !== "object") return 0;
    if (s.__removed) return Number(s.rmAt) || 0;
    return Number(s.edAt || s.stAt) || 0;
  }
  function slotRank(s) {
    if (!s || typeof s !== "object") return 0;
    if (s.mealState && RANK[s.mealState] != null) return RANK[s.mealState];
    if (s.shopBought) return 3;
    if (s.lock) return 2;
    if (s.keep) return 1;
    return 0;
  }
  function noteish(s) {
    return !!(s && !s.id && (s.note || s.left));
  }
  function sameDish(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id) return a.id === b.id;
    if (a.note && b.note) return String(a.note) === String(b.note);
    if (a.left && b.left) return String(a.left) === String(b.left);
    return false;
  }
  function clone(s) { return JSON.parse(JSON.stringify(s)); }
  function isTomb(s) {
    return !!(s && s.__removed && !(s.id || s.note || s.left || String(s.label || "").trim()));
  }
  /** Local (premier) contre distant : horodatage, note à la main, puis état du repas.
      Horodatages égaux + plats différents : le distant (Supabase) l'emporte. */
  function mergeSlot(local, remote) {
    if (!local) return remote ? clone(remote) : null;
    if (!remote) return clone(local);
    if (isTomb(local) && isTomb(remote)) return clone(slotTime(local) >= slotTime(remote) ? local : remote);
    if (isTomb(local) && !isTomb(remote)) {
      if (!slotTime(remote) || slotTime(local) >= slotTime(remote)) return clone(local);
      return clone(remote);
    }
    if (isTomb(remote) && !isTomb(local)) {
      if (!slotTime(local) || slotTime(remote) >= slotTime(local)) return clone(remote);
      return clone(local);
    }
    const lt = slotTime(local), rt = slotTime(remote);
    if (!sameDish(local, remote)) {
      if (rt > lt) return clone(remote);
      if (lt > rt) return clone(local);
      if (noteish(local) && !noteish(remote) && lt > 0) return clone(local);
      if (noteish(remote) && !noteish(local) && rt > 0) return clone(remote);
      return clone(remote);
    }
    const newer = rt > lt ? remote : local;
    const keep = clone(newer);
    const ls = Number(local.stAt) || 0, rs = Number(remote.stAt) || 0;
    const src = ls !== rs ? (ls > rs ? local : remote) : (slotRank(remote) >= slotRank(local) ? remote : local);
    if (src.mealState) keep.mealState = src.mealState;
    keep.keep = src.keep != null ? !!src.keep : !!keep.keep;
    keep.lock = !!(src.lock || src.mealState === "En courses" || src.mealState === "Courses faites");
    if (src.shopBought || src.mealState === "Courses faites") keep.shopBought = true;
    else delete keep.shopBought;
    if (src.stAt) keep.stAt = Number(src.stAt);
    keep.edAt = Math.max(Number(keep.edAt) || 0, Number(local.edAt) || 0, Number(remote.edAt) || 0);
    if (typeof window !== "undefined" && window.MzIngEvt && typeof window.MzIngEvt.applyMergeToSlot === "function") {
      window.MzIngEvt.applyMergeToSlot(keep, local, remote);
    }
    return keep;
  }

  /** Hydratation : semaines serveur + uniquement les créneaux locaux strictement plus récents. */
  function mergePlanWeeks(prev, remoteWeeks) {
    const weeks = remoteWeeks && typeof remoteWeeks === "object" ? clone(remoteWeeks) : {};
    if (!prev || typeof prev !== "object") return weeks;
    for (const [wk, slots] of Object.entries(prev)) {
      weeks[wk] = weeks[wk] || {};
      for (const [k, s] of Object.entries(slots || {})) {
        if (!s) continue;
        const remote = weeks[wk][k];
        if (remote == null) {
          if (isTomb(s) || slotTime(s) > 0) weeks[wk][k] = clone(s);
          continue;
        }
        weeks[wk][k] = mergeSlot(s, remote);
      }
    }
    return weeks;
  }

  window.MzMeals = { slotSig, rowFromSig, projectMeals, ymd, addDays, mondayOf, mergeSlot, mergePlanWeeks, slotRank, slotTime, isTomb };
})();