// Quotas plan Free — administrateurs Carnet (JWT + profiles.role = admin).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { originOk as sharedOriginOk } from "../_shared/cors.ts";

const sbUrl = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(sbUrl, service, { auth: { persistSession: false } });

const PROJECT_REF = "cluqleqbbidozpioekog";

const FREE_LIMITS = {
  plan: "free",
  db_bytes: 500 * 1024 * 1024,
  storage_bytes: 1024 * 1024 * 1024,
  egress_bytes: 5 * 1024 * 1024 * 1024,
  mau: 50_000,
  cron_runs_month: 500_000
};

function originOk(origin: string) {
  if (!origin) return true;
  if (sharedOriginOk(origin)) return true;
  try {
    const u = new URL(origin);
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h === "127.0.0.1") return true;
    if (h === "franckdavion.github.io") return true;
  } catch { /* ignore */ }
  return false;
}

function cors(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": originOk(origin) ? (origin || "*") : "https://carnets-menus.vercel.app",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    Vary: "Origin",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors(req) });
}

function level(used: number, limit: number) {
  if (!limit || used == null || Number.isNaN(used)) return "unknown";
  const r = used / limit;
  if (r >= 1) return "over";
  if (r >= 0.85) return "warn";
  return "ok";
}

async function requireAdmin(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { error: "non_connecte" as const };
  const client = createClient(sbUrl, anon, { auth: { persistSession: false } });
  const { data: userData, error: userErr } = await client.auth.getUser(token);
  if (userErr || !userData.user) return { error: "non_connecte" as const };
  const { data: profile } = await admin.from("profiles").select("role").eq("id", userData.user.id).maybeSingle();
  if (profile?.role !== "admin") return { error: "refuse" as const };
  return { user: userData.user };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "GET") return json(req, { error: "GET only" }, 405);

  const gate = await requireAdmin(req);
  if ("error" in gate) {
    return json(req, { error: gate.error }, gate.error === "refuse" ? 403 : 401);
  }

  const { data, error } = await admin.rpc("mz_cloud_quota_snapshot");
  if (error) return json(req, { error: error.message, limits: FREE_LIMITS }, 503);

  const snap = (data && typeof data === "object") ? data as Record<string, unknown> : {};
  const db = Number(snap.db_bytes) || 0;
  const storage = Number(snap.storage_bytes) || 0;
  const mau = Number(snap.auth_users) || 0;
  const cronRuns = Number(snap.cron_runs_month) || 0;
  const day = new Date().toISOString().slice(0, 10);

  await admin.from("mz_cloud_quota_log").upsert({
    day,
    db_bytes: db,
    storage_bytes: storage,
    auth_users: mau,
    cron_runs_month: cronRuns
  }, { onConflict: "day" });

  const quotas = {
    database: { used_bytes: db, limit_bytes: FREE_LIMITS.db_bytes, level: level(db, FREE_LIMITS.db_bytes) },
    storage: { used_bytes: storage, limit_bytes: FREE_LIMITS.storage_bytes, level: level(storage, FREE_LIMITS.storage_bytes) },
    mau: { used: mau, limit: FREE_LIMITS.mau, level: level(mau, FREE_LIMITS.mau) },
    cron_runs: { used: cronRuns, limit: FREE_LIMITS.cron_runs_month, level: level(cronRuns, FREE_LIMITS.cron_runs_month) },
    egress: { used_bytes: null, limit_bytes: FREE_LIMITS.egress_bytes, level: "unknown" as const }
  };

  const levels = [quotas.database.level, quotas.storage.level, quotas.mau.level, quotas.cron_runs.level];
  const overall =
    levels.includes("over") ? "over" :
    levels.includes("warn") ? "warn" :
    levels.every(l => l === "ok") ? "ok" : "partial";

  return json(req, {
    at: snap.at || new Date().toISOString(),
    plan: FREE_LIMITS.plan,
    project_ref: PROJECT_REF,
    quotas,
    overall,
    egress_reminder: true
  });
});