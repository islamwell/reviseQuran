# HifzFlow

A Quran revision companion covering surahs 63–114. Progress stays on the device by default. Optional Google sign-in enables authenticated cloud backup and restore.

## Run and verify

Requires Node 22.13+ (Node 24 LTS or newer recommended).

```sh
npm ci
npm run dev
npm test
npm run build
npm run test:runtime
npm run test:offline
```

The Vite development server serves the interface only. It does not run `/api/*`. Missing cloud services are reported as unavailable, and local revision still works. Tests use synthetic accounts and an in-memory SQLite database; they do not access a real Google account or Cloudflare database.

## Enable cloud accounts

1. Create a Cloudflare D1 database. Apply `migrations/0001_secure_sync.sql` using the D1 console or D1 migrations. Bind it to the Pages project as **DB**. Configure preview and production separately.
2. In Google Cloud, configure the OAuth consent screen and create an OAuth client with application type **Web application**. Register the exact redirect URI `https://YOUR_APP_DOMAIN/api/auth?action=callback`. The app requests only `openid email profile`; it does not request offline Google access.
3. Set these Pages environment values:
   - `APP_ORIGIN`: the exact HTTPS origin, without a path, e.g. `https://your-app.pages.dev`.
   - `GOOGLE_CLIENT_ID`: the Google web client ID.
   - `GOOGLE_CLIENT_SECRET`: an encrypted secret. Never put it in frontend code, a committed file, or chat.
4. Use `npm run build` as the Pages build command, `dist` as the output directory, and the repository root as the project directory so `functions/` is included. Set the Pages Functions compatibility flag `nodejs_compat` and compatibility date `2026-12-17`. Redeploy after configuring bindings and variables.
5. Optionally copy `wrangler.example.jsonc` to `wrangler.jsonc` and replace its placeholders to manage the same non-secret configuration in code. Do not deploy the example unchanged.
6. Test sign-in/sign-out on HTTPS; then save progress on one browser and restore it on another. Live Google sign-in is not established by the automated tests alone.

The old `USER_DATA_KV` binding is no longer used. KV cannot provide the atomic revision check used by this implementation. Cloud sync fails closed until **DB** is configured and migrated.

Official setup references: [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/), [D1 prepared statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/), [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).

## Existing progress and account migration

- Existing device progress remains available as guest progress under `hifzflow-v1.1`. The original record is retained once as `hifzflow-v1.1:legacy-backup` before validation/migration.
- The previous email/Google placeholder identities are not trusted and cannot authenticate. Legacy KV records are not automatically assigned to Google users: the old endpoint never verified their ownership.
- To move device progress into a verified account, **Export JSON** in Config before signing in, then **Import JSON** after signing in. Imports replace the progress fields in the current account, so first export any account progress you want to keep. A local pre-import recovery copy is also saved.
- Guest progress and each Google account have separate browser storage. Signing out returns to guest progress. Account drafts remain on that browser for recovery; this is not an encrypted local vault, so use a separate browser profile on shared devices.
- Invalid backups are rejected; account identities, tokens, and sync revision metadata cannot be imported as progress.
- Nine-point legacy ratings are not silently reinterpreted. Keep the exported original if validation rejects an older format.

## Sync behavior

- A secure, HTTP-only cookie contains an opaque session token; only its hash is stored server-side. Sessions expire after seven days and are revoked on sign-out. OAuth uses state binding, PKCE, a one-use callback record, and server-to-server identity retrieval.
- Every sync operation derives ownership from the session. `X-Hifz-Account` only verifies that the browser tab is still using that account; it cannot grant access. There is no shared guest upload.
- A fresh device downloads progress before writing. Offline changes remain in an account-specific draft with its base revision.
- A single conditional SQL statement accepts a save only at the expected revision. Conflicting devices require a choice in Account & Sync; neither is silently overwritten.
- **Synced** means a real successful API response was received. Offline, expired-session, missing-storage, and conflict states are shown separately. Use **Retry / Refresh Sync** to pull another device's updates while the app is open; reconnecting also triggers a retry.
- Each browser tab also keeps a durable account draft under `hifzflow-v1.1:account:ACCOUNT_ID:draft:TAB_ID`, preventing another tab from erasing its unsent edits during reload.
- Conflict resolution stores both snapshots locally under `hifzflow-v1.1:account:ACCOUNT_ID:recovery:TIMESTAMP` before applying the chosen version. These snapshots are retained until browser storage is cleared. Export current progress for a portable backup.

## Progress calculation

All current-strength displays use the same exponential estimate and 50%/80% category thresholds. Arabic and meaning ratings are stored independently. Surah strength is the mean of rated verses' combined strengths; untested verses are counted separately and are never marked mastered automatically. Selecting a known surah adds it to scope without manufacturing ratings. The last self-rating remains in the data while its estimated strength decays.

The model is a revision aid, not a measured probability of recall. The workload estimate is explicitly a one-pass estimate, not a mastery prediction. Streaks advance after a completed practice grade, not on app open. Practice modes update the selected track, and Reveal Answer works in pure-recall mode. The coverage-cycle window marks verses older than the selected number of days as overdue and prioritizes them ahead of recently reviewed verses.

## Offline reading and revision

`npm run build` generates `dist/sw.js` from the final build output, including hashed JavaScript/CSS, the Quran dataset, manifest, and local app icons. The service-worker source is `build/service-worker.js`; do not create a separate `public/sw.js` or manually list source-file URLs. The output path follows Vite's configured `build.outDir`; the app currently requires deployment at the origin root.

After one online visit finishes installing the service worker, the app can open in a fresh tab and reload offline. Arabic text, English translations, settings, and local ratings remain available. Query strings on the Quran data URL and the app's reload URL resolve to the same cached build. Audio, cloud sign-in/sync, and external web fonts still need a connection; system fonts provide the offline fallback.

Each build gets a content-derived cache version. All precached responses are verified against their build-time SHA-256 hashes, so a 404 or an HTML fallback served as JavaScript cannot produce a successful installation. A failed installation leaves the previous active worker untouched. Successful updates wait for existing app tabs to close before activation, keeping each open tab's HTML, scripts, and data on one version. Activation deletes only old HifzFlow caches, preserving other applications' caches. The existing Force Update action can also be used while online.

`npm run test:offline` builds the app and runs Chromium against a strict static server with HTTP caching disabled. It checks a fresh offline tab, repeated reloads, all 1,048 ayahs, persisted verse ratings, icons, query-string URLs, API failure responses, cache cleanup, and rejected installations for missing/mismatched assets. Install the test browser with `npx playwright install chromium`; if it is absent, the test uses installed Google Chrome. You can instead set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a compatible browser binary.

Offline availability depends on completing that initial installation and retaining the browser's site storage. Clearing site data or browser storage eviction requires another online visit.

## Remaining limitations

Reminders require a running page. Audio is streamed and is not downloaded for offline listening. Live Google credentials, D1 provisioning, and deployment must be configured before the cloud features are usable.
