# R1 threat model and architecture review

**2026-12-10 commercial architecture amendment:** original R1 review below retains historical evidence; current future commercial design uses [Workers + D1](CLOUDFLARE-ARCHITECTURE.md). No R1 acceptance or code is changed. R7 must verify new trust boundaries, not treat old Firebase rule review as evidence.

Review boundary: design and reference model only, author adversarial review; no independent reviewer sign-off. All R0 runtime remains unchanged. This review does not certify production security. R1 acceptance still requires explicit owner approval; independent review remains a gate unless explicitly accepted as a bounded substitute. R0 approval exceptions do not carry forward.

## Assets and trust
Shipping PDF bytes, recipient/order/label data, filenames, scans, print jobs, reports, archive and diagnostic data are local-only. Cloud holds only account UID/email, membership dates/status, minimal manual payment reference and admin audit. Customer owns files; account expiry cannot remove inspection/export. Threat actors: malformed untrusted input, accidental operator error, concurrent tabs, compromised update/dependency, hostile web origin, unauthorized cloud user, stolen admin account. Client-side paywall manipulation explicitly accepted; protecting real cloud accounts and admin rights is not optional.

| Threat | Design mitigation | Evidence required later |
|---|---|---|
| Wrong label association | exact carrier identity, complete evidence, conflicts unresolved, manual reason | R3 unseen real corpus, negative fixtures |
| Malformed/huge PDF or archive | bounded bytes/pages/regions, worker timeout/cancel, no eval, no URL fetch, ZIP bomb/path checks | R2/R3 fuzz/resource tests |
| Duplicate or omitted source | complete partition, ownership, hash, immutable output manifest | R3/R5 actual bytes |
| False success from print | output checks and physical attestation, interruption uncertain | R5 hardware |
| Transaction aborted/quota/race | compare-and-swap snapshot + blobs; await complete before UI; fail closed | R2 fault injection/multi-tab |
| Forged archive history | hashes not signatures; explicit source provenance, untrusted historical assertions; never infer dispatch | R2 migration and adversarial restore |
| Origin storage eviction | explicit file checkpoint, portable file, warn before clearing; browser commit not durable disk guarantee | R2 recovery |
| Data exfiltration | self-host dependencies, strict CSP, no telemetry, allowlisted commercial requests, synthetic network canaries including same-origin | R8 network review; no mathematical noninterference claim |
| Malicious app update/XSS | pinned deps, reviewed artifacts, no raw untrusted HTML, CSP, release rollback | R8 review and dependency audit |
| Malicious spreadsheet fields | safe escaping for CSV export | R6 tests |
| Account cross-access | separate local profile/workspace, close on signout, explicit owner files; not OS-level isolation | R7/R8 cross-account tests |
| Self-upgrade/role escalation | Worker deny-by-default primary D1 session/role checks and write-boundary guards, owner-only admin bootstrap, strict fields | R7 actual local Worker/D1 and staging adversarial tests |
| Duplicate manual payment | unique operation/reference and conditional atomic D1 approval + audit, committed receipt; failed predicate cannot produce audit | R7 actual D1 transaction/idempotency/concurrency tests |
| Admin account compromise | MFA, minimal privileges, revocation/audit; no credentials in client | R7 operational check |
| Offline membership stale | cache scoped environment/UID, max 7 days and paid-through; authoritative denial and logout generation supersede older responses, conservative clock; no deletion | R7 clock/expiry/outage and multi-tab ordering tests |
| Customer data in repository/CI | synthetic fixtures only, no upload of real PDFs; redacted evidence | every stage |

## Adversarial design review findings
1. R0 fallback decoder may see only one barcode; agreeing text plus one decode cannot prove complete enumeration. R1 automatic approval requires explicit complete-evidence attestation, R3 must establish that premise from actual profile and decoder. No universal carrier coverage claim.
2. R0 source page ownership does not distinguish multiple labels on one page. R1 reference partitions rectangles with integer area and disjointness, component ownership; semantic content remains R3.
3. R0 v2 backup restores structurally valid claims (checksums do not authenticate status). R1 raw archive not trusted, R2 must validate/migrate claims and preserve original files. No executable restore implementation in R1.
4. A manifest dimensions check is insufficient to establish identity or crop safety. R1 output proof requires every region in order, identity and content attestation; R5 must generate proof from bytes, not UI booleans.
5. Physical scan != complete group != dispatch. R1 single-region observe or complete explicit group attestation; R4 must handle queued input and individual component observations.
6. Mutable domain state is not security enforcement. Reference transitions validate and clone; typed ports are contracts, not runtime network filters. CAS and actual receipt needed at R2; allowlist and Worker/D1 server authorization at R7. No attempt at client DRM.
7. Current production UI remains R0. Avoid migrating unproven data in architecture phase. Future integration is staged and cannot use reference-model properties as substitute for browser and hardware evidence.

## Review disposition
Architecture favors one static app and a minimal commercial adapter after local engine, with no shipping cloud data. Historical Firebase recommendation superseded by the separate Cloudflare design proposal; no new security claim. Separate core/ports supports testability and host portability. The design intentionally narrows group scope to one document, rectangular regions and complete-unit attestation; exceptions must be explicit. The review is performed by the implementation assistant, not independent. Independent reviewer should inspect exact candidate, reference model edge cases, contract gaps and test assumptions. No R1 self-approval. No market interview or customer evaluation claimed.

## R7 Cloudflare-specific threats (required future evidence)
| Threat | Mitigation | Gate |
|---|---|---|
| OIDC injection, replay, mutable email linkage, key confusion | exact issuer/audience/sub/state/nonce/PKCE/JWKS validation with maintained library, one-time challenge, no email linking | R7a runtime review/R7b negative crypto tests/R7c actual login |
| Session theft/fixation/CSRF or stale admin | hashed opaque sessions, host-only secure HttpOnly cookie, expiry/rotation/revoke, CSRF + Origin, enabled actor/role and verified auth_time freshness inside mutation; no iat proxy or offline admin | R7b actual D1/browser tests and R7c provider freshness |
| Conditional SQL no-op, concurrent payment, audit loss | constraints/guarded atomic mutation, fixed short-lived server preview and one immutable receipt; reauthorized exact retry returns receipt before stale-preview check; stale/duplicate reject, failure injection | R7b real D1 tests |
| Edge stale data or cached authenticated response | primary reads only, no KV authority/read replicas, no-store and no API service-worker/CDN caching | R7b/c route/cache tests |
| Worker first / static fallback bypass | explicit auth/API routing including direct navigation; unknown path/method fail closed; canonical index digest precache and Access cookie compatibility, no preview/access bypass | R7b/c and R8a actual hosted smoke |
| Default invocation logging, compromised origin | no shipment payload or secrets in URL/logs; disable default logs, CSP, minimal schemas, pinned build and privacy canaries | R7b/c and R8a |
| Rollback restores stale authorization or inconsistent assets | bidirectional union-asset compatibility, external auth generation, logical export/import vs destructive disposable Time Travel, restore reconciliation and session revoke, no forced reload | R7b/c and R8a |
| Unbounded request cost or storage exhaustion | indexed bounded queries, approximate rate limiting, CPU/spending limits, no automatic billing upgrade, safe local read/export | R7b/c and R8a |
| Account data cross-border processing | minimize commercial PII, verify data location and applicable privacy obligations; no Indonesian residency promise | R8a/R9 legal/privacy review |
These are design requirements, not tested implementation or an independent security sign-off.

Adversarial design re-review: [Cloudflare findings and regression obligations](CLOUDFLARE-ADVERSARIAL-REVIEW.md). No independent external sign-off or runtime pass is implied. OAuth callback code/state is a necessary transient URL exception, never application log content. Provider metadata retention remains a privacy review obligation. Avoid third-party script in the workspace origin; any optional challenge requires isolated context. D1 restore can never recall a valid offline grant until refresh/expiry. Product-specific Workers spend limits do not cap every service.
