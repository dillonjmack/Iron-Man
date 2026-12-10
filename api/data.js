import { authorized, redis, readBody, hasStore } from "../lib/common.js";

// Documents: "profile" {settings, moves} and "m-YYYY-MM" {ci, log, act}.
const DOC = /^(profile|m-\d{4}-\d{2})$/;
const key = (d) => `lb:${d}`;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!authorized(req, res)) return;
  if (!hasStore()) return res.status(200).json({ store: false });
  try {
    if (req.method === "GET") {
      const docs = String(req.query.docs || "").split(",").filter((d) => DOC.test(d)).slice(0, 24);
      const out = { store: true };
      if (docs.length) {
        const vals = await redis("MGET", ...docs.map(key));
        docs.forEach((d, i) => (out[d] = vals[i] ? JSON.parse(vals[i]) : null));
      }
      return res.status(200).json(out);
    }
    if (req.method === "POST") {
      const { doc, patch } = await readBody(req);
      if (!DOC.test(doc || "") || !patch || typeof patch !== "object") return res.status(400).json({ error: "Bad request" });
      const raw = await redis("GET", key(doc));
      const cur = raw ? JSON.parse(raw) : {};
      for (const [sec, vals] of Object.entries(patch)) {
        if (!/^(settings|moves|ci|log|act)$/.test(sec)) continue;
        if (sec === "settings") { cur.settings = vals.v; continue; }
        cur[sec] ??= {};
        for (const [k, v] of Object.entries(vals || {})) {
          if (v === null) delete cur[sec][k];
          else cur[sec][k] = v;
        }
      }
      await redis("SET", key(doc), JSON.stringify(cur));
      return res.status(200).json({ doc, data: cur });
    }
    res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}
