# Architecture Decision Records (ADRs)

**Project:** TheaLearn  
**Date:** 2026-12-31

---

## ADR-001: Pragmatic Modular Monolith on Existing Stack
- **Status:** Accepted
- **Context:** The audit identified oversized files (`coarenaService.ts`, `App.tsx`, `server.ts`, `knowledgeGraph.ts`) and blurred boundaries, but a healthy 264-test baseline and strict local-first IndexedDB/OPFS contracts.
- **Decision:** Keep React 19 + Vite 8.3 + Express 4.21 + TypeScript 7.0.2 + browser local-first persistence. Introduce clean boundary directories (`shared/`, `server/{middleware,routes,services}/`, `src/infrastructure/{api,ai}/`, `src/domains/*/`) with compatibility shims instead of rewriting or migrating frameworks/state libraries.
- **Consequences:** Zero breaking import changes, fast incremental adoption, preserved runtime and persistence contracts. Large monolith files remain candidates for future targeted PRs.

## ADR-002: Dual-Runtime `shared/` Boundary Compatible with Node v22 Native Type-Stripping
- **Status:** Accepted
- **Context:** `package.json` uses `"start": "node server.ts"` (Node v22 native TypeScript type-stripping). Modules shared between Vite/browser and Express/Node must avoid `enum`, parameter properties, extensionless relative imports, and unguarded browser globals.
- **Decision:** Move the 6 dual-runtime modules (`abort.ts`, `safeUrl.ts`, `geminiQuotaTime.ts`, `customRateLimiter.ts`, `customProvider.ts`, `geminiSmartRouter.ts`) into `/shared/`, guard `localStorage` access with `typeof localStorage !== 'undefined'`, and keep 1-line re-export shims in `/src/utils/*.ts` for existing importers.
- **Consequences:** Single source of truth across frontend and backend; verified importable directly by Node v22 without `tsx`.

## ADR-003: Fail-Safe IndexedDB Read-Error Lock & Coalesced Write Queue
- **Status:** Accepted
- **Context:** Previously, an IndexedDB read failure could look like missing data, causing fallback preview data to overwrite real persisted user records on the next save (TD-01).
- **Decision:** Explicitly distinguish `found`, `missing`, and `error` outcomes in `initAppStorage()`. When a key records an `idb_read_failed` error, block destructive automatic IndexedDB overwrites for that key (`studySets`, `examHistory`, `researchProjects`), keep legacy `localStorage` cache if present or mark `CATALOG_STUDY_SETS` as read-only preview fallback, and route writes through a 120 ms coalescing sequential FIFO queue with `flushPendingStorageWrites()` and `tx.onabort` handling.
- **Consequences:** User local data is protected against transient browser storage errors while preserving exact IndexedDB names (`thealearn_compressed_store_v1`, `thealearn_native_binaries_v1`, `thealearn_hierarchy_store_v1`) and formats.

## ADR-004: Canonical `reconcileAiRewriteEvaluation` Helper & Strict Abort Ownership
- **Status:** Accepted
- **Context:** When background AI rewrite grading flipped an evaluation from `false -> true`, learning evidence, mistakes, XP bar, checklists, diagnoses, retention, and mastery records could drift (TD-03). Two async paths also omitted registering `abortSetOwnerRef`, risking cross-set state pollution on study-set switch.
- **Decision:** Centralize all post-rewrite state reconciliation in pure function `reconcileAiRewriteEvaluation` (`src/utils/learningSync.ts`), using canonical `evaluationMethod: 'rubric_ai'`, and register `abortSetOwnerRef` in both `queueRemedialInBackground` and `handleAnswerQuestion`.
- **Consequences:** Deterministic, unit-tested mastery and evidence state; cleaner cancellation semantics when switching study sets.

## ADR-005: Streaming Safe ZIP Unpacking & Bounded Upstream HTTP Reads
- **Status:** Accepted
- **Context:** `fflate.unzipSync` trusted archive header sizes and could exhaust browser memory on crafted/corrupted ZIP imports (TD-07). Three backend `await upstream.text()` calls had no byte cap (TD-06).
- **Decision:** Replace `unzipSync` with streaming `fflate.Unzip` (`unpackZipSafely`) enforcing entry count (500), manifest size (25 MB), and total decompressed size (250 MB) on actual inflated bytes, plus `isSafeZipEntryPath`. On Express, enforce `readTextWithLimit(upstream, MAX_UPSTREAM_JSON_BYTES)`, validate `x-project-id`, and sanitize public error payloads.
- **Consequences:** Memory-safe import and proxy behavior without changing external API payloads or valid export/import compatibility.

## ADR-006: Frontend `apiClient` Boundary & Panel-Level Lazy Isolation
- **Status:** Accepted
- **Context:** Components made direct `fetch('/api/*')` calls and `src/App.tsx` statically imported heavy modules (`@excalidraw/excalidraw`, `mermaid`, `cytoscape`, `pdfjs-dist`, `three`), producing a 4.52 MB entry chunk.
- **Decision:** Route frontend backend API calls through `src/infrastructure/api/apiClient.ts`. Lazy-load 11 views/drawers/modals in `src/App.tsx` wrapped in `<ErrorBoundary variant="panel">` + `<Suspense>`, and gate closed modals (`ProvideMaterialsModal`, `ApiKeyManagerModal`) on open state.
- **Consequences:** Initial entry JS dropped **57.6% raw** (4.52 MB -> 1.92 MB) and build time dropped from 4.22 s to 2.84 s; component render failures isolate to the affected panel without clearing user data.

## ADR-007: Deferring High-Churn Internal File Splits
- **Status:** Accepted (Deferral)
- **Context:** `coarenaService.ts` (8,727 L), `researchAgentService.ts` (2,684 L), `knowledgeGraph.ts` (3,103 L), `mathFormat.ts` (2,258 L), `src/types.ts` (2,401 L), and `src/App.tsx` (4,223 L) remain large.
- **Decision:** Establish boundary facades (`src/infrastructure/ai/index.ts`, `src/domains/*/index.ts`) now, and defer internal decomposition and `App.tsx` hook extraction to dedicated, narrowly scoped follow-up PRs rather than performing high-churn rewrites without incremental regression review.
- **Consequences:** All safety, data-integrity, server-boundary, TypeScript `strict: true`, and bundle-splitting goals ship cleanly with zero cycles and 277/277 passing tests.

## ADR-008: Strict TypeScript Enabled Repository-Wide
- **Status:** Accepted
- **Context:** `tsconfig.json` previously lacked `"strict": true`. Verification under TypeScript 7.0.2 confirmed **0 errors** across the entire repository with `strict`, `noImplicitAny`, and `strictNullChecks`.
- **Decision:** Enable `"strict": true` in `tsconfig.json` while keeping `"types": ["vite/client"]` (avoiding leaking Node globals into browser source).
- **Consequences:** Stronger compile-time guarantees across all future refactors, including deferred internal splits.
