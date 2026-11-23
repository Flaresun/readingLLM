# Learning Log — readingLLM

## 2026-11-19 — M0: thin end-to-end slice

**Changes** (all written by Claude — see Open questions: this predated the repo's
Learning Mode CLAUDE.md, and M1 should hand core logic back to me as TODOs)

- `packages/shared/src/index.ts` — wire protocol: `Locator`, `ContextEnvelope`,
  `ModelInfo`, `StreamEvent`, `PRESETS`, port message types
- `apps/server/src/index.ts` — Hono app: `/`, `/health`, `/v1/models`, `POST /v1/chat`
- `apps/server/src/models.ts` — model registry, `costMicros()`
- `apps/server/src/providers/anthropic.ts` — `streamAnthropic()` normalizer
- `apps/server/src/providers/index.ts` — `streamForModel()` dispatch, `ProviderError`
- `apps/extension/src/content/adapters/visible.ts` — `collect()`, `visibleText()`, `mathText()`
- `apps/extension/src/content/adapters/generic.ts` — `GenericArticleAdapter`
- `apps/extension/src/background/index.ts` — `ask()`, `fetchContext()`, port wiring
- `apps/extension/src/sidepanel/App.tsx` — chat UI
- `apps/extension/src/lib/sse.ts` — `readSse()`

**Architecture**

Content script (page) → service worker (orchestrator, sole network I/O) → Cloudflare
Worker proxy (holds provider keys, normalizes streams) → model. Answers stream back
over the same path to the side panel. Three load-bearing reasons for the split:
host-page CSP + token exposure forbid fetching from the content script; the MV3
service worker has no DOM, so pdf.js/MiniLM need an offscreen document (M2/M3); the
agent loop stays client-side because its tools are browser-resident.

**Key decisions**

- Agent loop client-side, proxy stateless → tools need the browser's cookies, DOM, and
  local files. Rejected: server-side loop (would call back into the browser per tool).
- Presets tune `effort`, not the model → cheaper answers without silently downgrading
  capability. Rejected: mapping cheap tasks to cheap models by default.
- Adapter interface in front of every surface → adding PDF/Kindle/EPUB later touches
  nothing upstream. Rejected: per-surface branching inside the orchestrator.
- Equations read atomically, LaTeX preferred → a token-by-token DOM walk turns an
  integral into something that reads as multiplication.
- npm workspaces over pnpm → pnpm not installed; equivalent for this layout.

**Concepts**

MV3 (service worker lifetime, content-script isolation, CSP, side panel API), SSE and
the normalized-event pattern, provider abstraction, the adapter pattern, TreeWalker vs
recursive DOM walk, `Range.getBoundingClientRect()` for viewport intersection,
Readability on a cloned DOM, Hono + `streamSSE`, `AbortController` propagation,
monorepo project references in TypeScript.

**Bugs found and why they mattered**

1. Foreign elements (`math`, `svg`) report **lowercase** `tagName` while HTML reports
   uppercase → every math/svg check silently failed. The walker then descended into
   MathML, where each token is one character, and the `length < 2` filter deleted every
   equation. Found by testing on a live page; jsdom can't catch it (no layout).
2. The provider hardcoded `thinking:{type:"adaptive"}` + `output_config.effort` for all
   models; Haiku 4.5 rejects both with a 400. Fixed with `thinkingMode` /
   `supportsEffort` flags in the registry.
3. A real API key was placed in the git-**tracked** `.dev.vars.example` instead of the
   ignored `.dev.vars`. Caught before it entered history.

**Open questions / weak spots**

- M0's core logic was written by Claude, not me — I should be able to re-derive
  `visibleText`/`collect`, `readSse`, and `streamAnthropic` from memory.
- Model precedence (`explicit > saved setting > preset default`) currently means the
  saved Haiku setting overrides every preset. Decide: preset-driven or global override?
- Not yet verified by me in a browser: the extension loaded unpacked, end to end.
