# ResiFlow R0 — acceptance status

**R0 only, not approved.** Draft PR [#1](https://github.com/dwijayuda/resiflow/pull/1), branch `feature/r0-recovery-baseline`, planning parent `3fc60e6d491284cc9d629d12e6b3fa874919441d`. The PR head is the authoritative current candidate. No production deployment, merge or R1 work.

## Verified evidence
- All four earlier artifacts recovered in the conversation container; see [provenance](R0-RECOVERY.md). Three HTML originals committed with exact blob hashes; binary ZIP recovered and audited but not mirrored in Git. Original suite 18/18 locally (15 domain + 3 mock print); v6-shaped lifecycle double reproduced obsolete destroy error and confirmed hotfix cleanup. Local Chromium navigation/DNS blocked, so no claim of local real-library browser test.
- Actual CI at `ceafc98a9d1a88d494cc8fe98a1b79818b062ed7`, [run 48285736045](https://github.com/dwijayuda/resiflow/actions/runs/48285736045), job 148239775395: success. 16/16 core, 4/4 browser, real npm ci/tsc/Vite production build, lockfile unchanged. 55-page generated PDF import with verified QR/text, preview, reload, duplicate import, scan, 54-page 100x150 PDF output, partial operator confirmation, v2 backup restore/reload, v1 JSON recovery, v1 IndexedDB recovery without altering old DB, malformed PDF rejection. Tests blocked non-origin HTTP requests and checked no external requests. No physical output claimed. CI log reported zero npm audit vulnerabilities, not a complete security audit.
- Earlier failures retained in [recovery report](R0-RECOVERY.md); no relaxation of verification threshold. Source changed to explicit loading-task cleanup and a bounded grayscale ZXing retry; synthetic fixture changed to lossless verified PNG QR encoding. Inspecting prior CI screenshot confirmed a valid QR via independent OpenCV local decode; therefore prior full-page ZXing miss was not a text identity failure. Combined remediation passed; causal contribution of each individual change not isolated.
- **Latest implementation SHA** `64dbf63904e11be38333de64ceccc2253596c597`: [run 48285874669](https://github.com/dwijayuda/resiflow/actions/runs/48285874669), job 148240270888, success, 16/16 core + 6/6 browser. The missing-source and corrupted-backup adversarial tests passed, in addition to the four previous browser tests. The later changes in this status report are documentation-only. The [PR checks](https://github.com/dwijayuda/resiflow/pull/1/checks) are authoritative for final exact-head results; final head and CI will be recorded in the PR description to avoid an endless self-referential status commit.

## Gates
| Gate | State |
|---|---|
| Recover original artifacts and provenance | recovered; binary archive not mirrored |
| PDF.js lifecycle incompatibility | actual 55-page integration passed at cited SHA; old failure reproduced only with v6 API-shaped double |
| Modular TS/React/Vite baseline | transitional React shell and recovered JS modules; tsc/Vite build passed |
| Pinned dependencies and lockfile | passed on cited SHA |
| Synthetic 55-page import/preview/persistence/print/restore | passed on cited SHA |
| Legacy JSON/IndexedDB recovery | passed on cited SHA |
| Adversarial missing-source/corrupted-backup | passed on latest implementation SHA |
| Real original failing document | **blocked**: kay std.pdf not provided |
| Deployed staging smoke test | **blocked**: no owner-approved staging URL/project |
| Independent review and final exact-head CI | author adversarial tests passed; independent review pending; verify final docs-only head in PR checks |
| Owner acceptance | pending |

## Remaining limitations and next action
No actual Shopee carrier corpus or hardware testing, no complete RF-I01–12 proof, no .resiflow archive or offline service worker yet. R0 retains v2 working database and recovery behavior. Later-stage unresolved issues are documented; don't implement R1–R9 during R0. Provide anonymized real failing PDF or controlled operator evidence and an authorized staging environment. Follow [runbook](R0-RUNBOOK.md), resolve exact-head failures, record review, and stop for explicit approval.

Continuation: Continue R0 only in draft PR #1; recover actual HEAD and CI, finish open gates, no merge, production deploy, commercial features or R1.
