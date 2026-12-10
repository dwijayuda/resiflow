# R0 local and staging runbook

This candidate is **not production-approved**. Do not use live customer PDFs during R0 testing. No commercial service exists yet.

## Reproduce
Use Node 22.16.0 and npm, from repo root at the exact candidate SHA.
```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
```
On Linux CI, Playwright installs system dependencies with --with-deps. The tests start a local production preview server; do not confuse this with a live deployed site. The test fixture is generated using pdf-lib and ZXing, not a real Shopee PDF. Use synthetic files only in CI and public artifacts.

Run `npm run preview -- --port 4173` then open http://127.0.0.1:4173. The production build is `dist/`; development mode is not a substitute for preview/build evidence. Do not open index.html directly via file://. The R0 shell uses the recovered DOM controller; no PWA/service worker or account integration yet.

## Static staging (owner-approved test environment only)
1. Create a staging project on an appropriate static host; no commercial backend or remote storage.
2. Build command: npm run build. Install: npm ci. Node: 22.16.0. Output directory: dist. Serve at the origin root over HTTPS, with .mjs JavaScript MIME type and normal asset routes. Never upload source root, legacy/, tests/ or customer data. No Vercel-specific deployment needed.
3. Open a new clean browser profile. Verify the app loads without console errors and the worker and local font resources return correct MIME types. Use the synthetic fixture in tests; check import, review, reload, scan, generated PDF download, backup and restore. Use the same origin when testing old browser data; a new origin cannot read it.
4. Check network panel for no external processing requests. Verify the exact build commit and preserve test results. Do not deploy production. Historical host plan superseded 2026-12-10 by [Workers Static Assets](CLOUDFLARE-ARCHITECTURE.md); no project/resource has been provisioned by this revision.

## Owner-supplied evidence
An anonymized version of the original failing 55-page kay std.pdf (or controlled local test with the original PDF and redacted evidence) and an authorized staging URL are missing. Do not publish recipient information. Keep original legacy files/backups unchanged; export before migration and scan again when old status is untrusted.

## Rollback
Keep earlier artifacts and browser backups; R0 retains the v2 IndexedDB schema. Use an origin-specific copy of old data only in a controlled test profile. Do not revert production or overwrite the user's files. No actual deployment or rollback is claimed.
