# R2 adversarial review — author and computational evidence

Review scope: new local workspace codec, schema, browser store, file port, migration and UI. Not an independent human/agent review. R0 and R1 review substitutions were stage-specific; owner has not accepted R2 substitutes yet.

| Finding or attack | Disposition | Evidence |
|---|---|---|
| Corrupt legacy data hits parser before checksum | fixed: validate expected source digest first | actual v2 browser migration negative test |
| Stale file event during busy refresh | inputs disabled, tests wait for completed receipt; no silent rollback assertion relaxation | CI 48295821669 failed, 48296126334 primary passed |
| ZIP decoder/writer sharing same error | independent Python standard ZIP reader for actual Chromium export and SHA-256 metadata/PDF check | final CI interop step |
| Portability tested only within individual browsers | same Chromium export transferred to separate Firefox/WebKit runners, reopened and re-exported | final CI cross-engine test |
| Metadata size fits alone but not complete portable manifest | pre-commit bound includes actual manifest and exact STORE overhead | manifest boundary test |
| False historical claims with recomputed checksums | replay consistency only; all non-import histories quarantined and exportable, no trust promotion | unit tests and real browser |
| Malformed PDF with plausible archive metadata | page count checked on restore, no commit on mismatch | real PDF fixture |
| Aborted metadata/blob writes, quota and stale revisions | IDB rollback, injected quota, CAS and stale-tab test | real browser tests |
| File save races/denied access | exclusive writer where supported, pre-write fingerprint, read-back hash and revision CAS; no checkpoint on failure | native OPFS file API, injected denial/interruption/external edit |
| Storage eviction | explicit local archive, optional persistence request, no permanent-disk claim | design and operator UI |
| Profile selection | local accidental separation only; explicitly separate legacy controller | browser isolation test |
| Offline use | browser export and restore after app already loaded, dependent on available processing assets; no offline cold-start claim | final browser test |
| ZIP bomb / traversal | only bounded STORE, exact paths and contiguous entry offsets, no filesystem extraction | unit adversarial tests |

Remaining limitations: native OS desktop picker interaction is not exercised; actual file API was used with an OPFS handle, external chooser/permissions exercised using test doubles. Physical power loss, OS interference, full-browser cold-start offline, low-memory large corpus, full operational integration, security review and production deployment are later or manual evidence. Metadata replay can be expensive at bounds; R3/R8 must measure resource use and add timeouts/worker containment as appropriate. R2 storage adapter assumes trusted caller; R3–R5 must produce real evidence for typed operational commands. No guarantee of archive authenticity or broad privacy noninterference. Direct save does not synchronize with unrelated native OS writers. Existing v2 status remains untrusted; migration does not delete old source DB. No commercial backend, no shipping upload.

No independent reviewer sign-off; author review and computational verification can be proposed as bounded substitutes only after exact-head CI success. Native desktop chooser test may likewise be deferred explicitly to R8, not claimed performed. No self-approval or R3 start.
