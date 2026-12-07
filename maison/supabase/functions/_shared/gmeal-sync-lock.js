/** Verrous meals-sync : global GCP puis foyer. Production : RPC SQL. Tests : createGmealLockMemory(). */
export const GMEAL_BUSY_TTL_SEC = 90;
export const GMEAL_COOL_TTL_SEC = 8 * 60;
export const GMEAL_TOUCH_EVERY_MS = 15e3;
export const GMEAL_GLOBAL_SCOPE = "gcp:calendar";

export function gmealScope(householdId) {
  return "hh:" + String(householdId || "");
}

export function gmealClassifyCool(status, detail) {
  const s = String(detail || "");
  const st = Number(status) || 0;
  if (/not_connected|reconnect|invalid.?grant|invalid_token|Connectez Google/i.test(s)) {
    return { global: 0, household: 0, reason: "oauth" };
  }
  if (st === 403 && /lecture seule|readonly|forbidden/i.test(s) && !/quota|rateLimit/i.test(s)) {
    return { global: 0, household: 0, reason: "calendar" };
  }
  if (/per user|userRateLimitExceeded/i.test(s)) {
    return { global: 0, household: GMEAL_COOL_TTL_SEC, reason: "user_quota" };
  }
  if (st === 429 || /rateLimitExceeded|Queries per minute|quota|per project|projectRate/i.test(s)) {
    return { global: GMEAL_COOL_TTL_SEC, household: GMEAL_COOL_TTL_SEC, reason: "project_quota" };
  }
  if ((st >= 500 && st <= 504) || /internal error|bad_gateway/i.test(s)) {
    return { global: GMEAL_COOL_TTL_SEC, household: GMEAL_COOL_TTL_SEC, reason: "google_5xx" };
  }
  return { global: 0, household: GMEAL_COOL_TTL_SEC, reason: "household" };
}

export async function gmealHouseholdIds(admin, userId) {
  const { data, error } = await admin.from("household_members").select("household_id").eq("user_id", userId);
  if (error) throw error;
  return [...new Set((data || []).map(r => r && r.household_id).filter(Boolean))].sort();
}

async function releaseAcquired(admin, acquired, holder) {
  for (let i = acquired.length - 1; i >= 0; i--) {
    await admin.rpc("mz_gmeal_sync_release", {
      p_scope: acquired[i].scope, p_holder: holder, p_cool_ttl_sec: 0
    }).catch(() => {});
  }
}

export async function gmealLockBegin(admin, userId, opts) {
  opts = opts || {};
  const ids = await gmealHouseholdIds(admin, userId);
  if (!ids.length) return { status: "not_member" };
  const holder = opts.holder || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "00000000-0000-4000-8000-000000000001");
  const ttl = opts.busyTtlSec || GMEAL_BUSY_TTL_SEC;
  const acquired = [];
  try {
    const gRes = await admin.rpc("mz_gmeal_sync_acquire", {
      p_scope: GMEAL_GLOBAL_SCOPE, p_holder: holder, p_busy_ttl_sec: ttl
    });
    const g = (gRes && gRes.data) || { status: "invalid" };
    if (g.status !== "ok") {
      return {
        status: g.status,
        skipped_scope: "global",
        holder,
        householdIds: ids,
        cool_until: g.cool_until,
        busy_until: g.busy_until
      };
    }
    acquired.push({ scope: GMEAL_GLOBAL_SCOPE, kind: "global" });
    for (const hid of ids) {
      const scope = gmealScope(hid);
      const hRes = await admin.rpc("mz_gmeal_sync_acquire", {
        p_scope: scope, p_holder: holder, p_busy_ttl_sec: ttl
      });
      const h = (hRes && hRes.data) || { status: "invalid" };
      if (h.status !== "ok") {
        await releaseAcquired(admin, acquired, holder);
        return {
          status: h.status,
          skipped_scope: "household",
          holder,
          householdIds: ids,
          cool_until: h.cool_until,
          busy_until: h.busy_until
        };
      }
      acquired.push({ scope, kind: "household", hid });
    }
    return { status: "ok", holder, scopes: acquired, householdIds: ids, busyTtlSec: ttl };
  } catch (e) {
    await releaseAcquired(admin, acquired, holder);
    throw e;
  }
}

export async function gmealLockTouch(admin, lock) {
  if (!lock || lock.status !== "ok" || !lock.holder) return { status: "lost" };
  let last = { status: "ok" };
  for (const a of lock.scopes || []) {
    const res = await admin.rpc("mz_gmeal_sync_touch", {
      p_scope: a.scope, p_holder: lock.holder, p_busy_ttl_sec: lock.busyTtlSec || GMEAL_BUSY_TTL_SEC
    });
    last = (res && res.data) || { status: "lost" };
    if (last.status !== "ok") return last;
  }
  return last;
}

export async function gmealLockRelease(admin, lock, cool) {
  if (!lock || !lock.holder) return { status: "lost" };
  const spec = typeof cool === "number" ? { household: cool, global: 0 } : (cool || {});
  let last = { status: "ok" };
  const scopes = [...(lock.scopes || [])].reverse();
  for (const a of scopes) {
    const sec = a.kind === "global" ? Number(spec.global) || 0 : Number(spec.household) || 0;
    const res = await admin.rpc("mz_gmeal_sync_release", {
      p_scope: a.scope, p_holder: lock.holder, p_cool_ttl_sec: sec
    });
    last = (res && res.data) || { status: "lost" };
  }
  return last;
}

function scopeAllowed(scope) {
  return scope === GMEAL_GLOBAL_SCOPE || String(scope || "").startsWith("hh:");
}

/** Mémoire de test : mêmes prédicats SQL. */
export function createGmealLockMemory() {
  const rows = new Map();
  const members = [];
  let now = Date.now();
  const ts = () => new Date(now).toISOString();
  const rpc = async (name, args) => {
    const n = now;
    if (name === "mz_gmeal_sync_acquire") {
      const { p_scope, p_holder, p_busy_ttl_sec } = args;
      if (!scopeAllowed(p_scope) || !p_holder) return { data: { status: "invalid" } };
      if (p_busy_ttl_sec < 15 || p_busy_ttl_sec > 180) return { data: { status: "invalid" } };
      const cur = rows.get(p_scope);
      const busyUntil = n + p_busy_ttl_sec * 1000;
      if (!cur) {
        rows.set(p_scope, { scope_key: p_scope, holder: p_holder, busy_until: busyUntil, cool_until: 0 });
        return { data: { status: "ok", holder: p_holder, busy_until: ts(), cool_until: new Date(0).toISOString() } };
      }
      if (cur.busy_until < n && cur.cool_until < n) {
        cur.holder = p_holder;
        cur.busy_until = busyUntil;
        return { data: { status: "ok", holder: p_holder } };
      }
      if (cur.cool_until >= n) return { data: { status: "cooldown", cool_until: new Date(cur.cool_until).toISOString() } };
      return { data: { status: "busy", busy_until: new Date(cur.busy_until).toISOString() } };
    }
    if (name === "mz_gmeal_sync_touch") {
      const cur = rows.get(args.p_scope);
      if (!cur || cur.holder !== args.p_holder || cur.busy_until < n) return { data: { status: "lost" } };
      cur.busy_until = n + args.p_busy_ttl_sec * 1000;
      return { data: { status: "ok" } };
    }
    if (name === "mz_gmeal_sync_release") {
      const cur = rows.get(args.p_scope);
      if (!cur || cur.holder !== args.p_holder || cur.busy_until < n) return { data: { status: "lost" } };
      cur.busy_until = 0;
      if (Number(args.p_cool_ttl_sec) > 0) cur.cool_until = n + Number(args.p_cool_ttl_sec) * 1000;
      return { data: { status: "ok", cool_until: new Date(cur.cool_until).toISOString() } };
    }
    return { data: { status: "invalid" } };
  };
  return {
    rows,
    setNow(ms) { now = ms; },
    advance(ms) { now += ms; },
    addMember(userId, householdId) { members.push({ user_id: userId, household_id: householdId }); },
    from() {
      return {
        select() {
          return {
            eq(_col, userId) {
              return Promise.resolve({
                data: members.filter(m => m.user_id === userId).map(m => ({ household_id: m.household_id })),
                error: null
              });
            }
          };
        }
      };
    },
    rpc
  };
}
