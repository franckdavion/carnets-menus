/* Pont des ajouts manuels entre Maisonnée et le Carnet de menus.
   Constat (12/12/2026) : Maisonnée range les ajouts manuels dans la liste partagée (shopping_items, source « x »),
   le Carnet les range dans son propre état (menu.extras). Rien ne les reliait : un ajout fait d'un côté n'apparaissait jamais de l'autre.
   Ici (Maisonnée, qui connaît les deux), on rapproche les deux listes toutes les quelques secondes :
   - ajout ou coche d'un côté → reporté de l'autre ; retrait sur la liste partagée → retiré du Carnet ;
     jamais d'effacement de la liste partagée depuis ici (15/12/2026) ;
   - on se souvient de ce qui était identique la dernière fois (instantané) pour distinguer « nouveau d'un côté » de « supprimé de l'autre » ;
   - jamais d'effacement sans instantané ; en cas de désaccord sur la coche, le serveur (liste partagée) gagne. */
(function () {
  "use strict";
  const SNAP = "mz_pont_ajouts_v1";
  const fold = s => String(s || "").trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "'").replace(/\s+/g, " ");
  let busy = false;
  const loadSnap = () => { try { const o = JSON.parse(localStorage.getItem(SNAP) || "null"); return o && S.hh && o.hh === S.hh.id ? o.m : null; } catch (_) { return null; } };
  const saveSnap = m => { try { localStorage.setItem(SNAP, JSON.stringify({ hh: S.hh.id, m })); } catch (_) {} };
  function ready() {
    try {
      return mode === "cloud" && S && S.hh && Array.isArray(S.shop) && typeof mzShopHydrated !== "undefined" && mzShopHydrated
        && typeof CK !== "undefined" && CK && CK.ready && CK.shopLive && CK.shopSynced && !CK.shopSyncErr
        && !(typeof mzShopCloudPending === "function" && mzShopCloudPending())
        && typeof add === "function" && typeof patch === "function" && typeof remove === "function" && typeof cxOverlayShop === "function";
    } catch (_) { return false; }
  }
  async function run() {
    if (busy || !ready()) return;
    busy = true;
    try {
      const server = new Map();
      for (const r of cxOverlayShop()) {
        if (!r || !r.name || r.removed) continue;
        if (String(r.source || "") !== "x") continue;
        const k = fold(r.name);
        if (k && !server.has(k)) server.set(k, r);
      }
      const carnet = new Map();
      for (const x of cj(`(menu.extras||[]).filter(x=>x&&x.t&&!x.heldSlot).map(x=>({t:x.t,done:!!x.done}))`)) {
        const k = fold(x.t);
        if (k && !carnet.has(k)) carnet.set(k, x);
      }
      /* le Carnet doit avoir fini de lire le cloud, sinon sa liste vide ferait croire à des retraits */
      let hyd = true; try { hyd = !!cev(`typeof shoppingCloudMenuHydrated==="function"?shoppingCloudMenuHydrated():true`); } catch (_) {}
      if (!hyd) return;
      const had = loadSnap();                 // null = première fois : on ajoute des deux côtés, on ne supprime rien
      const next = {};
      const toCarnet = [];                    // opérations à faire dans le Carnet
      const toServer = [];                    // opérations à faire sur la liste partagée
      const keys = new Set([...server.keys(), ...carnet.keys()]);
      for (const k of keys) {
        const s = server.get(k), c = carnet.get(k), p = had ? had[k] : undefined;
        if (s && c) {
          const sd = !!s.done, cd = !!c.done;
          if (sd !== cd) {
            if (!p || sd !== p.done) toCarnet.push({ op: "done", t: c.t, done: sd });   // le serveur a changé (ou on ne sait pas) : il gagne
            else toServer.push({ op: "done", row: s, key: k, done: cd });             // seul le Carnet a changé
          }
          next[k] = { done: sd !== cd && p && sd === p.done ? cd : sd };
        } else if (s && !c) {
          /* 15/12/2026 : ne JAMAIS effacer la liste partagée parce que le Carnet ne l'a pas (sa copie est vidée à chaque
             synchronisation : chaque ajout faisait disparaître les autres). Un vrai retrait dans le Carnet passe par le registre. */
          toCarnet.push({ op: "add", t: s.name, done: !!s.done }); next[k] = { done: !!s.done };
        } else if (!s && c) {
          if (p && server.size === 0) next[k] = p;
          else if (p) toCarnet.push({ op: "del", t: c.t });                                // retiré sur la liste partagée
          else toServer.push({ op: "add", t: c.t, done: !!c.done, key: k });          // nouveau dans le Carnet
        }
      }
      if (toCarnet.length) {
        cev(`(()=>{const ops=${JSON.stringify(toCarnet)};let ex=(menu.extras||[]).slice();
          const nk=t=>String(t||"").trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").replace(/['’]/g,"'").replace(/\\s+/g," ");
          for(const o of ops){
            if(o.op==="add"){if(typeof extraRemember==="function")extraRemember(o.t);if(!ex.some(x=>nk(x.t)===nk(o.t)))ex.push({t:o.t,done:!!o.done});}
            else if(o.op==="done"){ex=ex.map(x=>nk(x.t)===nk(o.t)?Object.assign({},x,{done:!!o.done}):x);}
            else if(o.op==="del"){ex=ex.filter(x=>x.heldSlot||nk(x.t)!==nk(o.t));}
          }
          menu.extras=ex;if(typeof markShopEdit==="function")markShopEdit();if(typeof saveMenu==="function")saveMenu(300);})()`);
        toCarnet.forEach(o => { if (o.op === "del") delete next[fold(o.t)]; });
      }
      let wrote = 0;
      for (const o of toServer.slice(0, 10)) {
        let ok = false;
        try {
          if (o.op === "add") {
            const aisle = (() => { try { return cev(`typeof shopResolveAisle==="function"?shopResolveAisle(${JSON.stringify(o.t)},"Divers"):"Divers"`) || "Divers"; } catch (_) { return "Divers"; } })();
            const res = await add("shop", { name: o.t, qty: "", unit: "", done: !!o.done, aisle, source: "x" });
            ok = !!(res && res.ok !== false);
          } else if (o.op === "done") ok = !!(await patch("shop", o.row.id, { done: o.done }));
          else if (o.op === "del") ok = !!(await remove("shop", o.row.id));
        } catch (_) { ok = false; }
        if (ok) { wrote++; if (o.op === "del") delete next[o.key]; else next[o.key] = { done: !!o.done }; }
        else if (had && had[o.key]) next[o.key] = had[o.key];            // à refaire au prochain passage
      }
      toServer.slice(10).forEach(o => { if (had && had[o.key]) next[o.key] = had[o.key]; });
      saveSnap(next);
      if (toCarnet.length || wrote) { if (typeof softRender === "function") try { softRender(); } catch (_) {} }
    } catch (e) { console.warn("pont ajouts", e); }
    finally { busy = false; }
  }
  window.mzPontAjoutsRun = run;
  setInterval(run, 7000);
  setTimeout(run, 4000);
})();
