# Monora

**Three agents, one vision, zero Git.**

Monora is an AI-native app builder powered by [Gemma 4 31B](https://ai.google.dev/gemma) on [Cerebras](https://cerebras.ai). Upload a screenshot or describe an app — three specialized agents collaborate to generate a live Next.js preview while you scrub every version on a video-style timeline.

Built for the Cerebras + Google DeepMind Gemma 4 Hackathon.

## Features

- **Multimodal input** — screenshot, sketch, or plain-language prompt
- **Multi-agent pipeline** — Vision → Architect → Builder (+ Verifier & Preview)
- **Cerebras speed** — per-agent latency and `time_info` metrics (TTFT, tokens/sec)
- **Timeline scrubber** — rewind to any generation step without Git
- **Live Next.js preview** — real dev server, not a static mockup
- **Flight Recorder** — audit trail of every agent turn
- **Benchmark panel** — Cerebras vs GPU baseline comparison
- **BYOK** — bring your own Cerebras API key; overrides server default

## Quick start

### Prerequisites

- Node.js 20+
- [pnpm](https://pnpm.io) 9+
- Cerebras API key with `gemma-4-31b` access

### Install & run

```bash
git clone https://github.com/ShawnAlisson/monora.git
cd monora
pnpm install
cp .env.example .env
# Add your Cerebras key to .env (optional — users can also add keys in Settings)
pnpm dev
```

Open **http://localhost:5173**. API runs on **http://localhost:8787**.

### API keys (BYOK)

| Priority | Source | How |
|----------|--------|-----|
| 1 | User override | Settings → paste your Cerebras key (stored in local SQLite) |
| 2 | Server default | `CEREBRAS_API_KEY` in `.env` |

User keys always override the server default. Keys are never displayed after save — safe for demos and screen recordings.

## Demo workflow

1. Create a new project
2. Upload a whiteboard photo or dashboard screenshot
3. Prompt: *"Build this as an internal HR booking tool"*
4. Watch Vision → Architect → Builder complete in seconds
5. Scrub the timeline to rewind versions
6. Open Benchmark to compare Cerebras vs GPU latency

## Architecture

```
monora/
├── apps/
│   ├── web/          # Vite + React 19 editor
│   └── api/          # Hono API — agents, timeline, preview
├── packages/
│   ├── core/         # AppModel, agent schemas, benchmark spec
│   ├── gate/         # Zod validation + Change application
│   ├── codegen/      # AppModel → Next.js 15 template
│   └── compiler/     # AppModel → static HTML (legacy)
└── data/             # SQLite (created at runtime)
```

**Agent pipeline:** Vision (multimodal layout intent) → Architect (implementation plan) → Builder (Next.js file patches) → Verifier (build + auto-fix) → Preview (live dev server).

**Model:** `gemma-4-31b` via Cerebras Chat Completions API (OpenAI-compatible, strict JSON schema, base64 image input).

## Environment variables

See [`.env.example`](.env.example). Required for generation:

```env
CEREBRAS_API_KEY=csk-...
```

Optional — benchmark panel GPU comparison:

```env
MODAL_BASE_URL=https://your-workspace--gemma-serve.us-west.modal.direct
MODAL_TOKEN_ID=wk-...
MODAL_TOKEN_SECRET=ws-...
MODAL_MODEL=google/gemma-2-27b-it
```

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm dev` | Start API + web concurrently |
| `pnpm typecheck` | Type-check all packages |

## License

Private — hackathon submission.
