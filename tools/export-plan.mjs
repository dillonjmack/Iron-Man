// Writes the base plan (today + 14 days) as Markdown, using the app's own plan code.
// Usage: node tools/export-plan.mjs <out.md> [YYYY-MM-DD]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const [out, start] = process.argv.slice(2);
let html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const i = html.lastIndexOf('</script>');
html = html.slice(0, i).replace(/\}\s*$/, "window.__dp=d=>dayPlan(d);window.__ph=d=>phase(d).label;window.__add=add;}\n") + html.slice(i);
fs.writeFileSync('/tmp/plan-export.html', html);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage();
await p.goto('file:///tmp/plan-export.html');
const t0 = start || new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const rows = await p.evaluate((t0) => { const o = []; for (let k = 0; k <= 14; k++) { const d = window.__add(t0, k); o.push([d, window.__ph(d), window.__dp(d).map(s => ({ t: s.t, s: s.s, m: s.m }))]); } return o; }, t0);
await b.close();
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const name = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength', mobility: 'Prehab', rest: 'Rest', test: 'Appointment/test', race: 'Race', rugby: 'Rugby', other: 'Other' };
let md = `# Current training plan\n\nToday and the next 14 days, as planned in the IronMan (Langkawi Build) app. Updated ${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} SGT.\nThe app may also shorten or soften a session on the day itself, based on readiness, knee pain or training load; those day-of changes are not listed here.\n`;
for (const [d, ph, ss] of rows) {
  const dt = new Date(d + 'T12:00:00Z');
  md += `\n## ${DOW[dt.getUTCDay()]} ${d} (${ph})\n`;
  for (const s of ss) md += `- ${s.t}: ${name[s.s] || s.s}${s.m ? `, ${s.m} min` : ''}\n`;
}
fs.writeFileSync(out, md);
console.log(md);
