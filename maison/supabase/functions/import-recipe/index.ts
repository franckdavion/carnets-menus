// Import de recettes par lien (foyer cloud) — même parseur que le robot (JSON-LD + Jow).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { importOne } from "./parse.js";
import { cors } from "./cors.ts";

const sbUrl = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const json = (req: Request, v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function userFrom(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = createClient(sbUrl, anon, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  return error ? null : data.user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "POST only" }, 405);
  const user = await userFrom(req);
  if (!user) return json(req, { error: "Connexion requise" }, 401);
  let body: { urls?: string[] };
  try { body = await req.json(); } catch { return json(req, { error: "JSON invalide" }, 400); }
  const urls = (body.urls || []).filter(u => /^https?:\/\//i.test(u)).slice(0, 15);
  if (!urls.length) return json(req, { error: "Aucun lien" }, 400);
  const recipes: unknown[] = [], errors: { url: string; msg: string }[] = [];
  for (const url of urls) {
    try { recipes.push(await withImage(await importOne(url))); }
    catch (e) { errors.push({ url, msg: e instanceof Error ? e.message : "Erreur" }); }
  }
  return json(req, { recipes, errors });
});

async function withImage(rec: Record<string, unknown>) {
  const url = typeof rec.image === "string" ? rec.image : "";
  if (!/^https:\/\//i.test(url)) return rec;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(url, { headers: { Accept: "image/*" }, redirect: "follow", signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return rec;
    const mime = (r.headers.get("content-type") || "").split(";")[0].trim();
    if (mime && !mime.startsWith("image/")) return rec;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 80 || buf.length > 380000) return rec;
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    rec.imageB64 = btoa(s);
    rec.imageMime = mime || "image/jpeg";
  } catch { /* l’URL d’image reste affichable dans le carnet */ }
  return rec;
}
