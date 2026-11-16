# readingLLM

Ask questions about whatever you're reading, answered in a side panel next to the text —
without copying context into a separate LLM client.

**Status: M0 complete** (thin end-to-end slice). Plan: `~/.claude/plans/before-we-write-any-soft-token.md`

## Layout

```
apps/extension   MV3 Chrome extension (Vite 8 + CRXJS 3 + React 19)
  src/background   service worker: orchestration, the only place that does network I/O
  src/content      reader adapters + viewport text extraction
  src/sidepanel    chat UI
  src/lib          settings, SSE reader
apps/server      Cloudflare Worker (Hono) — auth, provider keys, stream normalization
packages/shared  wire protocol + presets shared by both
```

## Run it

```bash
npm install

# 1. proxy — needs an Anthropic key
cp apps/server/.dev.vars.example apps/server/.dev.vars   # then add ANTHROPIC_API_KEY
npm run dev:server                                       # http://localhost:8787

# 2. extension
npm run dev          # writes apps/extension/dist, with HMR
```

Then load it: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `apps/extension/dist`. Open a page, click the toolbar icon, ask something.

If the proxy has `DEV_TOKEN` set, paste the same value into the panel's ⚙ settings.

## Design notes

- **All network I/O lives in the service worker.** A content-script `fetch` is subject to the
  host page's CSP and would expose the session token to the page's own scripts.
- **The agent loop will run client-side** (M4), not on the server: its tools are browser-resident
  (read the page, crawl with your cookies, parse a local PDF). The proxy stays a stateless
  streaming completion endpoint.
- **Presets tune `effort`, not the model.** Cheaper answers come from `effort: low` on a frontier
  model rather than a silent downgrade; the model stays user-selectable.
- **Equations are atomic.** MathML/KaTeX subtrees are read as one unit with LaTeX preferred, because
  a token-by-token walk turns an integral into something that reads as multiplication.

## Verify

```bash
npm run typecheck
curl -s localhost:8787/health
curl -s -H 'Authorization: Bearer local-dev-token' localhost:8787/v1/models
curl -sN -H 'Content-Type: application/json' -H 'Authorization: Bearer local-dev-token' \
  -X POST localhost:8787/v1/chat \
  -d '{"model":"claude-opus-5","messages":[{"role":"user","content":"say hi"}]}'
```
