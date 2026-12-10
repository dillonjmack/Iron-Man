import { authorized, redis, hasStore } from "../lib/common.js";

// Garmin Connect Personal API (personal key from Garmin Connect account settings).
// Key exchange: POST /personalapitoken-service/personal-api/personal-api-key/token
// with "Authorization: ApiKey <key>" returns a JWT (plain text, ~24 h). Data calls
// are GETs with "Authorization: Bearer <jwt>". The API is read-only.
const BASE = () => process.env.GARMIN_PERSONAL_API_BASE_URL || "https://personal.connectapi.garmin.com";
let memToken = null;

function jwtExp(t) {
  try { return JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).exp * 1000; } catch { return Date.now() + 3600e3; }
}

async function token(force = false) {
  const now = Date.now();
  if (!force && memToken && memToken.exp - now > 3600e3) return memToken.t;
  if (!force && hasStore()) {
    const c = await redis("GET", "lb:gtoken").catch(() => null);
    if (c) { const o = JSON.parse(c); if (o.exp - now > 3600e3) return (memToken = o).t; }
  }
  const key = process.env.GARMIN_PERSONAL_API_KEY;
  if (!key) throw new Error("Set GARMIN_PERSONAL_API_KEY in Vercel > Settings > Environment Variables.");
  const r = await fetch(BASE() + "/personalapitoken-service/personal-api/personal-api-key/token", {
    method: "POST", headers: { Accept: "*/*", Authorization: `ApiKey ${key}` },
  });
  if (!r.ok) throw new Error(`Garmin key rejected (${r.status}). Check the key or create a new one in Garmin Connect.`);
  const t = (await r.text()).trim();
  memToken = { t, exp: jwtExp(t) };
  if (hasStore()) await redis("SET", "lb:gtoken", JSON.stringify(memToken), "EX", 86400).catch(() => {});
  return t;
}

async function get(path, params) {
  const qs = params ? "?" + new URLSearchParams(params) : "";
  let r = await fetch(BASE() + path + qs, { headers: { Accept: "application/json", Authorization: `Bearer ${await token()}` } });
  if (r.status === 401) r = await fetch(BASE() + path + qs, { headers: { Accept: "application/json", Authorization: `Bearer ${await token(true)}` } });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  const txt = await r.text();
  return txt ? JSON.parse(txt) : null;
}

// ---- defensive parsing: the response shapes are not documented publicly ----
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
function rows(x) {
  if (Array.isArray(x)) return x;
  if (!isObj(x)) return [];
  for (const k of ["data", "hrvSummaries", "dailySleepSummaries", "dailySummaries", "summaries", "values", "items", "activities", "activityList"]) if (Array.isArray(x[k])) return x[k];
  const arr = Object.values(x).find(Array.isArray);
  return arr || [x];
}
function find(o, names, depth = 0) {
  if (!isObj(o) || depth > 3) return undefined;
  for (const n of names) if (o[n] != null && typeof o[n] !== "object") return o[n];
  for (const v of Object.values(o)) if (isObj(v)) { const f = find(v, names, depth + 1); if (f != null) return f; }
  return undefined;
}
const dateOf = (o) => String(find(o, ["calendarDate", "date", "calendarDay", "summaryDate", "startTimeLocal"]) || "").slice(0, 10);
const num = (v) => (v == null || v === "" || isNaN(+v) ? undefined : +v);

function ymd(d) { return d.toISOString().slice(0, 10); }

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!authorized(req, res)) return;
  const days = Math.min(31, Math.max(1, parseInt(req.query.days || "14", 10)));
  const endD = req.query.end && /^\d{4}-\d{2}-\d{2}$/.test(req.query.end) ? new Date(req.query.end + "T12:00:00Z") : new Date(Date.now() + 8 * 3600e3);
  const end = ymd(endD), start = ymd(new Date(endD.getTime() - (days - 1) * 864e5));
  const warnings = [], raw = {};
  const safe = async (name, fn) => { try { const v = await fn(); raw[name] = v; return v; } catch (e) { warnings.push(`${name}: ${e.message}`); return null; } };
  try { await token(); } catch (e) { return res.status(502).json({ error: e.message }); }

  const [hrv, sleep, bb, summ, acts] = await Promise.all([
    safe("hrv", () => get(`/hrv-service/hrv/daily/${start}/${end}`)),
    safe("sleep", () => get("/sleep-service/sleep/dailySleepSummariesByDate", { startDate: start, endDate: end })),
    safe("bodyBattery", () => get("/wellness-service/wellness/bodyBattery/reports/daily", { startDate: start, endDate: end })),
    safe("dailySummaries", () => get("/usersummary-service/v2/dailysummaries", { startDate: start, endDate: end })),
    safe("activities", () => get("/activitylist-service/activities/search/activities", { start: 0, limit: 100, startDate: start, endDate: end })),
  ]);

  const ci = {};
  const put = (d, k, v) => { if (!d || v === undefined) return; (ci[d] ??= {})[k] = v; };
  for (const o of rows(hrv)) { const d = dateOf(o); put(d, "hrv", num(find(o, ["lastNightAvg", "lastNightAverage", "hrvLastNightAvg"]))); put(d, "hrv7", num(find(o, ["weeklyAvg", "weeklyAverage", "hrvWeeklyAvg"]))); put(d, "hrvStatus", find(o, ["status", "hrvStatus"])); }
  for (const o of rows(sleep)) {
    const d = dateOf(o); const s = num(find(o, ["sleepTimeSeconds", "sleepDurationInSeconds", "durationInSeconds", "totalSleepSeconds"]));
    put(d, "sleep", s ? Math.round((s / 3600) * 10) / 10 : undefined);
    put(d, "sleepScore", num(o?.sleepScores?.overall?.value ?? find(o, ["overallSleepScore", "sleepScore", "value"])));
  }
  for (const o of rows(bb)) {
    const d = dateOf(o); let v = num(find(o, ["bodyBatteryAtWakeTime", "bodyBatteryHighestValue", "highestValue", "highest"]));
    const arr = o?.bodyBatteryValuesArray || o?.bodyBatteryValues;
    if (v === undefined && Array.isArray(arr)) { const vals = arr.map((x) => (Array.isArray(x) ? x[x.length - 1] : x?.value)).filter((x) => typeof x === "number"); if (vals.length) v = Math.max(...vals); }
    put(d, "bb", v);
  }
  for (const o of rows(summ)) {
    const d = dateOf(o);
    put(d, "rhr", num(find(o, ["restingHeartRate", "restingHeartRateInBeatsPerMinute"])));
    if (ci[d]?.bb === undefined) put(d, "bb", num(find(o, ["bodyBatteryAtWakeTime", "bodyBatteryHighestValue"])));
    if (ci[d]?.sleep === undefined) { const s = num(find(o, ["sleepingSeconds"])); put(d, "sleep", s ? Math.round((s / 3600) * 10) / 10 : undefined); }
  }
  for (const d of Object.keys(ci)) { for (const k of Object.keys(ci[d])) if (ci[d][k] === undefined) delete ci[d][k]; if (!Object.keys(ci[d]).length) delete ci[d]; }

  const activities = rows(acts).filter((a) => isObj(a) && (a.activityId || a.id)).map((a) => ({
    id: a.activityId ?? a.id,
    date: String(a.startTimeLocal || a.startTime || "").slice(0, 10),
    type: a.activityType?.typeKey || a.activityType || a.sportType || "",
    name: a.activityName || a.name || "",
    min: Math.round((a.duration || a.movingDuration || 0) / 60),
    km: a.distance ? Math.round(a.distance / 10) / 100 : null,
    hr: a.averageHR ? Math.round(a.averageHR) : null,
  }));

  const out = { source: "garmin-sync", v: 1, generated: new Date().toISOString(), range: [start, end], checkins: ci, activities, warnings };
  if (req.query.raw === "1") out.raw = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, JSON.stringify(v)?.slice(0, 4000)]));
  res.status(200).json(out);
}
