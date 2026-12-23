# TheaLearn — Gemini Pool & AI Orchestration Optimization Walkthrough

Summary of changes implemented and verified for the **Gemini Pool & AI Orchestration Optimization** pass on TheaLearn (no rename, no rebuild, preserving existing StudySet / KnowledgeGraph / StudyGuide / MindMap / Quiz compatibility).

## Implemented Changes
- **P0 — Quota Reliability (`src/utils/geminiQuotaTime.ts`, `src/utils/geminiSmartRouter.ts`, `server/quotaLedger.ts`, `server.ts`, `src/utils/storage.ts`, `src/components/ApiKeyManagerModal.tsx`)**
  - Project-aware quota buckets (`project:<projectId>::<modelId>` for assigned projects, `unassigned:s<slot>:<hash>::<modelId>` for unassigned slots), preventing false capacity inflation when multiple API keys share a Google Cloud project.
  - DST-aware `America/Los_Angeles` quota day and midnight reset window (verified across PST, PDT, spring-forward, and fall-back).
  - Request lifecycle separation (`reserved` → `dispatched` → `success` | `failed` | `aborted_before_dispatch` | `aborted_after_dispatch` | `uncertain`) with parallel reservation locks.
  - Separate input/output/thinking/cached TPM tracking reconciled from provider usage metadata (`usageMetadata` / Interactions `usage` / OpenAI `usage`), with `estimateInputTokensOnly()` excluding `max_tokens`.
  - Backend shared atomic quota ledger (`ServerQuotaLedger` writing atomically via `.tmp` + `renameSync` to `.data/gemini-quota-ledger.json` with `0600` mode, in-process mutex queue, corrupt JSON recovery, and secret redaction).
  - Per-project model capability registry with TTL (`setProjectModelCapabilities`, `markProjectModelUnavailable`, `isModelAvailableForSlot`).
- **P1 — Orchestration Optimization (`src/utils/sourceSegmentation.ts`, `src/utils/unifiedQualityEvaluator.ts`, `src/services/coarenaService.ts`, `src/types.ts`)**
  - Adaptive batch-first segmentation (`computeAdaptiveSegmentBudget`).
  - Untrusted source data fencing (`UNTRUSTED_SOURCE_DIRECTIVE` + `fenceUntrustedSourceMaterial`) neutralizing injected closing tags.
  - Single-request **Unified Quality Evaluation** (`runUnifiedQualityEvaluation`, fail-closed `parseUnifiedQualityEvaluation`) aligned with canonical `UnifiedQualityEvaluation` / `UnifiedEvaluationIssue` / `CriticVerdict` / `StudyGuideAuditStatus` types.
  - Bounded **Targeted Repair** (`runTargetedStudyGuideRepair`) patching only flagged sections while preserving valid sections on failure or LaTeX regression.
  - Legacy multi-agent council / KG verification preserved behind explicit opt-in flags (`useLegacyCouncil`, `verifyWithLegacyAgents`).
- **P2 — Efficiency & Diagnostics (`src/utils/artifactCache.ts`, `src/components/GeminiSmartRoutingPanel.tsx`, `src/components/ReasoningTraceDrawer.tsx`)**
  - Artifact-level cache keying (`BoundedArtifactCache`, `canReusePersistedStudyGuide` checking `liveMaterialFingerprint`, `graphId`, `graphVersion`, and partial/fallback flags).
  - Secret-free `GeminiRequestTrace` telemetry and diagnostics panel showing distinct project counts, shared/unassigned warnings, PT reset window, lifecycle strip, split token counters, and capability badges.
- **Fixes Applied During Verification**
  - `src/services/coarenaService.ts`: fixed `recordGeminiBucketSuccess()` calls (removed extraneous usage object argument where `nowMs` was expected), fixed daily exhaustion classification check (`gemKind === 'rpd'` instead of `'daily_rpd'`), fixed `canReusePersistedStudyGuide()` prop name (`liveMaterialFingerprint` / `knowledgeGraph`), and aligned `repairPlan` object shape.
  - `src/types.ts`: added optional `instructionsBySectionIndex`, `summary`, and `parseError` on `UnifiedQualityEvaluation`.
  - `src/utils/unifiedQualityEvaluator.ts`: aligned issue/repairPlan shapes and verdicts (`pass`/`revise`/`reconciled`/`unverified`) with canonical types.
  - `src/utils/geminiSmartRouter.ts`: widened `estimateInputTokensOnly()` / `estimateMessageTokens()` input type to accept optional `role`.
  - `tests/geminiQuotaV2.test.ts`, `tests/orchestrationV2.test.ts`, `tests/benchmarkOrchestration.test.ts`: aligned fixtures and assertions with real module APIs and current system date.

# Security Summary

| ID | Risk | Severity | Likelihood | Location | Impact | Fixed | Tested |
|---|---|---|---|---|---|---|---|
| SEC-01 | Raw API key leakage in persisted ledger/error logs | High | Medium | `server/quotaLedger.ts`, `server.ts`, `src/utils/geminiSmartRouter.ts` | Exposed Gemini/provider credentials in `.data/gemini-quota-ledger.json` or API responses | Yes (regex redaction + `0600` file mode + `normalizeProjectId` prefix guard) | Yes (unit + live `/api/gemini/quota/settle` PoC) |
| SEC-02 | Prompt injection via uploaded study documents | High | Medium | `src/utils/sourceSegmentation.ts`, `src/utils/unifiedQualityEvaluator.ts`, `src/services/coarenaService.ts` | Malicious document text closing prompt delimiters or hijacking evaluator output | Yes (`UNTRUSTED_SOURCE_DIRECTIVE` + `fenceUntrustedSourceMaterial` neutralizing closing tags) | Yes (unit test) |
| SEC-03 | Unbounded upstream HTTP error/response reads | Medium | Medium | `server.ts` | Memory exhaustion / DoS via oversized upstream error or JSON bodies | Yes (`readTextWithLimit`: 4 MB JSON cap, 64 KB error cap) | Partial (code verified; live oversized upstream test NOT RUN) |
| SEC-04 | Unthrottled backend proxy / quota routes | Medium | Medium | `server.ts` | Abuse or local request flood exhausting server resources | Yes (`createApiRateLimiter`: 180/min AI/extract/research, 600/min quota) | Partial (code verified; flood load test NOT RUN) |
| SEC-05 | Silent false-approval on malformed LLM JSON output | Medium | High | `src/utils/unifiedQualityEvaluator.ts` | Broken or unverified guides marked as approved; hallucinated indices mutating state | Yes (fail-closed `unverified` + strict index/nodeId bounds checks + KaTeX regression guard) | Yes (unit tests) |
| SEC-06 | Missing baseline security header while preserving iframe preview | Low | Low | `server.ts` | Unnecessary browser sensor permissions | Yes (`Permissions-Policy: camera=(), microphone=(), geolocation=()`; intentionally omitted `X-Frame-Options: DENY` for AI Studio iframe) | Yes (live header check) |
| SEC-07 | Client-side API key storage in `localStorage` | Medium | Medium | `src/components/ApiKeyManagerModal.tsx`, `src/utils/storage.ts` | XSS on same origin could read user-supplied keys | No (architectural constraint: user-supplied BYOK keys without server account DB) | N/A |
| SEC-08 | Unauthenticated `/api/gemini/quota/*` endpoints | Medium | Low (local/single-user) | `server.ts` | Any caller with network access to backend can read/reset quota ledger | No (no user auth layer configured in app) | Yes (confirmed reachable on localhost) |

## PoC Verification
- **Live Secret Redaction PoC (`POST /api/gemini/quota/settle` → `GET /api/gemini/quota/state`)**:
  - Created lease via `POST /api/gemini/quota/reserve` (`200 ok: true`), dispatched via `POST /api/gemini/quota/dispatch` (`200 dispatchedCount: 1`), settled `failed` with fake key prefix `AQ.FakeSecretKeyForPoC_999999`.
  - Verified `GET /api/gemini/quota/state` returned `SECRET_LEAKED_IN_STATE: false`, `REDACTED_PRESENT: true`, `tz: America/Los_Angeles`, `permissions-policy: camera=(), microphone=(), geolocation=()`, `x-frame-options: null`.
  - Verified `.data/gemini-quota-ledger.json` file mode on disk is `0600` (`-rw-------`).
  - Cleaned up synthetic entry via `POST /api/gemini/quota/reset` (`200 ok: true`).
- **Automated Verification**:
  - `npm test`: `tests 246 | suites 54 | pass 246 | fail 0` (`8.3s`).
  - `npm run lint` (`tsc --noEmit`): exit `0`, zero errors.
  - `compile_applet` (Vite production build): succeeded.
- **Browser Verification (Headless Chromium via `playwright-cli`)**:
  - App loaded cleanly at `http://localhost:3000` (`1440×900`), `Errors: 0, Warnings: 0` in console.
  - Verified API Key Manager modal opens, switching Slot 1 to `Gem` renders the `Project ID` input and `Smart Routing 7-Model Gemini` button cleanly, and applying the 7-model formation renders the confirmation banner without errors.
  - `.playwright-cli/` cleaned up after inspection.
- **Not Run**:
  - `npm audit` (no `package-lock.json` present in repo).
  - Live upstream Gemini API throughput/latency/cost benchmarks (no live API keys used in verification).
  - Load testing of `createApiRateLimiter` and oversized upstream response byte cap.
