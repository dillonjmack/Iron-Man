import { timingSafeEqual, createHash } from "node:crypto";

// Passcode check: every API call must send the APP_PASSCODE set in Vercel.
export function authorized(req, res) {
  const want = process.env.APP_PASSCODE;
  if (!want) {
    res.status(500).json({ error: "Set APP_PASSCODE in Vercel > Settings > Environment Variables." });
    return false;
  }
  const got = String(req.headers["x-passcode"] || "");
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(want).digest();
  if (!timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Wrong passcode" });
    return false;
  }
  return true;
}

// Upstash Redis over REST. Vercel's Upstash integration sets KV_REST_API_*.
const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOK = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const hasStore = () => Boolean(URL_() && TOK());

export async function redis(...cmd) {
  if (!hasStore()) throw new Error("No database: add Upstash Redis in Vercel > Storage.");
  const r = await fetch(URL_(), {
    method: "POST",
    headers: { Authorization: `Bearer ${TOK()}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `Redis ${r.status}`);
  return j.result;
}

export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
