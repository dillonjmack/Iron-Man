# Langkawi Build

Adaptive Ironman training app (IRONMAN Malaysia, Langkawi, Nov 2028). It installs to your phone's home screen as an app (PWA) and syncs with Garmin through the Garmin Connect **Personal API**.

- **Today**: readiness ring (HRV, sleep, resting HR, Body Battery, soreness, energy) and today's sessions, adapted to your data.
- **Calendar**: month plan from Dec 2026 to race day. Tap a day or session for its structure, zones, log and move.
- **Trends**: weekly planned against done, 28-day readiness and HRV, season timeline.
- **Adaptation**: low readiness strips intensity or shortens sessions, knee pain caps or swaps runs, load spikes trim the next 3 days, and consistency progresses or trims next week.

## Deploy on Vercel (about 10 minutes, free)

1. Go to https://vercel.com/new, sign in with GitHub, and import **langkawi-build**. Framework preset: **Other**. Leave the build settings empty. Click Deploy.
2. In the project, open **Storage**, choose **Upstash for Redis** (free plan), create a database, and connect it to the project. That adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
3. In **Settings > Environment Variables**, add:
   - `GARMIN_PERSONAL_API_KEY`: your key from Garmin Connect (Account settings > Personal API).
   - `APP_PASSCODE`: any passphrase. The app asks for it once on each device.
4. **Deployments > ... > Redeploy** so the new variables take effect.
5. On your phone, open the `.vercel.app` URL in Safari, tap Share, then **Add to Home Screen** (on Android: Chrome menu, then **Install app**). Enter your passcode.

The key never reaches the browser: `/api/garmin` exchanges it for a 24-hour token on the server. Every API route requires the passcode.

## Debugging Garmin sync

The Personal API's response formats aren't fully documented, so parsing is defensive. If a metric is missing after a sync, open
`https://<your-app>.vercel.app/api/garmin?days=3&raw=1` with the header `x-passcode`, or share the `warnings` list from the browser console (`Garmin:`).

## Files

- `public/index.html`: the whole app (plan generator, adaptation engine and UI).
- `api/garmin.js`: Garmin Personal API sync, which is read-only.
- `api/data.js`: per-month storage in Upstash Redis.
- `public/sw.js`, `manifest.webmanifest`, icons: installable app and offline shell.
