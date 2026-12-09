# ResiFlow R0 — acceptance status

**R0 only, not approved.** Draft PR [#1](https://github.com/dwijayuda/resiflow/pull/1), branch `feature/r0-recovery-baseline`, planning parent `3fc60e6d491284cc9d629d12e6b3fa874919441d`. The PR head is the authoritative current candidate. No production deployment, merge or R1 work.

## Verified evidence
- All four earlier artifacts recovered in the conversation container; see [provenance](R0-RECOVERY.md). Three HTML originals committed with exact blob hashes; binary ZIP recovered and audited but not mirrored in Git. Original suite 18/18 locally (15 domain + 3 mock print); v6-shaped lifecycle double reproduced obsolete destroy error and confirmed hotfix cleanup. Local Chromium navigation/DNS blocked, so no claim of local real-library browser test.
- Actual CI at `ceafc98a9d1a88d494cc8fe98a1b79818b062ed7`, [run 48285736045](https://github.com/dwijayuda/resiflow/actions/runs/48285736045), job 148239775395: success. 16/16 core, 4/4 browser, real npm ci/tsc/Vite production build, lockfile unchanged. 55-page generated PDF import with verified QR/text, preview, reload, duplicate import, scan, 54-page 100x150 PDF output, partial operator confirmation, v2 backup restore/reload, v1 JSON recovery, v1 IndexedDB recovery without altering old DB, malformed PDF rejection. Tests blocked non-origin HTTP requests and checked no external requests. No physical output claimed. CI log reported zero npm audit vulnerabilities, not a complete security audit.
- Earlier failures retained in [recovery report](R0-RECOVERY.md); no relaxation of verification threshold. Source changed to explicit loading-task cleanup and a bounded grayscale ZXing retry; synthetic fixture changed to lossless verified PNG QR encoding. Inspecting prior CI screenshot confirmed a valid QR via independent OpenCV local decode; therefore prior full-page ZXing miss was not a text identity failure. Combined remediation passed; causal contribution of each individual change not isolated.
- **Previous implementation SHA** `64dbf63904e11be38333de64ceccc2253596c597`: [run 48285874669](https://github.com/dwijayuda/resiflow/actions/runs/48285874669), job 148240270888, success, 16/16 core + 6/6 browser. The missing-source and corrupted-backup adversarial tests passed, in addition to the four previous browser tests. The later changes in this status report are documentation-only. The [PR checks](https://github.com/dwijayuda/resiflow/pull/1/checks) are authoritative for final exact-head results; final head and CI will be recorded in the PR description to avoid an endless self-referential status commit.

## R0 continuation — autonomous verification

Implementation candidate `7a46f71a3dfcb79861378591e8de82f45a0fc1e1`, [CI run 48287585029](https://github.com/dwijayuda/resiflow/actions/runs/48287585029): both jobs terminal success.
- Verify job 148246284548: 17/17 core tests, 1/1 actual installed PDF.js 6.5.438 lifecycle test, 8/8 applicable Vite-preview browser tests (one HTTPS-only test intentionally skipped), npm ci, immutable lockfile, production build and package creation passed.
- Artifact HTTPS job 148246807127: 9/9 browser tests in 11.2s. Clean second runner downloaded the unchanged build, verified source commit and archive SHA-256, extracted only dist, served it over isolated loopback HTTPS with a disposable self-signed certificate, and tested import/recognition/reload/printing/recovery, pending-manifest cancellation, disagreement rejection and static packaging/worker MIME. This is a real static-server artifact integration test, NOT proof of any external hosting provider or trusted public TLS configuration.
- [Static build artifact](https://github.com/dwijayuda/resiflow/actions/runs/48287585029/artifacts/16275810255) SHA-256 `b4d7f06c359b5ebf7cb7b7a37caed767b04c3e9b581bc5443f08897dc802a84b`. Downloaded separately and independently rehashed locally; 193 files, 6,010,504 bytes uncompressed, only index.html, assets/ and pdf-assets/, no links or source/test directories. [HTTPS evidence](https://github.com/dwijayuda/resiflow/actions/runs/48287585029/artifacts/16274721911).
- Actual dependency reproduction now demonstrates the removed doc.destroy method throws TypeError while loading-task cleanup succeeds. Earlier mock reproduction is historical, not the sole evidence.
- Author adversarial re-audit: fixed acceptance of contradictory decoded tracking candidates (matching text plus another distinct decoded candidate). Added real text/barcode disagreement test and pending-job reload/cancel test. Network tests reject external HTTP origins, non-GET/HEAD methods, request bodies and synthetic tracking/filename canaries in URLs. These are bounded tests, not a proof of privacy or complete barcode enumeration.
- A separate file-library search did not locate the original `kay std.pdf`; no real customer data was uploaded or committed. No independent human/agent review submission was present on PR #1. Author adversarial re-audit and isolated runner evidence are not an independent reviewer sign-off.

**Proposed low-intervention acceptance decision:** accept isolated HTTPS artifact verification as the R0 staging substitute, defer the unavailable original failing document until a controlled local sample becomes available (real anonymized document corpus remains mandatory for R3), and explicitly accept the documented author adversarial review as the R0 review substitute if the owner considers it sufficient. These are proposed exceptions requiring owner approval, not automatic waivers or changes to ROADMAP.md. Public-host smoke testing remains required before release, no production deployment authorized. If the owner does not accept these substitutes, the relevant gates remain blocked.

Final documentation-only head CI must be checked via the PR description/checks; this avoids self-referential status commits.

## Gates
| Gate | State |
|---|---|
| Recover original artifacts and provenance | recovered; binary archive not mirrored |
| PDF.js lifecycle incompatibility | actual installed dependency reproduces removed API; corrected 55-page integration passes |
| Modular TS/React/Vite baseline | transitional React shell and recovered JS modules; tsc/Vite build passed |
| Pinned dependencies and lockfile | passed on cited SHA |
| Synthetic 55-page import/preview/persistence/print/restore | passed on cited SHA |
| Legacy JSON/IndexedDB recovery | passed on cited SHA |
| Adversarial missing-source/corrupted-backup | passed on latest implementation SHA |
| Real original failing document | **blocked**: kay std.pdf not provided |
| Deployed staging smoke test | isolated HTTPS artifact smoke passed; external deployment not performed; substitute requires explicit acceptance |
| Independent review and final exact-head CI | author adversarial re-audit passed; independent reviewer pending or explicit substitute acceptance; final head CI in PR checks |
| Owner acceptance | pending |

## Remaining limitations and next action
No actual Shopee carrier corpus or hardware testing, no complete RF-I01–12 proof, no .resiflow archive or offline service worker yet. R0 retains v2 working database and recovery behavior. Later-stage unresolved issues are documented; don't implement R1–R9 during R0. To minimize owner involvement, no routine setup or file upload is requested now. Owner may explicitly accept the bounded substitutions above in one decision, or retain the original gates. Real-document and physical-hardware validation are not waived for their later stages. Follow [runbook](R0-RUNBOOK.md), and stop for explicit approval.

Continuation: Continue R0 only in draft PR #1; recover actual HEAD and CI, finish open gates, no merge, production deploy, commercial features or R1.
