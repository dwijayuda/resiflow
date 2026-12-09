# ResiFlow

Local-first shipping label recovery, verification and thermal printing for Indonesian marketplace sellers.

## Product direction

A complete browser/PWA shipping workspace with customer-owned local files. Cloud services exist only to serve the application, authenticate accounts and maintain manually approved subscriptions. No shipping PDFs, recipient data, order records, tracking numbers, scan/print history or reports may leave the user's device.

Initial scope: Shopee PDF recovery, exact barcode matching, duplicate detection, selective thermal printing, batch/history management, local save/open/export/recovery. Additional document profiles and packing/dispatch workflows require evidence-based staged approval.

## Development

- [Simplified product architecture, roadmap and acceptance gates](docs/ROADMAP.md)
- [Agent instructions and regular-chat prompts](AGENTS.md)

Planning baseline only. The repository was empty before initialization; legacy ResiFlow artifacts are not yet imported. No stage is approved, no app has been deployed. R0 must recover the previous artifacts and verify actual dependencies and browser behavior.

Proposed stack: Vite + TypeScript + React, IndexedDB and portable .resiflow archives, bundled PDF.js/pdf-lib/ZXing, PWA, Firebase Hosting/Auth/Firestore for the minimal commercial layer. No single-HTML restriction, custom backend, payment gateway or DRM.
