# ResiFlow development status — R2 candidate

## Approved baselines
- R0 at 2c4f6ad4a4222d59667f9d4e3278ef23b2405419, [PR #1](https://github.com/dwijayuda/resiflow/pull/1), [CI](https://github.com/dwijayuda/resiflow/actions/runs/48288046267): isolated HTTPS and author review accepted as bounded substitutes; original failed PDF deferred.
- R1 at 0c6d16ea5145a13360f5fc6af3ab79134a19ddd1, [PR #2](https://github.com/dwijayuda/resiflow/pull/2), [CI](https://github.com/dwijayuda/resiflow/actions/runs/48292184884): owner explicitly accepted author adversarial review and separate computational cross-check as bounded substitutes. Later real-document, hardware, security and deployment gates not waived. Both PRs remain unmerged.

## Current stage
R2 only, [draft PR #3](https://github.com/dwijayuda/resiflow/pull/3), feature/r2-local-workspace, stacked on exact R1 parent. No R3 classification, scan/print integration, commercial services or PWA service worker. No merge or deployment. See [WORKSPACE-FORMAT.md](WORKSPACE-FORMAT.md).

## Implementation
- Restricted versioned ZIP32 STORE, binary source PDF data, CRC32, SHA-256, canonical compact manifest, strict field/reference/replay validation, resource limits and exportability bound.
- Profile-keyed IndexedDB records/binaries, atomic revision CAS, append-only reference history, restored copies, commit receipt and file checkpoint separation. Imported operational claims quarantined, inspection/export allowed.
- React workspace panel, local profiles, create/add batch/import unresolved source, restore/open, Save/Save As and download fallback; direct write uses exclusive handle where supported and fingerprint/read-back verification. Optional persistence request.
- Legacy v1/v2 JSON and v2 database migration retains original PDFs and untrusted claim metadata, does not modify source or infer verified/printed/found status.
- Old operational controller and DB intentionally separate; new profile isolation applies only to R2 store. Full runtime migration proceeds in later scoped stages.
- No dependency additions. No external credentials or customer records.

## CI history
- [48294150802](https://github.com/dwijayuda/resiflow/actions/runs/48294150802), initial candidate: four jobs passed; primary 39 core, 1 installed dependency, 13 browser (one intentional HTTPS-only skip). Firefox and WebKit fallback passed.
- [48294458094](https://github.com/dwijayuda/resiflow/actions/runs/48294458094): expanded tests blocked by extensionless Node import; corrected.
- [48294638472](https://github.com/dwijayuda/resiflow/actions/runs/48294638472): 45 core and dependency/build passed; 14 browser passed, one skipped, one failed on corrupted migration error ordering (PDF parser rejected before expected checksum error). Fixed to check hash before parse.
- [48295451038](https://github.com/dwijayuda/resiflow/actions/runs/48295451038), commit 54bd5e22e7b70a87637ef72d09436fa7d2116b33: primary 45/45 core, 1/1 dependency, 16/16 applicable browser tests (one HTTPS-only skip), build passed. Added real PDF page-count rejection and quarantine export. Later archive size safeguard and docs require final exact-head verification. See PR body for final counts and terminal outcomes.

## Acceptance gate matrix
| Gate | Candidate evidence and limitations |
|---|---|
| Byte/hash/state roundtrip | tests/r2-format.test.mjs, r2 browser fallback |
| Archive corruption/truncation/bomb/path | ZIP/manifest unit tests, actual atomic restore rejection; no compression supported |
| Interrupted save/restore, quota failure | actual IDB abort and injected QuotaExceededError; not actual disk-full/power loss |
| Concurrent tabs | browser stale write rejection and reload retry |
| Cross-browser download fallback | Chromium/Firefox/WebKit CI, final exact-head pending |
| Offline recovery | already-loaded app export; full offline startup/R6 service worker later |
| Read/export without membership | no account requirement, quarantine export tests |
| Migration | actual v2 database and JSON, v1 JSON, status reset/provenance; old DB unmodified |
| Direct file checkpoint | actual browser writable OPFS handle with injected picker; external native chooser and OS interference not manually tested |
| Independent review | author design and adversarial tests only, separate review outstanding |
| Exact-head CI | record final candidate and terminal outcomes in PR body (avoid self-referential status commits) |
| Owner acceptance | pending |

Remaining scope and risk: reference-state integrity does not prove physical events; bounded archive does not establish arbitrary PDF resource safety, memory benchmarks, true offline cold start, hardware or account security. Real document, printer/scanner, real-device, release verification remain later gates. Stage decision: continue R2 if any exact-head check or required evidence fails; request explicit owner decision before R3. No automatic waiver. No production deployment.
