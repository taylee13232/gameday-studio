# GameDay Studio

A workspace for sports information and athletic communications staff. Upload game-day photos, have AI group them and draft caption options, then assemble social posts.

BMIS 235 final project. The approved plan and stage roadmap are in [docs/PLAN.md](docs/PLAN.md).

> **Status: Stage 7 (hardened: access code and rate limits for paid AI, security headers, error recovery, accessibility and cross-browser checks; AI paths not yet run against the real AI service).** Without an AI key the app runs in **demo mode**: photos are grouped by placeholder logic and captions are filled in from templates using only the game details you entered. Both are clearly labeled as not AI-generated, and no photos are sent anywhere. With a key, "Organize with AI" sends resized copies to Claude Haiku 5.5 after the user agrees, and captions are written by the same model from the game details and text descriptions. The AI paths have been tested only against mocked responses; they still need a real key to verify quality and real costs. Finished posts export as a ZIP (photos plus captions), built on the device. An optional, experimental **On-device AI** mode sorts photos with a small open model (CLIP) that runs in the browser: free, no photos uploaded, about a 64 MB one-time model download, 33 of 41 correct in our test. Free and local alternatives to the paid API, and the on-device results, are in [docs/AI-PROVIDERS.md](docs/AI-PROVIDERS.md).

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS (`src/`)
- **Server:** a Cloudflare Worker for the `/api/*` routes (`worker/`). The AI key lives only here.
- **Shared types:** `shared/`
- **Hosting:** Cloudflare Workers with static assets (`cloudflare.config.ts`)

## Run locally

Requirements: Node.js LTS.

```bash
npm install        # first time only
npm run dev        # starts the site and the Worker at http://localhost:5173
```

Open http://localhost:5173. You should see the dashboard, with **AI: Demo mode** at the bottom of the sidebar (in the slide-out menu on phones).

## Other commands

| Command | What it does |
|---|---|
| `npm run typecheck` | Checks types across the app, the Worker, and the config |
| `npm run lint` | Lints the code |
| `npm test` | Runs the automated tests (validation, on-device saving, server routes, AI request limits, pricing, grouping, and the Game Setup, Upload and Organize flows; no real AI calls) |
| `npm run build` | Production build (output in `.cloudflare/`); fails if any file is over Cloudflare's 25 MiB limit |
| `npm run preview` | Builds, then serves the production build locally |

There is intentionally **no deploy script**. Deployment happens through the GitHub-connected Cloudflare build, set up in Stage 8 only with approval.

## AI key and costs

- **Locally:** copy `.dev.vars.example` to `.dev.vars` (git-ignored) and set `ANTHROPIC_API_KEY` and `ACCESS_CODE` (at least 12 characters). Restart `npm run dev`, then choose **Enter access code** in the sidebar. The sidebar then shows **AI: Connected**.
- **Access code:** paid AI only runs for browsers that entered the shared code. Everyone else gets demo mode. With a key but no code, AI stays off. Wrong codes and request floods are rate-limited (details in [docs/SECURITY.md](docs/SECURITY.md)).
- **Without a key** the app runs in demo mode. Cloudflare's local tools print "Missing required secrets … ANTHROPIC_API_KEY"; that is expected and harmless in demo mode.
- **On Cloudflare (Stage 8, with approval):** set the key and access code as encrypted secrets in the dashboard, never in code.
- **Off switch:** set `AI_MODE` to `'demo'` in `cloudflare.config.ts` to stop all AI calls even when a key is set.
- **Cost:** about $0.024 per 100 photos, plus about $0.0006 per photo group for captions, with Claude Haiku 5.5 (details and limits in [docs/PLAN.md](docs/PLAN.md)). The app shows an estimate before every AI run and records the real cost of each request on the device. For a hard cap, set a monthly spend limit in the Claude Console.
- The Claude API has no free tier; the minimum credit purchase is $5.

## Privacy

Original photos stay on the user's device. When the user chooses "Organize with AI" and agrees to the notice, resized copies (at most 1200 px, location and camera metadata removed) go through the Worker to Anthropic. The Worker doesn't store or log them. The AI is instructed to describe what is happening, never who; jersey numbers are also filtered out of its text.

Everything is saved only in this browser. **Delete all GameDay Studio data from this device** on the Dashboard removes it all, including AI settings and the downloaded model. The full security and privacy review is in [docs/SECURITY.md](docs/SECURITY.md).

With **On-device AI**, nothing about the photos leaves the device: the browser downloads the model files from Hugging Face once and runs them locally. The model only picks a group for each photo and can't recognize anyone.
