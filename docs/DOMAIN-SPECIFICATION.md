# R1 domain and architecture specification v0.1

R0 owner accepted exact commit 2c4f6ad4a4222d59667f9d4e3278ef23b2405419, including isolated HTTPS artifact verification and author adversarial review as bounded R0 substitutes. Original kay std.pdf deferred, not validated. R3 real documents, R4/R5 hardware and later public-host verification remain mandatory. R1 only; no production merge or deployment. Stacked PR targets the unmerged R0 branch. R0 runtime stays unchanged. Reference model is executable but is not an implemented R2 storage or R3/R4/R5 engine.

## Support matrix frozen for design (not production claims)

| Scope | R0 evidence | R1 target / gate |
|---|---|---|
| Chromium desktop HTTPS/localhost | actual synthetic 55-page PDF and QR | primary Windows Chrome/Edge, real device R8 |
| Firefox/WebKit | none | export/reopen fallback; test R8; unsupported capabilities explicit |
| Android Chrome | none | camera and file fallback, R4/R8 |
| 100 x 150 mm single-page SPX-like text + barcode | synthetic only | first supported profile after real Shopee corpus R3 |
| A4 multiple labels, rotated, multipage, image-only | no verified profile | explicit unresolved unless validated at R3; never infer continuation |
| PDF encrypted/malformed, unsupported carrier | malformed rejected | refuse or unresolved; no guesses |
| USB wedge/manual, native and ZXing decoder | synthetic typed input/ZXing only | USB/camera hardware R4; native completeness never assumed |
| Thermal 100 x 150 | 54-page synthetic output dimensions | actual identity/content validation and 203/300 DPI hardware R5 |
| Storage | R0 IndexedDB and JSON recovery | R2 file archive, checkpoint and recovery; PWA R6 |
| Packing/dispatch/returns | none | distinct later modules, no scan-implies-dispatch |
| Commercial | none | Google login/manual approval R7 only |

Reference test host: GitHub Actions ubuntu-latest, Node 22.16.0, pinned Playwright Chromium. Not performance reference hardware: freeze measured Windows/Android specifications before R6/R8 benchmarks. Current import bounds: 50 MiB/PDF, 500 pages/PDF, 1500 pages/batch, 200 MiB legacy backup. R1 region model adds 64 rectangular regions/page as a design resource limit; unsupported segmentation remains whole-page unresolved. No new production support claims.

## Identities and state
- Workspace ID identifies a local workspace; batch ID scopes a reconciliation. Source identity is SHA-256 of exact bytes (collision resistance assumed, verify bytes at adapter). Same hash in a different batch is permitted. Same hash in one batch is a no-op; source content and interpretation are different concepts.
- Region ref is JSON pair [document hash, region ID], not concatenated text, local to a batch. A source page is the normalized displayed CropBox with rotation applied by future parser, x right/y down, half-open integer rectangles [x0,y0,x1,y1] in [0,10000]^2. A partition is finite, positive-area, nonoverlapping, bounded, with exact summed area equal to full page; this proves geometric coverage under rectangular model, not semantic content recognition. Background explicitly nonlabel with reason; a verified duplicate or other intentionally omitted label is excluded with a reason (not misclassified as background); unresolved regions remain accounted for; each component belongs to exactly one unit. Quantization must conservatively preserve content or mark unresolved. Multiple pages may group only with verified evidence; reference model restricts group to one source document. Future extension requires new reviewed model.
- Shipment identity (carrier namespace, canonical tracking code), not order ID or SKU. Exact uppercase ASCII 8–32 alphanumeric including digit is a provisional envelope, not authoritative carrier specification. R3 freezes profile-specific grammar/normalization and candidate extraction; no substring or broad token aliases. Two distinct units with same canonical identity are conflict, even if both individually verified. Automatic approval requires complete evidence enumeration, unique printed and unique decoded identity agreeing; if decoder can find only one of many, completeness is unknown, not true. Manual approval requires explicit reason and inspection. A region/unit can be unresolved without fake identity.
- Unit = required component group, not a claim about parcel contents. Physical observation of a single verified unique label establishes that component only; grouped components require explicit all-region attestation. Presence and successful printing are independent facts; neither implies dispatch or packing. In R1 reference model observations are whole-unit attestations only; individual component observations may be introduced at R4 with proven completeness. No cross-device coordination.
- Session open = candidates unobserved, not missing; close requires explicit operator action and every region resolved or explicitly excluded with reason, no duplicate identity, nonempty unit set. Reopen is explicit, no pending job. Import/classify/scan allowed open only; reclassification of units with physical or print history refused until a future audited invalidation design. Empty/nonlabel-only batch cannot close in reference model.
- Eligible missing set M = verified resolved units minus physically found and physically confirmed printed, only after closure. Print plan chooses nonempty unique subset G_requested of M at exact revision; snapshot immutable entries of unit/identity/regions. At most one active job per batch. Generated G = entire planned set only after actual bytes, ordered one output page/component, matching identity and content validation. Fail entire job if any absent, reordered, mismatched, or unverified; no partial artifact acceptance in first profile. Confirmation C subset G requires explicit attestation of physically complete units; partial confirmation opens an unresolved physical recheck for all unconfirmed units. Planned jobs can cancel/interrupt without physical ambiguity; generated jobs cancel/interrupt into uncertain units and reopen the session. No confirmation implied. A complete all-present/all-absent recheck with reason is required for each uncertain unit before closing; mixed or unknown component outcomes remain blocked until R5 supports safe component-level recovery. Reopening cannot mutate historical manifest. Browser afterprint event is not evidence. No automatic retry of an uncertain physical print: operator resolves state before reprinting. R5 must define evidence-backed retry/undo and safe partial-page handling.
- Domain transition is pure on a clone, validates input and output, scopes envelope to batch and expected revision. Duplicate import/observation returns unchanged revision. Applied command increments revision and records a detached command with that revision. The reference history oracle reconstructs from genesis and compares complete structural state; it detects inconsistent snapshots, not a coherently forged journal or actual physical truth. Reference proof check is conditional on trusted adapters: generated output claims require actual byte validation, observation/confirmation is operator attestation not proof physical event, checksums do not authenticate human claims. Raw archives or arbitrary JSON must never be passed as trusted state; R2 validates provenance and cross references, treats unknown old claims conservatively. Reference model does not establish real atomic I/O.

## State transitions
| Command | Preconditions | Result |
|---|---|---|
| import | open, no active job, validated unresolved partition | append source, hash duplicate no-op |
| classify | open, no active job, no history on replaced unit | replace partition and component ownership |
| observe | open, exact unique identity, single region | found, repeat no-op |
| attest | open, unique identity, complete region set, reason | found |
| recheck | open, uncertain unit, exact all-region set, unique identity, reason | all-present or all-absent, remove uncertainty |
| close | open, no unresolved/conflicts/uncertainty, nonempty | closed |
| reopen | closed, no active job, reason | open |
| plan | closed, selected subset M, unique job | planned |
| generate | matching planned ID, valid artifact hash and complete output proof | generated |
| confirm | matching generated ID, nonempty unique subset, reason | terminal confirmed/partial, update printed; partial opens uncertainty |
| cancel/interrupt | active job, reason | terminal, no new printed; generated outcome uncertain |

Invalid command leaves prior state unchanged. Terminal states have no active transition. No batch delete/archive or retention policy modeled in R1; R2 must preserve audit/provenance for user-authorized deletion and explicit reset. No implicit automatic printing.

## Invariant traceability
| ID | R1 reference / evidence | Existing runtime / deferred implementation gate |
|---|---|---|
| I01 | identity evidence, unique match, conflicts and tests | R0 bounded single-decode, complete enumeration R3 |
| I02 | partition, ownership, gaps/overlap properties | R0 whole pages only, regions R3 |
| I03 | hash duplicate no-op, test | R0 actual duplicate import; actual byte hash R2/R3 |
| I04 | envelope batch/revision test | R0 batch isolation and revision CAS; multi-tab R2 |
| I05 | output ordered completeness and proof rejection | R0 missing-source browser regression; byte/content R5 |
| I06 | generated-only confirmation, subset property, provenance | R0 manifest/partial/cancel browser tests; actual physical R5 |
| I07 | pure proposed transition, commit receipt contract | R0 transaction complete; fault injection R2 |
| I08 | history replay consistency oracle and validate-before-commit contract; no raw restore in model | R0 damaged backup regression; schema/provenance/archive atomicity R2 |
| I09 | close/missing blocked for unresolved/conflict | R0 review gating/disagreement browser; R3 complete parser |
| I10 | single-region observation vs full attestation | R0 guard; hardware/queued scans R4 |
| I11 | output proof must match identity, order and content attestation | R0 dimensions only; real barcode/content verifier R5 |
| I12 | active lock/cancel/interrupt, explicit physical recheck and stale revision | R0 pending reload/cancel; R2/R5 crash/fault recovery |

Tests: tests/r1-domain.test.mjs, tests/core.test.mjs, tests/dependency, tests/browser. Exhaustive bounded subset enumeration is not a mathematical proof for all inputs; trusted transition model separate from actual implementation. All 12 invariants are mandatory; missing adapter evidence is not declared passed.

## Architecture and decisions
Single SPA static build, no new packages. Domain reference is independent of DOM, PDF, storage, network. Ports in src/domain/ports.ts. Application layer will orchestrate parse -> proposed transition -> local atomic commit -> UI receipt. Local repository CAS covers snapshot and bytes in one transaction, oncomplete before reporting success (not proof of disk survival). Separate immutable file checkpoint; download-offered not equal saved. R2 validates bounded archive manifest, hashes, references, revision and migration with staged commit; preserve original backup. Browser storage can be evicted. Choose IndexedDB + portable ZIP, OPFS only if profiling justifies; no raw SQLite WASM or native service initially. File System Access is optional; download/open universal fallback. Worker parses bytes, not remote URLs; PDF.js loading-task lifecycle preserved. Output PDF bytes never remote. No service worker until R6.
Commercial adapter future only: Firebase classic Hosting/Auth/Firestore for minimal cloud; no Functions, Storage, payment SDK, backend, DRM or device binding. Auth and membership port accepts only allowlisted commercial fields; do not pass workspace ID, operational metadata or arbitrary objects. Use explicit mapping and runtime schema validation at R7; TS types alone don't prevent extra fields. Same origin simplifies app, CSP restricts destinations, account layer separate from processing. Static dist can move host without changing local engine; origin migration requires explicit user file transfer.
Alternatives rejected for current scope: SaaS processing/storage (privacy and cost), desktop native (deployment friction), single HTML (dependency reproducibility), full event-sourced database (complexity; append-only reference command history for bounded design evaluation; R2 chooses persisted journal/snapshot retention), Firebase commercial integration now (unauthorized). Firebase free-tier quotas/terms must be rechecked at R7; no provider account or costs incurred. Sources verified 2026-12-09: https://firebase.google.com/terms, https://firebase.google.com/docs/hosting/usage-quotas-pricing, https://firebase.google.com/docs/projects/billing/firebase-pricing-plans, https://firebase.google.com/docs/firestore/security/rules-conditions, https://firebase.google.com/docs/firestore/manage-data/transactions, https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/complete_event, https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria, https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFDocumentLoadingTask.html. Terms review is not legal sign-off.

## Integration boundary
R0 controller intentionally unchanged: no migration of operational data in R1. R2 starts from approved R1 contract; define compatibility conversion from v2 record to unresolved/attested provenance, not silently preserve unsupported verified/printed claims. Do not wire prototype into operator UI until storage/parse/print adapters pass respective stages.

### R5 extension — correction and download offer
The R5 branch extends the accepted reference transitions without rewriting the accepted branch. `offer` records a single application download offer for a generated job before the browser side effect; it is not proof of delivery or printing. The live workspace requires this offer before accepting a new operator confirmation; historical domain confirmations without offers retain their replay semantics. `undo-confirm` requires the current confirmed job, a selected confirmed unit, explicit reason and no active job. It retains historical confirmations/artifacts, removes current printed/found evidence for that unit, opens reconciliation and marks it uncertain. Only explicit complete all-absent recheck and session close permit a new plan; all-present recheck prevents reprint. Old confirmations and duplicate offers cannot be replayed; current printed status derives from the chronological confirmation/correction ledger. External PDF copies cannot be revoked; mixed physical outcomes require manual resolution. No physical evidence is inferred.
