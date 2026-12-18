"use strict";
/* Cloud du foyer : joignabilité + quotas plan Free (admins Carnet uniquement). */
(function () {
  const QUOTA_URL = (typeof SB_URL !== "undefined" ? SB_URL : "") + "/functions/v1/cloud-quota";
  const LAT_KEY = "mz_cloud_latency_v1";
  const EGRESS_ACK_KEY = "mz_egress_check_v1";
  const EGRESS_DAYS = 28;
  const LAT_DAYS = 7;

  const state = { probe: null, quota: null, busy: false, at: 0 };

  const esc = typeof window.esc === "function" ? window.esc : s =>
    String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function isAdmin() {
    try {
      return typeof mode !== "undefined" && mode === "cloud" && typeof ADM !== "undefined" &&
        ADM.me && ADM.me.role === "admin";
    } catch (_) {
      return false;
    }
  }

  async function ensureAdminProfile() {
    if (typeof admLoad === "function" && mode === "cloud" && user && !ADM.me) await admLoad();
    return isAdmin();
  }

  async function authHeaders() {
    if (typeof sb === "undefined" || !sb || !sb.auth) return null;
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return null;
    return {
      apikey: typeof SB_KEY !== "undefined" ? SB_KEY : "",
      Authorization: "Bearer " + token
    };
  }

  function fmtMo(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return "—";
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " Ko";
    const mo = n / (1024 * 1024);
    return (mo >= 100 ? Math.round(mo) : mo.toFixed(mo >= 10 ? 0 : 1)) + " Mo";
  }

  function fmtGo(bytes) {
    return (Number(bytes) / (1024 ** 3)).toFixed(0) + " Go";
  }

  function pct(used, limit) {
    if (!limit || used == null) return 0;
    return Math.min(100, Math.round((used / limit) * 100));
  }

  function readLatLog() {
    try {
      const v = JSON.parse(localStorage.getItem(LAT_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (_) {
      return [];
    }
  }

  function writeLatLog(rows) {
    try {
      localStorage.setItem(LAT_KEY, JSON.stringify(rows.slice(-LAT_DAYS)));
    } catch (_) {}
  }

  function dayKey(d = new Date()) {
    return d.toISOString().slice(0, 10);
  }

  function recordLatency(ms, ok) {
    const log = readLatLog();
    const k = dayKey();
    const i = log.findIndex(x => x.day === k);
    const row = i >= 0 ? log[i] : { day: k, samples: [] };
    row.samples.push(ms);
    if (i >= 0) log[i] = row;
    else log.push(row);
    writeLatLog(log);
  }

  function lastDaysSeries() {
    const log = readLatLog();
    const out = [];
    for (let i = LAT_DAYS - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = dayKey(d);
      const row = log.find(x => x.day === k);
      const avg = row?.samples?.length
        ? Math.round(row.samples.reduce((a, b) => a + b, 0) / row.samples.length)
        : null;
      out.push({
        label: new Intl.DateTimeFormat("fr-FR", { weekday: "short" }).format(d).replace(".", ""),
        ms: avg
      });
    }
    return out;
  }

  function chartSvg(series) {
    const w = 320;
    const h = 112;
    const pad = { l: 6, r: 6, t: 8, b: 26 };
    const innerW = w - pad.l - pad.r;
    const innerH = h - pad.t - pad.b;
    const withMs = series.filter(s => s.ms != null);
    const maxMs = Math.max(400, ...(withMs.length ? withMs.map(s => s.ms) : [200]));
    const n = series.length;
    const barW = innerW / n - 4;
    const bars = series.map((s, i) => {
      const x = pad.l + i * (innerW / n) + 2;
      if (s.ms == null) {
        return `<rect x="${x.toFixed(1)}" y="${pad.t + innerH - 5}" width="${barW.toFixed(1)}" height="5" fill="rgba(120,150,180,.3)" rx="2"/>`;
      }
      const bh = Math.max(5, (s.ms / maxMs) * innerH);
      const y = pad.t + innerH - bh;
      const col = s.ms < 250 ? "#5ddea8" : s.ms < 600 ? "#f5c451" : "#f2917b";
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}" rx="3"/>`;
    }).join("");
    const labels = series.map((s, i) => {
      const x = pad.l + i * (innerW / n) + barW / 2 + 2;
      return `<text x="${x.toFixed(1)}" y="${h - 5}" text-anchor="middle" fill="#9bb8d4" font-size="10" font-family="system-ui,sans-serif">${esc(s.label)}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Latence sur sept jours">${bars}${labels}</svg>`;
  }

  async function probeSupabase() {
    if (typeof SB_URL === "undefined" || typeof SB_KEY === "undefined") return null;
    const t0 = performance.now();
    let authOk = false;
    let authDetail = "—";
    try {
      const r = await fetch(SB_URL + "/auth/v1/health", { cache: "no-store", headers: { apikey: SB_KEY } });
      const j = await r.json().catch(() => ({}));
      authOk = r.ok || (r.status > 0 && r.status < 500);
      authDetail = r.ok ? (j.version ? "OK · " + j.version : "OK") : "HTTP " + r.status;
    } catch (_) {
      authDetail = "Injoignable";
    }
    const ms = Math.round(performance.now() - t0);
    let restOk = false;
    let restDetail = "—";
    try {
      const r2 = await fetch(SB_URL + "/rest/v1/", {
        method: "GET",
        headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, Accept: "application/json" },
        cache: "no-store"
      });
      restOk = r2.ok || (r2.status > 0 && r2.status < 500);
      restDetail = (r2.ok || r2.status === 401) ? "OK" : "HTTP " + r2.status;
    } catch (_) {
      restDetail = "Injoignable";
    }
    const ok = authOk && restOk;
    recordLatency(ms, ok);
    return { ok, ms, authDetail, restDetail };
  }

  async function fetchQuota() {
    const headers = await authHeaders();
    if (!headers) return { error: "non_connecte" };
    try {
      const r = await fetch(QUOTA_URL, { cache: "no-store", headers });
      const j = await r.json().catch(() => null);
      if (r.status === 401 || r.status === 403) return { error: "refuse" };
      if (!r.ok || !j || j.error) return { error: (j && j.error) || ("HTTP " + r.status) };
      return j;
    } catch (e) {
      return { error: e.message || "reseau" };
    }
  }

  function combineVerdict(probe, quota) {
    if (!probe) return { cls: "warn", title: "Vérification…", body: "" };
    if (!probe.ok) {
      return { cls: "bad", title: "Cloud indisponible", body: "Maisonnée en mode foyer peut être perturbée." };
    }
    const q = quota && !quota.error ? quota : null;
    if (q && q.overall === "over") {
      return { cls: "bad", title: "Quota dépassé", body: "Plan Free : un plafond est dépassé." };
    }
    if (q && q.overall === "warn") {
      return { cls: "warn", title: "Quota à surveiller", body: probe.ms + " ms · Proche d’une limite Free." };
    }
    if (q && q.overall === "ok") {
      return { cls: "ok", title: "Tout est OK", body: probe.ms + " ms · Plan Free respecté." };
    }
    return { cls: "ok", title: "Serveur joignable", body: probe.ms + " ms" };
  }

  function quotaBar(label, used, limit, level, sub) {
    const w = level === "unknown" ? 0 : pct(used, limit);
    const cls = level === "over" ? "over" : level === "warn" ? "warn" : level === "unknown" ? "unk" : "ok";
    return `<div class="mz-cf-quota mz-cf-quota-${cls}">
      <div class="mz-cf-quota-h"><span>${esc(label)}</span><span>${esc(sub)}</span></div>
      <div class="mz-cf-quota-track" aria-hidden="true"><span style="width:${w}%"></span></div>
    </div>`;
  }

  function quotasBlock(quota) {
    if (!quota || quota.error) {
      const msg = quota?.error === "non_connecte" ? "Connectez-vous pour lire les quotas."
        : quota?.error === "refuse" ? "Réservé aux administrateurs du Carnet."
          : "Quotas indisponibles.";
      return `<p class="muted small">${esc(msg)}</p>`;
    }
    const q = quota.quotas;
    const cron = q.cron_runs || { used: 0, limit: 500000, level: "ok" };
    const cronUsed = cron.used ?? 0;
    const cronLimit = cron.limit ?? 500000;
    const cronLevel = cron.level || "ok";
    return `<div class="mz-cf-panel">
      <h3 class="mz-cf-h3">Plan Free · quotas</h3>
      ${quotaBar("Base de données", q.database.used_bytes, q.database.limit_bytes, q.database.level,
        fmtMo(q.database.used_bytes) + " / " + fmtMo(q.database.limit_bytes))}
      ${quotaBar("Fichiers", q.storage.used_bytes, q.storage.limit_bytes, q.storage.level,
        fmtMo(q.storage.used_bytes) + " / " + fmtGo(q.storage.limit_bytes))}
      ${quotaBar("Comptes", q.mau.used, q.mau.limit, q.mau.level,
        q.mau.used + " / " + q.mau.limit.toLocaleString("fr-FR"))}
      ${quotaBar("Crons (mois)", cronUsed, cronLimit, cronLevel,
        cronUsed.toLocaleString("fr-FR") + " / " + cronLimit.toLocaleString("fr-FR"))}
      ${quotaBar("Bande passante", null, q.egress.limit_bytes, "unknown",
        "— / " + fmtGo(q.egress.limit_bytes))}
    </div>`;
  }

  function egressDue() {
    try {
      const raw = localStorage.getItem(EGRESS_ACK_KEY);
      const ack = raw ? new Date(raw) : null;
      if (!ack || Number.isNaN(ack.getTime())) return true;
      return (Date.now() - ack.getTime()) > EGRESS_DAYS * 86400000;
    } catch (_) {
      return true;
    }
  }

  function ackEgress() {
    try {
      localStorage.setItem(EGRESS_ACK_KEY, new Date().toISOString());
    } catch (_) {}
    if (typeof softRender === "function") softRender();
    if (typeof toast === "function") toast("Contrôle bande passante noté pour ce mois.");
  }

  function egressReminderHtml() {
    if (!egressDue()) return "";
    const url = "https://supabase.com/dashboard/project/cluqleqbbidozpioekog/settings/billing/usage";
    return `<div class="card warn mz-cf-egress" role="status">
      <strong>Bande passante (mensuel)</strong>
      <p class="muted small" style="margin:6px 0 10px">Non mesurable dans l’app. Vérifiez une fois par mois sur Supabase (Usage) pour éviter une surprise.</p>
      <div class="btns inline" style="flex-wrap:wrap;gap:8px">
        <a class="btn" href="${url}" target="_blank" rel="noopener">Ouvrir Usage Supabase</a>
        <button type="button" class="btn primary" data-act="mzEgressAck">C’est fait ce mois-ci</button>
      </div>
    </div>`;
  }

  function detailSheetHtml() {
    const v = combineVerdict(state.probe, state.quota);
    return `
      <div class="mz-cf-verdict ${v.cls}">
        <strong>${esc(v.title)}</strong>
        ${v.body ? `<span>${esc(v.body)}</span>` : ""}
      </div>
      ${egressReminderHtml()}
      ${quotasBlock(state.quota)}
      <div class="mz-cf-metrics">
        <div><span>Authentification</span><span>${esc(state.probe?.authDetail || "—")}</span></div>
        <div><span>Base &amp; API</span><span>${esc(state.probe?.restDetail || "—")}</span></div>
        <div><span>Dernière mesure</span><span>${state.probe ? state.probe.ms + " ms" : "—"}</span></div>
      </div>
      <div class="mz-cf-panel">
        <h3 class="mz-cf-h3">Latence · 7 jours</h3>
        ${chartSvg(lastDaysSeries())}
      </div>
    `;
  }

  function homeCardHtml() {
    if (!isAdmin()) return "";
    const v = combineVerdict(state.probe, state.quota);
    const line = !state.probe ? "Vérification en cours…"
      : v.cls === "bad" ? "Problème cloud"
        : v.cls === "warn" ? "À surveiller"
          : (state.quota && !state.quota.error && state.quota.overall === "ok") ? "Free OK · " + state.probe.ms + " ms"
            : "Joignable · " + state.probe.ms + " ms";
    return `<div class="mn-house-item mn-house-item-cloud" data-module="cloud">
      <button type="button" class="mn-card mn-card-domotique mz-cf-home-card" data-act="mzCloudFoyerOpen">
        <span class="mn-card-h">
          <img src="assets/modules3d/domotique.svg" alt="" width="46" height="46">
          <span>Cloud du foyer</span>
          <span class="mn-chev" aria-hidden="true">›</span>
        </span>
        <strong>${esc(line)}</strong>
        <small>Serveur partagé · Carnet &amp; Maisonnée</small>
      </button>
    </div>`;
  }

  function foyerCardHtml() {
    const v = combineVerdict(state.probe, state.quota);
    const line = !state.probe ? "Analyse en cours…"
      : v.cls === "bad" ? "Action requise"
        : v.cls === "warn" ? "À surveiller"
          : "Plan Free OK";
    return `<p class="muted small" style="margin-top:-4px">État du serveur partagé (Carnet &amp; Maisonnée).</p>
      <div class="card mz-cf-card">
        <p><strong>${esc(line)}</strong>${state.probe ? ` · ${state.probe.ms} ms` : ""}</p>
        <button type="button" class="btn primary" data-act="mzCloudFoyerOpen">Voir le détail</button>
      </div>`;
  }

  function bannerHtml() {
    if (!isAdmin() || mode !== "cloud") return "";
    const v = combineVerdict(state.probe, state.quota);
    if (v.cls === "bad") {
      return `<div class="card warn" role="status"><strong>Cloud du foyer</strong> · ${esc(v.title)} · <button type="button" class="btn ghost small" data-act="mzCloudFoyerOpen">Détail</button></div>`;
    }
    if (v.cls === "warn") {
      return `<div class="card warn" role="status"><strong>Cloud du foyer</strong> · ${esc(v.title)} · <button type="button" class="btn ghost small" data-act="mzCloudFoyerOpen">Détail</button></div>`;
    }
    if (egressDue()) {
      return `<div class="card warn" role="status"><strong>Bande passante</strong> · Contrôle mensuel Supabase conseillé · <button type="button" class="btn ghost small" data-act="mzCloudFoyerOpen">Cloud du foyer</button></div>`;
    }
    return "";
  }

  async function refresh() {
    if (state.busy) return state;
    state.busy = true;
    try {
      const [probe, quota] = await Promise.all([
        probeSupabase(),
        (await ensureAdminProfile()) ? fetchQuota() : Promise.resolve(null)
      ]);
      state.probe = probe;
      state.quota = quota;
      state.at = Date.now();
    } finally {
      state.busy = false;
    }
    if (typeof view !== "undefined" && view === "foyer" && typeof softRender === "function") softRender();
    if (typeof view !== "undefined" && view === "home" && typeof window.maisonneeHomePaint === "function") {
      window.maisonneeHomePaint();
    }
    return state;
  }

  async function refreshIfAdmin() {
    if (mode !== "cloud" || !user) return;
    await ensureAdminProfile();
    if (!isAdmin()) return;
    const hour = 60 * 60 * 1000;
    if (state.at && Date.now() - state.at < hour) return;
    return refresh();
  }

  function openDetailSheet() {
    if (typeof window.openSheet !== "function") return;
    const body = detailSheetHtml() + `<div class="sheet-sticky btns"><button type="button" class="btn primary block" data-act="mzCloudFoyerRefresh">Actualiser</button></div>`;
    window.openSheet("Cloud du foyer", body, { snapTop: true });
  }

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act=mzCloudFoyerOpen],[data-act=mzCloudFoyerRefresh],[data-act=mzEgressAck]");
    if (!b) return;
    if (b.dataset.act === "mzEgressAck") {
      e.preventDefault();
      ackEgress();
      if (b.closest("#sheetIn")) openDetailSheet();
      return;
    }
    if (b.dataset.act === "mzCloudFoyerRefresh") {
      e.preventDefault();
      b.disabled = true;
      refresh().then(() => {
        openDetailSheet();
        b.disabled = false;
      });
      return;
    }
    if (b.dataset.act === "mzCloudFoyerOpen") {
      e.preventDefault();
      if (!state.probe) refresh().then(openDetailSheet);
      else openDetailSheet();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshIfAdmin();
  });

  window.mzCloudFoyer = {
    refresh,
    refreshIfAdmin,
    openDetailSheet,
    homeCardHtml,
    foyerCardHtml,
    bannerHtml,
    isAdmin,
    egressDue,
    getState: () => state
  };

  function boot() {
    if (typeof mode !== "undefined" && mode === "cloud" && typeof user !== "undefined" && user) {
      refreshIfAdmin();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else setTimeout(boot, 400);
})();