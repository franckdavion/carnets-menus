// V10.6 - Fonction autonome à coller dans Supabase Dashboard sous « dreame-auto-wash »
// Contient aussi les utilitaires Dreame nécessaires au travail planifié.
// NE PAS coller dans la fonction « dreame » existante.

// Maisonnée — Dreame Home (aspirateur). Identifiants et tokens côté serveur uniquement.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import aesjs from "https://esm.sh/aes-js@3.1.2";
import md5 from "https://esm.sh/md5@2.3.0";

const FN_REV = "20261103-v10-6-rincage-auto-protege";

const sbUrl = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(sbUrl, service, { auth: { persistSession: false } });

const ALLOWED = new Set([
  "https://franckdavion.github.io",
  "http://127.0.0.1:8765",
  "http://localhost:8765",
  "http://127.0.0.1:8766",
  "http://localhost:8766"
]);

const REGION_HOSTS: Record<string, string> = {
  eu: "eu.iot.dreame.tech:13267",
  us: "us.iot.dreame.tech:13267",
  cn: "cn.iot.dreame.tech:13267",
  ru: "ru.iot.dreame.tech:13267",
  sg: "sg.iot.dreame.tech:13267",
  in: "in.iot.dreame.tech:13267",
  de: "eu.iot.dreame.tech:13267",
  tw: "cn.iot.dreame.tech:13267"
};

const REGION_DEFAULT_COUNTRY: Record<string, string> = {
  eu: "GB", us: "US", cn: "CN", ru: "RU", sg: "SG", in: "IN", de: "DE", tw: "TW"
};

const OAUTH_BASIC = "Basic ZHJlYW1lX2FwcHYxOkFQXmR2QHpAU1FZVnhOODg=";
const APP_META = "cv=i_829";
const APP_UA = "Dart/3.2 (dart:io)";
const TENANT = "000000";
const PASSWORD_SALT = "RAylYC%fmSKp7%Tq";
const RLC_AES_KEY = "EETjszu*XI5znHsI";
const IOT_PREFIX = 10000;
const FROM_FIELD = "XXXXXX";

const VACUUM_STATE = { siid: 2, piid: 1 };
const BATTERY_LEVEL = { siid: 3, piid: 1 };
const SUCTION_LEVEL = { siid: 4, piid: 4 };
const WATER_VOLUME = { siid: 4, piid: 5 };
const CLEANING_MODE = { siid: 4, piid: 23 };
const MAP_EXTEND_DATA = { siid: 6, piid: 4 };
const CLEANING_PROPERTIES = { siid: 4, piid: 10 };
const ACT_START = { siid: 2, aiid: 1 };
const ACT_PAUSE = { siid: 2, aiid: 2 };
const ACT_STOP = { siid: 4, aiid: 2 };
const ACT_CHARGE = { siid: 3, aiid: 1 };
const ACT_START_CUSTOM = { siid: 4, aiid: 1 };
const ACT_REQUEST_MAP = { siid: 6, aiid: 1 };
const SEGMENT_CLEAN_MODE = 18;

const SUCTION_LABELS = ["Silencieux", "Standard", "Fort", "Turbo"];
const WATER_LABELS = ["", "Faible", "Moyen", "Fort"];
const CLEANING_MODE_LABELS = ["Aspiration", "Serpillière", "Aspiration + serpillière", "Serpillière après aspiration"];
const MOP_PADS_STATE = { siid: 2, piid: 6 };

const STATE_LABELS: Record<number, string> = {
  1: "Nettoyage",
  2: "Veille",
  3: "Pause",
  4: "Pause",
  5: "Retour base",
  6: "Charge",
  7: "Lavage sol",
  8: "Séchage serpillière",
  9: "Lavage serpillière",
  10: "Retour station",
  11: "Cartographie",
  12: "Nettoyage",
  13: "Charge terminée",
  14: "Mise à jour",
  17: "Retour (serpillière)",
  18: "Retour (serpillière)",
  20: "Remplissage eau",
  22: "Vidage auto",
  23: "Télécommande",
  28: "Retour vidage",
  30: "Entretien base"
};

function cors(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED.has(origin) ? origin : "https://franckdavion.github.io",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}
const json = (req: Request, v: unknown, status = 200) =>
  new Response(JSON.stringify(typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v as Record<string, unknown>, fn: FN_REV } : v), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store", "X-Maisonnee-Dreame": FN_REV }
  });

async function userFrom(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = createClient(sbUrl, anon, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  return error ? null : data.user;
}

async function householdOf(uid: string) {
  const { data, error } = await admin.from("household_members").select("household_id, role").eq("user_id", uid).limit(1);
  if (error || !data?.[0]) return null;
  return data[0];
}

type DreameCred = {
  household_id: string;
  email: string;
  password: string;
  region: string;
  country: string;
  lang: string;
  access_token: string | null;
  refresh_token: string | null;
  token_expires_at: string | null;
  uid: string | null;
  device_id: string | null;
  device_name: string | null;
  device_model: string | null;
  map_rooms?: { id: number; name: string }[] | null;
  clean_programs?: DreameProgram[] | null;
  auto_wash_enabled?: boolean | null;
  auto_wash_interval_minutes?: number | null;
  auto_wash_next_due_at?: string | null;
  auto_wash_last_sent_at?: string | null;
  auto_wash_last_tick_at?: string | null;
  auto_wash_last_cloud_status?: number | null;
  auto_wash_last_error?: string | null;
  auto_wash_phase_started_at?: string | null;
  auto_wash_count?: number | null;
};

type DreameProgram = {
  id: string;
  name: string;
  cleaning_mode: number;
  suction: number;
  water: number;
  repeats: number;
  room_ids: number[];
  cleaning_route?: number;
  wash_method?: "area";
};

type DreameDevice = { did: string; name: string; model: string; online: boolean; battery: number | null; status: number | null };

function hashPassword(plain: string) {
  return md5(plain + PASSWORD_SALT);
}

function buildRlc(region: string, lang: string, country: string) {
  const plain = `${region}|${lang}|${country}`;
  const key = aesjs.utils.utf8.toBytes(RLC_AES_KEY);
  const textBytes = aesjs.utils.utf8.toBytes(plain);
  const padded = aesjs.padding.pkcs7.pad(textBytes);
  const aesEcb = new aesjs.ModeOfOperation.ecb(key);
  return aesjs.utils.hex.fromBytes(aesEcb.encrypt(padded));
}

function dreameHeaders(cred: Pick<DreameCred, "region" | "country" | "lang">, accessToken?: string | null, jsonBody = false) {
  return {
    "user-agent": APP_UA,
    authorization: OAUTH_BASIC,
    "content-type": jsonBody ? "application/json" : "application/x-www-form-urlencoded",
    "dreame-auth": accessToken ? `bearer ${accessToken}` : "bearer",
    "dreame-meta": APP_META,
    "dreame-rlc": buildRlc(cred.region, cred.lang, cred.country),
    "tenant-id": TENANT
  };
}

function hostOf(region: string) {
  return REGION_HOSTS[region] || REGION_HOSTS.eu;
}

function dreameUrl(region: string, path: string) {
  return `https://${hostOf(region)}${path}`;
}

function randomReqId() {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

class DreameUnreachableError extends Error {
  readonly dreameCode = 80001;
  constructor() {
    super("Le robot ne répond pas aux commandes. La charge affichée vient du cloud Dreame : ouvrez l'app Dreame Home ou réveillez l'aspirateur, puis réessayez.");
    this.name = "DreameUnreachableError";
  }
}
function isUnreachable(e: unknown) {
  return e instanceof DreameUnreachableError || (e instanceof Error && /80001|ne répond pas aux commandes|hors ligne ou injoignable/i.test(e.message));
}

async function dreamePost<T extends { code?: number; msg?: string; error?: string; error_description?: string }>(
  cred: DreameCred,
  url: string,
  headers: Record<string, string>,
  body: string | URLSearchParams,
  ctx: string,
  skipCode = false,
  allowOffline = false,
  timeoutMs = 12_000
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers, body, signal: ctrl.signal });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error(`${ctx} : le cloud Dreame ne répond pas assez vite. Réessayez.`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let parsed: T | null = null;
  if (text) {
    try { parsed = JSON.parse(text) as T; } catch { /* ignore */ }
  }
  if (!res.ok) {
    throw new Error(`${ctx} : ${res.status} ${text.slice(0, 180)}`);
  }
  if (!parsed) throw new Error(`${ctx} : réponse invalide`);
  if (parsed.error || parsed.error_description) {
    throw new Error(`Dreame : ${parsed.error ?? "?"} — ${parsed.error_description ?? "échec connexion"}`);
  }
  if (!skipCode && parsed.code !== undefined && parsed.code !== 0) {
    if (parsed.code === 80001) {
      if (allowOffline) return parsed;
      throw new DreameUnreachableError();
    }
    throw new Error(`${ctx} : ${parsed.msg ?? "code " + parsed.code}`);
  }
  return parsed;
}

async function dreameLogin(cred: Pick<DreameCred, "email" | "password" | "region" | "country" | "lang">) {
  const body = new URLSearchParams({
    grant_type: "password",
    scope: "all",
    platform: "IOS",
    type: "account",
    username: cred.email,
    password: hashPassword(cred.password),
    country: cred.country,
    lang: cred.lang
  });
  const data = await dreamePost<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    uid?: string | number;
    error?: string;
    error_description?: string;
  }>(
    cred as DreameCred,
    dreameUrl(cred.region, "/dreame-auth/oauth/token"),
    dreameHeaders(cred, null, false),
    body,
    "Connexion Dreame",
    true
  );
  if (!data.access_token) throw new Error("Dreame n'a pas renvoyé de jeton d'accès.");
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 7200;
  return {
    access_token: data.access_token,
    refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : null,
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
    uid: data.uid != null ? String(data.uid) : null
  };
}

async function dreameRefresh(cred: DreameCred) {
  if (!cred.refresh_token) return dreameLogin(cred);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: cred.refresh_token
  });
  const data = await dreamePost<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    uid?: string | number;
    error?: string;
    error_description?: string;
  }>(
    cred,
    dreameUrl(cred.region, "/dreame-auth/oauth/token"),
    dreameHeaders(cred, null, false),
    body,
    "Renouvellement Dreame",
    true
  );
  if (!data.access_token) return dreameLogin(cred);
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 7200;
  return {
    access_token: data.access_token,
    refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : cred.refresh_token,
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
    uid: data.uid != null ? String(data.uid) : cred.uid
  };
}

async function saveTokens(hid: string, tok: { access_token: string; refresh_token: string | null; expires_at: string; uid: string | null }) {
  await admin.from("household_dreame").update({
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    token_expires_at: tok.expires_at,
    uid: tok.uid,
    updated_at: new Date().toISOString()
  }).eq("household_id", hid);
}

async function ensureSession(cred: DreameCred): Promise<DreameCred> {
  const exp = cred.token_expires_at ? Date.parse(cred.token_expires_at) : 0;
  if (cred.access_token && exp > Date.now() + 120_000) return cred;
  const tok = cred.refresh_token && exp > 0
    ? await dreameRefresh(cred).catch(() => dreameLogin(cred))
    : await dreameLogin(cred);
  await saveTokens(cred.household_id, tok);
  return { ...cred, access_token: tok.access_token, refresh_token: tok.refresh_token, token_expires_at: tok.expires_at, uid: tok.uid };
}

function parseDeviceRaw(raw: Record<string, unknown>): DreameDevice {
  const did = String(raw.did ?? "");
  const model = String(raw.model ?? "");
  const name = String(raw.customName || raw.deviceName || model || did);
  let lwtFlag = 0;
  if (typeof raw.property === "string") {
    try {
      const p = JSON.parse(raw.property) as { lwt?: number };
      if (p && typeof p.lwt === "number") lwtFlag = p.lwt;
    } catch { /* ignore */ }
  }
  const online = raw.online === true || raw.lwt === 1 || lwtFlag === 1;
  const battery = typeof raw.battery === "number" ? raw.battery : null;
  const status = typeof raw.latestStatus === "number" ? raw.latestStatus : null;
  return { did, name, model, online, battery, status };
}

async function dreameListDevices(cred: DreameCred): Promise<DreameDevice[]> {
  const session = await ensureSession(cred);
  const data = await dreamePost<{
    data?: { page?: { records?: Record<string, unknown>[] }; records?: Record<string, unknown>[] };
    records?: Record<string, unknown>[];
  }>(
    session,
    dreameUrl(session.region, "/dreame-user-iot/iotuserbind/device/listV2"),
    dreameHeaders(session, session.access_token, true),
    JSON.stringify({
      sharedStatus: 1,
      current: 1,
      size: 100,
      lang: session.lang,
      timestamp: Date.now()
    }),
    "Liste Dreame"
  );
  const records = data.data?.page?.records ?? data.data?.records ?? data.records ?? [];
  return records.map(r => parseDeviceRaw(r));
}

function pickDefaultDevice(devices: DreameDevice[], pickDid?: string | null) {
  const vacuums = devices.filter(d => /vacuum|dreame/i.test(d.model) || d.model.startsWith("dreame."));
  const pool = vacuums.length ? vacuums : devices;
  if (pickDid) {
    const found = pool.find(d => d.did === pickDid) || devices.find(d => d.did === pickDid);
    if (found) return found;
  }
  const d20 = pool.find(d => /d20/i.test(d.model + d.name));
  return d20 || pool[0] || null;
}

function statusLabel(status: number | null, online: boolean) {
  if (!online) return "Hors ligne";
  if (status == null) return "En ligne";
  return STATE_LABELS[status] ?? `État ${status}`;
}

async function dreameSendCommand(cred: DreameCred, did: string, method: string, params: unknown) {
  const session = await ensureSession(cred);
  const id = randomReqId();
  await dreamePost(
    session,
    dreameUrl(session.region, `/dreame-iot-com-${IOT_PREFIX}/device/sendCommand`),
    dreameHeaders(session, session.access_token, true),
    JSON.stringify({
      did,
      id,
      data: { did, id, method, params, from: FROM_FIELD }
    }),
    method,
    false,
    true
  );
}

type PropRow = { siid: number; piid: number; value?: unknown };

async function dreameGetPropRows(cred: DreameCred, did: string, props: { siid: number; piid: number }[], timeoutMs = 12_000): Promise<PropRow[]> {
  const params = props.map(p => ({ did, siid: p.siid, piid: p.piid }));
  const session = await ensureSession(cred);
  const id = randomReqId();
  const data = await dreamePost<{
    data?: { result?: PropRow[] };
    result?: PropRow[];
  }>(
    session,
    dreameUrl(session.region, `/dreame-iot-com-${IOT_PREFIX}/device/sendCommand`),
    dreameHeaders(session, session.access_token, true),
    JSON.stringify({
      did,
      id,
      data: { did, id, method: "get_properties", params, from: FROM_FIELD }
    }),
    "Lecture propriétés",
    false,
    true,
    timeoutMs
  );
  if (data.code === 80001) return [];
  return Array.isArray(data.data?.result) ? data.data!.result! : (Array.isArray(data.result) ? data.result : []);
}

async function dreameSetPropRows(cred: DreameCred, did: string, props: { siid: number; piid: number; value: unknown }[]) {
  const params = props.map(p => ({ did, siid: p.siid, piid: p.piid, value: p.value }));
  const session = await ensureSession(cred);
  const id = randomReqId();
  await dreamePost(
    session,
    dreameUrl(session.region, `/dreame-iot-com-${IOT_PREFIX}/device/sendCommand`),
    dreameHeaders(session, session.access_token, true),
    JSON.stringify({
      did,
      id,
      data: { did, id, method: "set_properties", params, from: FROM_FIELD }
    }),
    "Réglage aspirateur",
    false,
    true
  );
}

function b64ToUtf8(b64: string): string {
  try {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return b64;
  }
}

function tryParseJson(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  try {
    const j = JSON.parse(s);
    if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
  } catch { /* ignore */ }
  try {
    const dec = b64ToUtf8(s);
    const j = JSON.parse(dec);
    if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
  } catch { /* ignore */ }
  return null;
}

type DreameMapRoom = { id: number; name: string };

function roomsFromSegInf(segInf: unknown): DreameMapRoom[] {
  if (!segInf || typeof segInf !== "object") return [];
  const out: DreameMapRoom[] = [];
  for (const [k, v] of Object.entries(segInf as Record<string, unknown>)) {
    const id = parseInt(k, 10);
    if (!Number.isFinite(id)) continue;
    let name = `Pièce ${id}`;
    if (v && typeof v === "object") {
      const entry = v as Record<string, unknown>;
      if (typeof entry.name === "string" && entry.name) {
        name = b64ToUtf8(entry.name);
      } else if (typeof entry.roomName === "string" && entry.roomName) {
        name = entry.roomName;
      }
    }
    out.push({ id, name: name.slice(0, 80) || `Pièce ${id}` });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

function parseMapRoomsFromPropValue(value: unknown): DreameMapRoom[] {
  const json = tryParseJson(value);
  if (json?.seg_inf) return roomsFromSegInf(json.seg_inf);
  if (json && typeof json === "object") {
    for (const key of ["map_extend", "data", "value"]) {
      const nested = tryParseJson((json as Record<string, unknown>)[key]);
      if (nested?.seg_inf) return roomsFromSegInf(nested.seg_inf);
    }
  }
  return [];
}

function clampInt(n: unknown, min: number, max: number, fallback: number) {
  const v = typeof n === "number" ? n : parseInt(String(n ?? ""), 10);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

// D20 Ultra : le mode visible utilise l'ordre 2/1/0/3 sur les 2 bits faibles.
// Les autres bits de 4/23 comprennent notamment l'intervalle de lavage.
const D20_MODE_RAW = [2, 1, 0, 3] as const;
function decodeCleaningMode(value: unknown): { mode: number | null; raw: number | null } {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return { mode: null, raw: null };
  return { mode: D20_MODE_RAW[value & 3], raw: value };
}

function encodeCleaningMode(mode: number, raw?: number | null) {
  const nextMode = D20_MODE_RAW[clampInt(mode, 0, 3, 2)];
  return raw != null && Number.isSafeInteger(raw) ? (raw & ~3) | nextMode : nextMode;
}

// Lecture indispensable avant une écriture partielle dans une propriété composite.
// Une réponse vide (notamment cloud 80001) ne vaut jamais une valeur égale à zéro.
async function dreameReadCompositeMode(cred: DreameCred, did: string): Promise<number | null> {
  const rows = await dreameGetPropRows(cred, did, [CLEANING_MODE]);
  const item = rows.find(r => r.siid === CLEANING_MODE.siid && r.piid === CLEANING_MODE.piid);
  const raw = item?.value;
  const n = typeof raw === "number" ? raw :
    (typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN);
  return Number.isSafeInteger(n) && n >= 256 && n <= 0x7fffffff ? n : null;
}

// Lecture de l'AutoSwitch uniquement si Dreame fournit une valeur explicite.
// 1 = par zone, 2 = par durée, 3 = par pièce, 4 = intelligent.
function dreameDecodeWashMethod(value: unknown): string | null {
  const parse = (input: unknown, depth: number): number | null => {
    if (depth > 4 || input == null) return null;
    if (typeof input === "string") {
      try { return parse(JSON.parse(input), depth + 1); } catch { return null; }
    }
    if (Array.isArray(input)) {
      for (const v of input) { const result = parse(v, depth + 1); if (result !== null) return result; }
      return null;
    }
    if (typeof input !== "object") return null;
    const obj = input as Record<string, unknown>;
    if (obj.k === "BackWashType") return Number(obj.v);
    if (obj.BackWashType != null) return Number(obj.BackWashType);
    for (const key of ["value", "data", "result", "autoSwitch"]) {
      if (obj[key] != null) { const result = parse(obj[key], depth + 1); if (result !== null) return result; }
    }
    return null;
  };
  const code = parse(value, 0);
  return code === 1 ? "area" : code === 2 ? "time" : code === 3 ? "room" : code === 4 ? "intelligent" : null;
}

function suctionWaterForClean(cleaningMode: number, suction: number, water: number) {
  const mode = clampInt(cleaningMode, 0, 3, 2);
  const s = clampInt(suction, 0, 3, 1);
  const w = clampInt(water, 1, 3, 2);
  if (mode === 0) return { suction: s, water: 0 };
  if (mode === 1) return { suction: 0, water: w };
  return { suction: s, water: w };
}

function buildSegmentSelects(
  segmentIds: number[],
  repeats: number,
  cleaningMode: number,
  suction: number,
  water: number
) {
  const rep = clampInt(repeats, 1, 3, 1);
  const sw = suctionWaterForClean(cleaningMode, suction, water);
  return segmentIds.map(id => [id, rep, sw.suction, sw.water, 1]);
}

async function dreameReadSettings(cred: DreameCred, did: string, timeoutMs = 12_000) {
  const rows = await dreameGetPropRows(cred, did, [
    VACUUM_STATE,
    BATTERY_LEVEL,
    SUCTION_LEVEL,
    WATER_VOLUME,
    CLEANING_MODE,
    { siid: 4, piid: 50 },
    MOP_PADS_STATE
  ], timeoutMs);
  let status: number | null = null;
  let battery: number | null = null;
  let suction: number | null = null;
  let water: number | null = null;
  let cleaning_mode: number | null = null;
  let cleaning_mode_raw: number | null = null;
  let wash_method: string | null = null;
  for (const row of rows) {
    if (row.siid === 2 && row.piid === 1 && typeof row.value === "number") status = row.value;
    if (row.siid === 3 && row.piid === 1 && typeof row.value === "number") battery = row.value;
    if (row.siid === 4 && row.piid === 4 && typeof row.value === "number") suction = row.value;
    if (row.siid === 4 && row.piid === 5 && typeof row.value === "number") water = row.value;
    if (row.siid === 4 && row.piid === 50) wash_method = dreameDecodeWashMethod(row.value);
    if (row.siid === 4 && row.piid === 23) {
      const decoded = decodeCleaningMode(row.value);
      cleaning_mode = decoded.mode;
      cleaning_mode_raw = decoded.raw;
    }
  }
  return { status, battery, suction, water, cleaning_mode, cleaning_mode_raw, wash_method };
}

async function dreameFetchMapRooms(cred: DreameCred, did: string): Promise<{ rooms: DreameMapRoom[]; hint: string | null; live_ok: boolean }> {
  try {
    await dreameSendCommand(cred, did, "action", {
      did,
      siid: ACT_REQUEST_MAP.siid,
      aiid: ACT_REQUEST_MAP.aiid,
      in: []
    });
    await new Promise(r => setTimeout(r, 1200));
  } catch { /* map may already be cached */ }

  try {
    const rows = await dreameGetPropRows(cred, did, [MAP_EXTEND_DATA, CLEANING_PROPERTIES]);
    let rooms: DreameMapRoom[] = [];
    for (const row of rows) {
      const parsed = parseMapRoomsFromPropValue(row.value);
      if (parsed.length) rooms = parsed;
    }
    if (rooms.length) return { rooms, hint: null, live_ok: true };
    return {
      rooms: [],
      hint: "Carte Dreame introuvable. Lancez une cartographie dans l'app Dreame Home, puis réessayez.",
      live_ok: true
    };
  } catch (e) {
    if (isUnreachable(e)) {
      return {
        rooms: [],
        hint: "Commandes indisponibles : le robot ne répond pas. La charge affichée vient du cloud. Réveillez-le dans Dreame Home, puis rouvrez cette fiche.",
        live_ok: false
      };
    }
    throw e;
  }
}

async function dreameCleanSegments(
  cred: DreameCred,
  did: string,
  segmentIds: number[],
  settings: { cleaning_mode: number; suction: number; water: number; repeats: number }
) {
  const selects = buildSegmentSelects(
    segmentIds,
    settings.repeats,
    settings.cleaning_mode,
    settings.suction,
    settings.water
  );
  await dreameSendCommand(cred, did, "action", {
    did,
    siid: ACT_START_CUSTOM.siid,
    aiid: ACT_START_CUSTOM.aiid,
    in: [
      { piid: 1, value: SEGMENT_CLEAN_MODE },
      { piid: 10, value: JSON.stringify({ selects }) }
    ]
  });
}

function mergeNamedRooms(
  live: { id: number; name: string }[],
  cached: { id: number; name: string }[] | null | undefined
) {
  const names = new Map((cached || []).map(r => [r.id, r.name]));
  return live.map(r => {
    const custom = names.get(r.id);
    return { id: r.id, name: (custom && String(custom).trim()) || r.name };
  });
}

function listPrograms(cred: DreameCred): DreameProgram[] {
  return Array.isArray(cred.clean_programs) ? cred.clean_programs.filter(p => p && p.id && p.name) : [];
}

function normalizeProgram(raw: Record<string, unknown>, fallbackId?: string): DreameProgram | null {
  const name = String(raw.name || "").trim().slice(0, 40);
  if (!name) return null;
  const room_ids = Array.isArray(raw.room_ids)
    ? [...new Set(raw.room_ids.map(n => clampInt(n, 1, 99, 0)).filter(n => n > 0))]
    : [];
  if (!room_ids.length) return null;
  const id = String(raw.id || fallbackId || crypto.randomUUID()).slice(0, 80);
  return {
    id,
    name,
    cleaning_mode: clampInt(raw.cleaning_mode, 0, 3, 2),
    suction: clampInt(raw.suction, 0, 3, 1),
    water: clampInt(raw.water, 1, 3, 2),
    repeats: clampInt(raw.repeats, 1, 3, 1),
    room_ids,
    cleaning_route: (() => {
      const mode = clampInt(raw.cleaning_mode, 0, 3, 2);
      const route = clampInt(raw.cleaning_route, 1, 4, 1);
      return (mode === 1 || mode === 3 || route === 1 || route === 4) ? route : 1;
    })(),
    wash_method: "area"
  };
}

function settingsLabels(settings: {
  suction: number | null;
  water: number | null;
  cleaning_mode: number | null;
}) {
  const s = settings.suction != null ? clampInt(settings.suction, 0, 3, 1) : null;
  const w = settings.water != null ? clampInt(settings.water, 1, 3, 2) : null;
  const m = settings.cleaning_mode != null ? clampInt(settings.cleaning_mode, 0, 3, 2) : null;
  return {
    suction: s,
    water: w,
    cleaning_mode: m,
    suction_label: s != null ? (SUCTION_LABELS[s] ?? String(s)) : null,
    water_label: w != null ? (WATER_LABELS[w] ?? String(w)) : null,
    cleaning_mode_label: m != null ? (CLEANING_MODE_LABELS[m] ?? String(m)) : null
  };
}

async function getCred(hid: string): Promise<DreameCred | null> {
  const { data, error } = await admin.from("household_dreame").select("*").eq("household_id", hid).maybeSingle();
  if (error) throw error;
  return data as DreameCred | null;
}

async function readState(cred: DreameCred, quick = false) {
  const did = cred.device_id;
  if (!did) {
    return { connected: true, device_id: null, label: "Choisissez un aspirateur Dreame" };
  }
  const devices = await dreameListDevices(cred);
  const dev = devices.find(d => d.did === did);
  if (!dev) {
    return {
      connected: true,
      device_id: did,
      device_name: cred.device_name || "Dreame",
      online: false,
      battery: null,
      status: null,
      label: "Appareil introuvable sur le compte"
    };
  }
  let status = dev.status;
  let battery = dev.battery;
  let suction: number | null = null;
  let water: number | null = null;
  let cleaning_mode: number | null = null;
  let wash_method: string | null = null;
  let live_ok = false;
  // Une lecture des réglages n'est jamais indispensable pour obtenir batterie/état
  // depuis la liste des appareils. Après un échec, le client demande un état rapide.
  if (!quick) {
    try {
      const live = await dreameReadSettings(cred, did, 3_500);
      if (live.status != null) status = live.status;
      if (live.battery != null) battery = live.battery;
      suction = live.suction;
      water = live.water;
      cleaning_mode = live.cleaning_mode;
      wash_method = live.wash_method;
      live_ok = live.status != null || live.battery != null || live.cleaning_mode != null || live.suction != null || live.water != null;
    } catch {
      // La liste cloud suffit pour l'état général : ne pas bloquer davantage.
    }
  }
  const settings_readable = cleaning_mode != null || suction != null || water != null || wash_method != null;
  const prefs = settingsLabels({ suction, water, cleaning_mode });
  const charge = battery != null ? `${battery} %` : null;
  const reachable = live_ok || dev.online;
  const stateBit = statusLabel(status, reachable);
  const label = charge ? `${stateBit} · ${charge}` : stateBit;
  return {
    connected: true,
    device_id: did,
    device_name: dev.name || cred.device_name || "Dreame",
    device_model: dev.model || cred.device_model,
    online: reachable,
    // IMPORTANT : le statut « en ligne » dans la liste cloud ne confirme pas
    // une lecture réussie des propriétés (et donc pas le mode réellement actif).
    live_ok,
    settings_readable,
    cloud_online: dev.online,
    commandable: true,
    battery,
    status,
    wash_method,
    label,
    ...prefs
  };
}

function normalizeRegion(r: unknown) {
  const t = String(r || "eu").toLowerCase();
  return REGION_HOSTS[t] ? t : "eu";
}

function routeAction(url: URL, payload: Record<string, unknown>) {
  const parts = url.pathname.split("/").filter(Boolean);
  let action = parts[parts.length - 1] || "";
  if (action === "dreame" || action === "functions" || action === "v1") {
    action = String(url.searchParams.get("action") || payload.route || "");
  }
  return action;
}

export async function dreameHandler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  try {
    const user = await userFrom(req);
    if (!user) return json(req, { error: "Connexion Maisonnée requise" }, 401);
    const member = await householdOf(user.id);
    if (!member) return json(req, { error: "Vous n'êtes dans aucun foyer" }, 403);
    const hid = member.household_id;
    const url = new URL(req.url);
    const payload = req.method === "POST" ? await req.json().catch(() => ({})) as Record<string, unknown> : {};
    const action = routeAction(url, payload);

    if (action === "status") {
      const cred = await getCred(hid);
      const { data: hh } = await admin.from("households").select("dreame_device_id").eq("id", hid).maybeSingle();
      const rooms = Array.isArray(cred?.map_rooms) ? cred.map_rooms : [];
      return json(req, {
        connected: !!cred,
        device_id: hh?.dreame_device_id ?? cred?.device_id ?? null,
        device_name: cred?.device_name || null,
        rooms,
        programs: cred ? listPrograms(cred) : [],
        auto_wash: cred ? {
          enabled: cred.auto_wash_enabled === true,
          interval_minutes: clampInt(cred.auto_wash_interval_minutes, 4, 15, 5),
          last_tick_at: cred.auto_wash_last_tick_at || null,
          last_sent_at: cred.auto_wash_last_sent_at || null,
          last_error: cred.auto_wash_last_error || null,
          count: cred.auto_wash_count || 0
        } : null
      });
    }

    if (action === "connect" && req.method === "POST") {
      const email = String(payload.email || "").trim().toLowerCase();
      const password = String(payload.password || "");
      const region = normalizeRegion(payload.region);
      const country = String(payload.country || "FR").trim().toUpperCase().slice(0, 2);
      const lang = String(payload.lang || "fr").trim().toLowerCase().slice(0, 5);
      const pickDid = payload.device_id != null ? String(payload.device_id) : null;
      if (!email || !email.includes("@")) return json(req, { error: "Adresse e-mail Dreame invalide" }, 400);
      if (password.length < 4) return json(req, { error: "Mot de passe Dreame invalide" }, 400);
      const probe: DreameCred = {
        household_id: hid,
        email,
        password,
        region,
        country,
        lang,
        access_token: null,
        refresh_token: null,
        token_expires_at: null,
        uid: null,
        device_id: null,
        device_name: null,
        device_model: null
      };
      const tok = await dreameLogin(probe);
      const withTok = { ...probe, access_token: tok.access_token, refresh_token: tok.refresh_token, token_expires_at: tok.expires_at, uid: tok.uid };
      const devices = await dreameListDevices(withTok);
      if (!devices.length) return json(req, { error: "Aucun appareil sur ce compte Dreame Home." }, 400);
      const device = pickDefaultDevice(devices, pickDid);
      if (!device) return json(req, { error: "Aucun aspirateur sélectionnable." }, 400);
      const { error } = await admin.from("household_dreame").upsert({
        household_id: hid,
        email,
        password,
        region,
        country,
        lang,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        token_expires_at: tok.expires_at,
        uid: tok.uid,
        device_id: device.did,
        device_name: device.name,
        device_model: device.model,
        updated_at: new Date().toISOString(),
        updated_by: user.id
      });
      if (error) throw error;
      await admin.from("households").update({ dreame_device_id: device.did }).eq("id", hid);
      return json(req, {
        connected: true,
        device_id: device.did,
        device_name: device.name,
        devices: devices.map(d => ({ id: d.did, name: d.name, model: d.model, online: d.online }))
      });
    }

    if (action === "disconnect" && req.method === "POST") {
      await admin.from("household_dreame").delete().eq("household_id", hid);
      await admin.from("households").update({ dreame_device_id: null }).eq("id", hid);
      return json(req, { connected: false });
    }

    const cred = await getCred(hid);
    if (!cred) return json(req, { error: "Dreame Home n'est pas relié" }, 400);

    // Opt-in explicite ; aucun envoi automatique tant que la case n'a pas été activée
    // ET que le worker Supabase planifié ne fonctionne pas.
    if (action === "auto_wash_config" && req.method === "POST") {
      const enabled = payload.enabled === true;
      const interval = Number(payload.interval_minutes);
      if (!Number.isInteger(interval) || ![4, 5, 6, 8, 10, 12, 15].includes(interval)) {
        return json(req, { error: "Intervalle de rinçage invalide" }, 400);
      }
      const { error } = await admin.from("household_dreame").update({
        auto_wash_enabled: enabled,
        auto_wash_interval_minutes: interval,
        auto_wash_next_due_at: null,
        auto_wash_last_cloud_status: null,
        auto_wash_phase_started_at: null,
        auto_wash_count: 0,
        auto_wash_last_tick_at: null,
        auto_wash_last_error: null
      }).eq("household_id", hid);
      if (error) throw error;
      return json(req, { ok: true, auto_wash: {
        enabled, interval_minutes: interval, last_tick_at: null, last_error: null
      } });
    }

    if (action === "devices") {
      const devices = await dreameListDevices(cred);
      return json(req, {
        devices: devices.map(d => ({ id: d.did, name: d.name, model: d.model, online: d.online }))
      });
    }

    if (action === "state") {
      const st = await readState(cred, url.searchParams.get("quick") === "1");
      return json(req, st);
    }

    // Diagnostic non destructif : lecture brute des propriétés, sans écriture ni changement de mode.
    // Diagnostic cloud : expose uniquement le statut et les lignes des deux propriétés ciblées.
    // Aucune écriture, aucun identifiant ni jeton dans la réponse.
    if (action === "probe_mop_raw" && req.method === "GET") {
      if (!cred.device_id) return json(req, { error: "Aucun aspirateur sélectionné" }, 400);
      const session = await ensureSession(cred);
      const props = [CLEANING_PROPERTIES, CLEANING_MODE];
      const id = randomReqId();
      const raw = await dreamePost<{
        code?: number; msg?: string;
        data?: { code?: number; msg?: string; result?: PropRow[] };
        result?: PropRow[];
      }>(session,
        dreameUrl(session.region, `/dreame-iot-com-${IOT_PREFIX}/device/sendCommand`),
        dreameHeaders(session, session.access_token, true),
        JSON.stringify({ did: cred.device_id, id,
          data: { did: cred.device_id, id, method: "get_properties",
            params: props.map(p => ({ did: cred.device_id, ...p })), from: FROM_FIELD } }),
        "Diagnostic lecture Dreame", true, true);
      const rows = Array.isArray(raw.data?.result) ? raw.data.result :
        (Array.isArray(raw.result) ? raw.result : []);
      return json(req, {
        ok: true, read_only: true,
        cloud_code: raw.code ?? null,
        cloud_message: String(raw.msg ?? "").slice(0, 120),
        nested_code: raw.data?.code ?? null,
        nested_message: String(raw.data?.msg ?? "").slice(0, 120),
        result_location: Array.isArray(raw.data?.result) ? "data.result" :
          Array.isArray(raw.result) ? "result" : "absent",
        result_count: rows.length,
        properties: props.map(p => {
          const r = rows.find(x => x.siid === p.siid && x.piid === p.piid);
          return { siid: p.siid, piid: p.piid,
            found: !!r, value: r?.value ?? null };
        })
      });
    }

    if (action === "probe_mop_settings" && req.method === "GET") {
      if (!cred.device_id) return json(req, { error: "Aucun aspirateur Dreame sélectionné" }, 400);
      const props = [CLEANING_PROPERTIES, CLEANING_MODE];
      const rows = await dreameGetPropRows(cred, cred.device_id, props);
      return json(req, {
        ok: true,
        read_only: true,
        available: rows.length > 0,
        properties: props.map(p => {
          const row = rows.find(r => r.siid === p.siid && r.piid === p.piid);
          return { siid: p.siid, piid: p.piid, value: row?.value ?? null };
        })
      });
    }

    // Diagnostic explicitement demandé par l'utilisateur : lecture seule, sans
    // changement de réglage, sans timer et sans ralentir les autres commandes.
    if (action === "wash_diagnostics" && req.method === "GET") {
      if (!cred.device_id) return json(req, { error: "Aucun aspirateur sélectionné" }, 400);
      const targets = [
        { siid: 4, piid: 3 },  // Surface totale de la tâche (pas depuis le rinçage)
        { siid: 4, piid: 16 }, // Compteur lié au lavage des serpillières
        { siid: 4, piid: 25 }  // État de lavage de la station
      ];
      let rows: PropRow[] = [];
      try { rows = await dreameGetPropRows(cred, cred.device_id, targets, 3500); }
      catch { /* Ne jamais confondre erreur de lecture et zéro m². */ }
      const val = (piid: number): number | null => {
        const raw = rows.find(x => x.siid === 4 && x.piid === piid)?.value;
        return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      };
      return json(req, {
        ok: true, read_only: true, readable: rows.length > 0,
        cleaned_area: val(3), mop_cleaning_remainder: val(16), wash_base_status: val(25)
      });
    }

    if (action === "rooms") {
      const cached = Array.isArray(cred.map_rooms) ? cred.map_rooms : [];
      const did = cred.device_id;
      if (!did) return json(req, { rooms: cached, hint: cached.length ? null : "Aucun aspirateur Dreame sélectionné", live_ok: false });
      try {
        const map = await dreameFetchMapRooms(cred, did);
        if (map.rooms?.length) {
          const rooms = mergeNamedRooms(map.rooms, cached);
          await admin.from("household_dreame").update({ map_rooms: rooms, updated_at: new Date().toISOString() }).eq("household_id", hid);
          return json(req, { ...map, rooms });
        }
        if (cached.length) return json(req, { rooms: cached, hint: map.hint, live_ok: map.live_ok });
        return json(req, map);
      } catch (e) {
        if (cached.length) return json(req, { rooms: cached, hint: e instanceof Error ? e.message : null, live_ok: false });
        throw e;
      }
    }

    if (action === "command" && req.method === "POST") {
      const did = cred.device_id;
      if (!did) return json(req, { error: "Aucun aspirateur Dreame sélectionné" }, 400);
      const act = String(payload.action || "");
      if (act === "start" || act === "play") {
        const cleaning_mode = payload.cleaning_mode !== undefined ? clampInt(payload.cleaning_mode, 0, 3, 2) : null;
        const suction = payload.suction !== undefined ? clampInt(payload.suction, 0, 3, 1) : null;
        const water = payload.water !== undefined ? clampInt(payload.water, 1, 3, 2) : null;
        const route = payload.cleaning_route === undefined ? null : Number(payload.cleaning_route);
        if (route !== null && (!Number.isInteger(route) || route < 1 || route > 4))
          return json(req, { error: "Itinéraire de démarrage invalide" }, 400);
        const ids = Array.isArray(payload.segment_ids)
          ? [...new Set(payload.segment_ids.map(n => clampInt(n, 1, 99, 0)).filter(n => n > 0))]
          : [];
        // La sélection de pièces est obligatoire : un tableau vide ne doit
        // jamais déclencher un nettoyage implicite de toute la maison.
        if (!ids.length) return json(req, { error: "Choisissez au moins une pièce avant Lecture" }, 400);
        // Aucun envoi préalable supplémentaire : les boutons ont déjà envoyé
        // leurs réglages et le nettoyage des pièces embarque ceux-ci dans « selects ».
        // Le réenvoi de puissance/itinéraire APRÈS départ reste en place pour
        // corriger la réinitialisation observée pendant la mise en route.
        // Ne jamais réécrire 4/23 : cela remet le lavage sur « Par pièce ».
        const startAt = Date.now();
        await dreameCleanSegments(cred, did, ids, {
          cleaning_mode: cleaning_mode ?? 2,
          suction: suction ?? 1,
          water: water ?? 2,
          repeats: clampInt(payload.repeats, 1, 3, 1)
        });
        const startCloudMs = Date.now() - startAt;
        // Le robot peut réinitialiser des réglages généraux au lancement.
        // Réappliquer uniquement ceux choisis par l'utilisateur, après l'ordre
        // de départ, sans toucher au mode composite ni au lavage Par zone.
        const afterStartRows: { siid: number; piid: number; value: unknown }[] = [];
        if (suction != null && cleaning_mode !== 1) afterStartRows.push({ siid: 4, piid: 4, value: suction });
        if (route !== null) afterStartRows.push({ siid: 4, piid: 50, value: JSON.stringify({ k: "CleanRoute", v: route }) });
        let settingsRestoreError: string | null = null;
        const restoreAt = Date.now();
        if (afterStartRows.length) {
          try {
            await dreameSetPropRows(cred, did, afterStartRows);
          } catch (e) {
            // Le départ a déjà été transmis : ne surtout pas le déclarer
            // « échoué » et inciter à appuyer deux fois sur Lecture.
            settingsRestoreError = e instanceof Error ? e.message : "Réapplication non confirmée";
          }
        }
        return json(req, {
          ok: true, command_sent: true, connected: true, device_id: did,
          device_name: cred.device_name || "Dreame", commandable: true,
          live_ok: false, confirmed: false,
          settings_reapply_sent: afterStartRows.length > 0 && settingsRestoreError == null,
          settings_restore_error: settingsRestoreError,
          // Durées des requêtes cloud, sans données personnelles ni jetons.
          timings_ms: { start: startCloudMs, restore: Date.now() - restoreAt },
          message: "Départ transmis. Paramètres réenvoyés après départ ; état du robot non confirmé."
        });
      } else if (act === "pause") {
        await dreameSendCommand(cred, did, "action", { did, siid: ACT_PAUSE.siid, aiid: ACT_PAUSE.aiid, in: [] });
      } else if (act === "wash_now") {
        // Action distincte 4/4 : Dreame START_WASHING avec paramètre « 2,1 ».
        // Ne modifie ni le mode 4/23, ni la valeur de fréquence en m².
        // L'accusé de réception cloud ne garantit pas le retour effectif à la station.
        await dreameSendCommand(cred, did, "action", {
          did, siid: 4, aiid: 4, in: [{ piid: 10, value: "2,1" }]
        });
        // Un rinçage manuel doit repousser le prochain automatique pour
        // éviter de solliciter deux fois la station coup sur coup.
        if (cred.auto_wash_enabled === true) {
          const minutes = clampInt(cred.auto_wash_interval_minutes, 4, 15, 5);
          try {
            await admin.from("household_dreame").update({
              auto_wash_last_sent_at: new Date().toISOString(),
              auto_wash_next_due_at: new Date(Date.now() + minutes * 60000).toISOString(),
              auto_wash_phase_started_at: cred.auto_wash_phase_started_at || new Date().toISOString()
            }).eq("household_id", hid);
          } catch { /* Ne pas invalider le rinçage manuel déjà envoyé. */ }
        }
        return json(req, { ok: true, command_sent: true, confirmed: false,
          message: "Rinçage demandé au cloud ; retour du robot à vérifier dans Dreame Home." });
      } else if (act === "stop") {
        await dreameSendCommand(cred, did, "action", { did, siid: ACT_STOP.siid, aiid: ACT_STOP.aiid, in: [] });
      } else if (act === "dock" || act === "charge") {
        await dreameSendCommand(cred, did, "action", { did, siid: ACT_CHARGE.siid, aiid: ACT_CHARGE.aiid, in: [] });
      } else if (act === "set_cleaning_route") {
        // AutoSwitch Dreame: clé CleanRoute documentée, écriture isolée.
        // Accusé de réception cloud ≠ confirmation de l'état réel du robot.
        const route = Number(payload.route);
        if (!Number.isInteger(route) || route < 1 || route > 4) {
          return json(req, { error: "Itinéraire invalide (1 à 4)" }, 400);
        }
        await dreameSetPropRows(cred, did, [{
          siid: 4, piid: 50, value: JSON.stringify({ k: "CleanRoute", v: route })
        }]);
        return json(req, { ok: true, route, confirmed: false,
          message: "Commande envoyée au cloud Dreame ; état du robot non confirmé." });
      } else if (act === "set_wash_method") {
        // Same isolated AutoSwitch write as the already validated CleanRoute action.
        // This changes ONLY the wash trigger type, never the composite cleaning mode 4/23.
        const method = payload.method;
        if (method !== "area" && method !== "time")
          return json(req, { error: "Méthode de lavage invalide" }, 400);
        await dreameSetPropRows(cred, did, [{
          siid: 4, piid: 50,
          value: JSON.stringify({ k: "BackWashType", v: method === "area" ? 1 : 2 })
        }]);
        return json(req, { ok: true, confirmed: false, method,
          message: "Commande envoyée au cloud ; confirmation sur le robot indisponible." });
      } else if (act === "set_wash_interval") {
        const method = payload.method;
        const value = Number(payload.value);
        const min = method === "area" ? 5 : 10;
        const max = method === "area" ? 15 : 25;
        if ((method !== "area" && method !== "time") ||
            !Number.isInteger(value) || value < min || value > max)
          return json(req, { error: "Valeur de lavage invalide" }, 400);
        let raw: number | null = null;
        try { raw = await dreameReadCompositeMode(cred, did); } catch { /* hors ligne */ }
        if (raw == null)
          return json(req, { error: "Lecture 4/23 indisponible : aucune valeur envoyée." }, 409);
        const oldInterval = (raw >>> 8) & 0xff;
        if (oldInterval > 60)
          return json(req, { error: "Valeur 4/23 incohérente : aucune valeur envoyée." }, 409);
        // Ne remplacer que les bits 8..15, préserver mode et autres paramètres.
        const next = (raw & ~0xff00) | (value << 8);
        await dreameSetPropRows(cred, did, [{ ...CLEANING_MODE, value: next }]);
        return json(req, { ok: true, confirmed: false, method, value,
          message: "Commande envoyée au cloud ; état réel non confirmé." });
      } else if (act === "set_prefs") {
        const updates: { siid: number; piid: number; value: unknown }[] = [];
        if (payload.suction !== undefined) {
          updates.push({ siid: 4, piid: 4, value: clampInt(payload.suction, 0, 3, 1) });
        }
        if (payload.water !== undefined) {
          updates.push({ siid: 4, piid: 5, value: clampInt(payload.water, 1, 3, 2) });
        }
        // Même lot cloud pour le mode, l'aspiration et l'itinéraire, sans
        // écriture intermédiaire entre deux choix rapprochés sur l'écran.
        // Le mode composite est ajouté avant la commande de route.
        // Configuration Maisonnée : laver par zone après chaque changement de mode.
        // Ce choix est une préférence, non un retour confirmé du robot.
        let restoreWash = false;
        if (payload.cleaning_mode !== undefined) {
          const requestedMode = clampInt(payload.cleaning_mode, 0, 3, 2);
          // Le réglage 4/23 peut réinitialiser le déclencheur sur « Par pièce ».
          // Réappliquer « Par zone » via la commande indépendante 4/50 après l’écriture.
          // Le mode précède l'aspiration et l'itinéraire dans le même lot.
          updates.unshift({ ...CLEANING_MODE, value: D20_MODE_RAW[requestedMode] });
          restoreWash = true;
        }
        if (payload.cleaning_route !== undefined) {
          const route = Number(payload.cleaning_route);
          if (!Number.isInteger(route) || route < 1 || route > 4)
            return json(req, { error: "Itinéraire invalide (1 à 4)" }, 400);
          updates.push({ siid: 4, piid: 50, value: JSON.stringify({ k: "CleanRoute", v: route }) });
        }
        if (payload.wash_method !== undefined && payload.wash_method !== "area")
          return json(req, { error: "Méthode de lavage invalide" }, 400);
        // Une première ouverture peut demander uniquement Par zone.
        if (payload.wash_method === "area") restoreWash = true;
        if (!updates.length && !restoreWash) return json(req, { error: "Aucun réglage à appliquer" }, 400);
        // V10 : envoyer une seule liste ordonnée de propriétés par demande.
        // Les derniers éléments 4/50 rétablissent « Par zone » APRÈS le mode.
        // Cela évite que l'aspiration du clic suivant reste bloquée derrière
        // une deuxième requête cloud de restauration du lavage.
        // ATTENTION : l'ordre effectif d'application au robot n'est pas confirmé
        // par l'accusé de réception du cloud. Une réponse positive n'est pas une
        // lecture d'état du D20 Ultra.
        const washRow = { siid: 4, piid: 50,
          value: JSON.stringify({ k: "BackWashType", v: 1 }) };
        const fullBatch = restoreWash ? [...updates, washRow] : updates;
        let sendWarning: string | null = null;
        let washRestoreError: string | null = null;
        let fallbackUsed = false;
        const sendAt = Date.now();
        try {
          // set_properties accepte plusieurs propriétés par commande. L'ordre
          // du lot est crucial : mode / aspiration / itinéraire / Par zone.
          await dreameSetPropRows(cred, did, fullBatch);
        } catch (e) {
          // Sur certains modèles, un lot contenant plusieurs entrées 4/50
          // pourrait être rejeté. Retour à la séquence V9 uniquement dans ce cas.
          // Ne pas doubler les écritures lorsqu'une réponse cloud arrive en retard.
          if (isUnreachable(e)) {
            sendWarning = "Le cloud ne confirme pas la réception (80001)";
          } else if (restoreWash && updates.length) {
            fallbackUsed = true;
            try {
              await dreameSetPropRows(cred, did, updates);
            } catch (firstErr) {
              if (!isUnreachable(firstErr)) throw firstErr;
              sendWarning = "Confirmation cloud indisponible (80001)";
            }
            try {
              await dreameSetPropRows(cred, did, [washRow]);
            } catch (washErr) {
              washRestoreError = washErr instanceof Error ? washErr.message : "Restauration non confirmée";
            }
          } else {
            throw e;
          }
        }
        return json(req, { ok: true, confirmed: false, pending_confirmation: true,
          wash_reapply_sent: restoreWash && !washRestoreError,
          wash_restore_error: washRestoreError, send_warning: sendWarning,
          fast_batch: !fallbackUsed,
          timings_ms: { dreame_cloud: Date.now() - sendAt },
          message: "Lot transmis au cloud ; application sur le robot à vérifier dans Dreame Home." });
      } else if (act === "clean_room") {
        const segmentId = clampInt(payload.segment_id, 1, 99, 0);
        if (!segmentId) return json(req, { error: "Pièce Dreame invalide" }, 400);
        let cur = { cleaning_mode: 2 as number | null, suction: 1 as number | null, water: 2 as number | null };
        try { cur = await dreameReadSettings(cred, did); } catch { /* défauts */ }
        const cleaning_mode = payload.cleaning_mode !== undefined
          ? clampInt(payload.cleaning_mode, 0, 3, 2)
          : clampInt(cur.cleaning_mode, 0, 3, 2);
        const suction = payload.suction !== undefined
          ? clampInt(payload.suction, 0, 3, 1)
          : clampInt(cur.suction, 0, 3, 1);
        const water = payload.water !== undefined
          ? clampInt(payload.water, 1, 3, 2)
          : clampInt(cur.water, 1, 3, 2);
        const repeats = clampInt(payload.repeats, 1, 3, 1);
        await dreameCleanSegments(cred, did, [segmentId], { cleaning_mode, suction, water, repeats });
      } else if (act === "clean_rooms" || act === "run_program") {
        let cleaning_mode: number;
        let suction: number;
        let water: number;
        let repeats: number;
        let ids: number[];
        let savedProgram: DreameProgram | null = null;
        if (act === "run_program") {
          const prog = listPrograms(cred).find(p => p.id === String(payload.program_id || ""));
          if (!prog) return json(req, { error: "Programme introuvable" }, 404);
          savedProgram = prog;
          cleaning_mode = prog.cleaning_mode;
          suction = prog.suction;
          water = prog.water;
          repeats = prog.repeats;
          ids = prog.room_ids;
        } else {
          let cur = { cleaning_mode: 2 as number | null, suction: 1 as number | null, water: 2 as number | null };
          try { cur = await dreameReadSettings(cred, did); } catch { /* défauts */ }
          cleaning_mode = payload.cleaning_mode !== undefined
            ? clampInt(payload.cleaning_mode, 0, 3, 2)
            : clampInt(cur.cleaning_mode, 0, 3, 2);
          suction = payload.suction !== undefined
            ? clampInt(payload.suction, 0, 3, 1)
            : clampInt(cur.suction, 0, 3, 1);
          water = payload.water !== undefined
            ? clampInt(payload.water, 1, 3, 2)
            : clampInt(cur.water, 1, 3, 2);
          repeats = clampInt(payload.repeats, 1, 3, 1);
          ids = Array.isArray(payload.segment_ids)
            ? [...new Set(payload.segment_ids.map(n => clampInt(n, 1, 99, 0)).filter(n => n > 0))]
            : [];
        }
        if (!ids.length) return json(req, { error: "Choisissez au moins une pièce" }, 400);
        await dreameCleanSegments(cred, did, ids, { cleaning_mode, suction, water, repeats });
        if (savedProgram) {
          // La commande par pièces contient déjà mode/aspiration. Le programme
          // ajoute uniquement l'itinéraire et Par zone, comme la fiche Nettoyage.
          // Une erreur ici ne doit pas inciter à relancer la tâche déjà démarrée.
          const rows: { siid: number; piid: number; value: unknown }[] = [];
          if (savedProgram.cleaning_route != null) rows.push({
            siid: 4, piid: 50,
            value: JSON.stringify({ k: "CleanRoute", v: savedProgram.cleaning_route })
          });
          if (savedProgram.wash_method === "area" && cleaning_mode !== 0) rows.push({
            siid: 4, piid: 50,
            value: JSON.stringify({ k: "BackWashType", v: 1 })
          });
          if (rows.length) {
            let restoreError: string | null = null;
            try { await dreameSetPropRows(cred, did, rows); }
            catch (e) { restoreError = e instanceof Error ? e.message : "Réglages non confirmés"; }
            return json(req, { ok: true, command_sent: true, connected: true,
              device_id: did, device_name: cred.device_name || "Dreame",
              commandable: true, live_ok: false, confirmed: false,
              settings_reapply_sent: restoreError == null,
              settings_restore_error: restoreError });
          }
        }
      } else if (act === "rooms") {
        const map = await dreameFetchMapRooms(cred, did);
        return json(req, map);
      } else return json(req, { error: "Commande inconnue" }, 400);
      return json(req, {
        ok: true,
        command_sent: true,
        connected: true,
        device_id: did,
        device_name: cred.device_name || "Dreame",
        commandable: true,
        live_ok: true
      });
    }

    if (action === "pick_device" && req.method === "POST") {
      const deviceId = String(payload.device_id || "");
      const devices = await dreameListDevices(cred);
      const device = devices.find(d => d.did === deviceId);
      if (!device) return json(req, { error: "Appareil introuvable" }, 404);
      await admin.from("household_dreame").update({
        device_id: device.did,
        device_name: device.name,
        device_model: device.model,
        updated_at: new Date().toISOString()
      }).eq("household_id", hid);
      await admin.from("households").update({ dreame_device_id: device.did }).eq("id", hid);
      return json(req, { ok: true, device_id: device.did, device_name: device.name });
    }

    if (action === "save_rooms" && req.method === "POST") {
      const current = Array.isArray(cred.map_rooms) ? cred.map_rooms : [];
      const incoming = Array.isArray(payload.rooms) ? payload.rooms as { id?: unknown; name?: unknown }[] : [];
      if (!incoming.length && !current.length) return json(req, { error: "Aucune pièce à enregistrer" }, 400);
      const byId = new Map(current.map(r => [r.id, r]));
      for (const row of incoming) {
        const id = clampInt(row.id, 1, 99, 0);
        const name = String(row.name || "").trim().slice(0, 40);
        if (!id || !name) continue;
        byId.set(id, { id, name });
      }
      const rooms = [...byId.values()].sort((a, b) => a.id - b.id);
      await admin.from("household_dreame").update({ map_rooms: rooms, updated_at: new Date().toISOString(), updated_by: user.id }).eq("household_id", hid);
      return json(req, { ok: true, rooms });
    }

    if (action === "save_program" && req.method === "POST") {
      const raw = (payload.program && typeof payload.program === "object" ? payload.program : payload) as Record<string, unknown>;
      const prog = normalizeProgram(raw);
      if (!prog) return json(req, { error: "Nommez le programme et choisissez au moins une pièce" }, 400);
      const list = listPrograms(cred);
      const idx = list.findIndex(p => p.id === prog.id);
      if (idx >= 0) list[idx] = prog;
      else {
        if (list.length >= 20) return json(req, { error: "Maximum 20 programmes" }, 400);
        list.push(prog);
      }
      await admin.from("household_dreame").update({ clean_programs: list, updated_at: new Date().toISOString(), updated_by: user.id }).eq("household_id", hid);
      return json(req, { ok: true, program: prog, programs: list });
    }

    if (action === "delete_program" && req.method === "POST") {
      const id = String(payload.id || "");
      const list = listPrograms(cred).filter(p => p.id !== id);
      await admin.from("household_dreame").update({ clean_programs: list, updated_at: new Date().toISOString(), updated_by: user.id }).eq("household_id", hid);
      return json(req, { ok: true, programs: list });
    }

    return json(req, { error: "Not found" }, 404);
  } catch (e) {
    console.error(e);
    if (isUnreachable(e)) {
      return json(req, { error: e instanceof Error ? e.message : "Commandes indisponibles", live_ok: false, commandable: false }, 409);
    }
    return json(req, { error: e instanceof Error ? e.message : "Erreur serveur Dreame" }, 500);
  }
}

// Version autonome pour l’éditeur Supabase : ne pas ouvrir le serveur Dreame utilisateur ici.


// Rinçage supplémentaire temporisé, à exécuter par Supabase Cron.
// - Opt-in par foyer, OFF par défaut ;
// - UNIQUEMENT pendant l'état cloud 7 (« lavage sol »), jamais en aspiration,
//   pause, nettoyage de la station, retour base, charge, ni état inconnu ;
// - pas de compteur m² supposé, aucune lecture 4/23, aucun changement de mode ;
// - verrou atomique via update conditionnel sur auto_wash_next_due_at ;
// - ne répète pas une commande cloud à l'aveugle après un timeout.
export async function dreameAutoWashTick(): Promise<Record<string, unknown>> {
  const { data, error } = await admin.from("household_dreame")
    .select("*").eq("auto_wash_enabled", true).limit(20);
  if (error) throw error;
  const results: { household: string; result: string }[] = [];
  for (const record of (data || []) as DreameCred[]) {
    const hid = record.household_id;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const interval = clampInt(record.auto_wash_interval_minutes, 4, 15, 5);
    const minutesMs = interval * 60_000;
    try {
      if (!record.device_id) { results.push({ household: hid, result: "sans appareil" }); continue; }
      const devices = await dreameListDevices(record);
      const dev = devices.find(d => d.did === record.device_id);
      // La batterie seule ne suffit pas ; ne pas envoyer si statut absent.
      const current = dev?.status ?? null;
      const patch = {
        auto_wash_last_tick_at: nowIso,
        auto_wash_last_cloud_status: current
      };
      if (!dev?.online || current !== 7) {
        // Toute interruption (station, aspiration, retour, pause) désarme le timer.
        await admin.from("household_dreame").update({
          ...patch, auto_wash_next_due_at: null,
          auto_wash_phase_started_at: null, auto_wash_count: 0
        }).eq("household_id", hid).eq("auto_wash_enabled", true);
        results.push({ household: hid, result: "hors lavage" });
        continue;
      }
      const nextAt = Date.parse(record.auto_wash_next_due_at || "");
      if (!Number.isFinite(nextAt)) {
        await admin.from("household_dreame").update({
          ...patch,
          auto_wash_next_due_at: new Date(now + minutesMs).toISOString(),
          auto_wash_phase_started_at: nowIso,
          auto_wash_count: 0
        }).eq("household_id", hid).eq("auto_wash_enabled", true)
          .is("auto_wash_next_due_at", null);
        results.push({ household: hid, result: "timer armé" });
        continue;
      }
      if (now < nextAt) {
        await admin.from("household_dreame").update(patch)
          .eq("household_id", hid).eq("auto_wash_enabled", true);
        results.push({ household: hid, result: "pas encore" });
        continue;
      }
      const lastSent = Date.parse(record.auto_wash_last_sent_at || "");
      // Garde-fou additionnel : 4 min minimales entre deux rinçages demandés.
      if (Number.isFinite(lastSent) && now - lastSent < 4 * 60_000) {
        await admin.from("household_dreame").update({
          ...patch,
          auto_wash_next_due_at: new Date(lastSent + Math.max(minutesMs, 4 * 60_000)).toISOString()
        }).eq("household_id", hid).eq("auto_wash_enabled", true)
          .lte("auto_wash_next_due_at", nowIso);
        results.push({ household: hid, result: "protection anti doublon" });
        continue;
      }
      const phaseStarted = Date.parse(record.auto_wash_phase_started_at || "");
      const sentCount = Math.max(0, Number(record.auto_wash_count) || 0);
      if (!Number.isFinite(phaseStarted) || now - phaseStarted > 2 * 60 * 60_000 || sentCount >= 8) {
        await admin.from("household_dreame").update({
          auto_wash_enabled: false,
          auto_wash_next_due_at: null,
          auto_wash_last_error: "Arrêt de sécurité : durée de lavage ou nombre de rinçages dépassé"
        }).eq("household_id", hid).eq("auto_wash_enabled", true);
        results.push({ household: hid, result: "sécurité activée" });
        continue;
      }
      // Acquisition du droit d'envoyer AVANT l'appel réseau. Si le cloud met
      // longtemps à répondre ou si Cron se chevauche, aucun doublon immédiat.
      const { data: acquired, error: claimError } = await admin.from("household_dreame")
        .update({
          ...patch, auto_wash_last_sent_at: nowIso,
          auto_wash_next_due_at: new Date(now + minutesMs).toISOString(),
          auto_wash_count: sentCount + 1,
          auto_wash_last_error: null
        })
        .eq("household_id", hid).eq("auto_wash_enabled", true)
        .lte("auto_wash_next_due_at", nowIso)
        .select("household_id");
      if (claimError) throw claimError;
      if (!acquired?.length) {
        results.push({ household: hid, result: "déjà pris en charge" });
        continue;
      }
      try {
        await dreameSendCommand(record, record.device_id, "action", {
          did: record.device_id, siid: 4, aiid: 4,
          in: [{ piid: 10, value: "2,1" }]
        });
        results.push({ household: hid, result: "rinçage demandé au cloud" });
      } catch (e) {
        const message = (e instanceof Error ? e.message : String(e)).slice(0, 180);
        await admin.from("household_dreame").update({ auto_wash_last_error: message })
          .eq("household_id", hid);
        // Ne pas refaire immédiatement : le cloud pourrait avoir reçu l'action.
        results.push({ household: hid, result: "accusé non confirmé" });
      }
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 180);
      await admin.from("household_dreame").update({ auto_wash_last_error: message,
        auto_wash_last_tick_at: nowIso }).eq("household_id", hid);
      results.push({ household: hid, result: "erreur d'observation" });
    }
  }
  return { ok: true, examined: results.length, results };
}


// Worker indépendant de la fonction utilisateur « dreame ».
// Déployez cette nouvelle fonction avec verify_jwt=false. L'accès est
// réservé à la clé serveur Supabase, jamais exposée dans Maisonnée.
// dreameAutoWashTick et ses dépendances sont intégrés dans ce fichier autonome.

// V10.6 correctif d'authentification : aucun changement aux commandes Dreame.
// L'API Supabase vérifie cryptographiquement la clé de service reçue par pg_net.
// Ceci couvre les différences possibles entre la clé legacy exposée à la fonction
// et celle qui a été enregistrée dans Vault. Ne jamais se fier aux claims seuls.
function serviceKeyClaimsMatchProject(key: string): boolean {
  try {
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    const encoded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
    const host = new URL(sbUrl).hostname;
    const projectRef = host.split(".")[0];
    return claims.role === "service_role" && claims.ref === projectRef;
  } catch (_) {
    return false;
  }
}

async function authorizedCronRequest(req: Request): Promise<boolean> {
  const received = req.headers.get("apikey");
  if (!received) return false;
  const expected = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (expected && received === expected) return true;

  // La présence de role=service_role n'est PAS une preuve : signature contrôlée
  // par PostgREST ci-dessous, avec le JWT sur apikey ET Authorization.
  if (!serviceKeyClaimsMatchProject(received)) return false;
  try {
    const response = await fetch(`${sbUrl}/rest/v1/`, {
      method: "GET",
      headers: {
        apikey: received,
        Authorization: `Bearer ${received}`,
        Accept: "application/openapi+json"
      },
      signal: AbortSignal.timeout(5000)
    });
    return response.status === 200;
  } catch (_) {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Méthode non autorisée", {status:405});
  if (!(await authorizedCronRequest(req))) {
    return new Response("Non autorisé", {status:401});
  }
  try {
    return Response.json(await dreameAutoWashTick(), { headers: {"Cache-Control":"no-store"} });
  } catch (e) {
    console.error("Dreame auto-wash tick failed:", e instanceof Error ? e.message : e);
    return Response.json({ok:false,error:"Erreur de planification"},{status:500});
  }
});
