# GameDay Studio

A workspace for sports information and athletic communications staff. Upload game-day photos, have AI group them and draft caption options, then assemble social posts.

BMIS 235 final project. The approved plan and stage roadmap are in [docs/PLAN.md](docs/PLAN.md).

> **Status: Stage 3 (dashboard, Game Setup, photo upload, organizing in demo mode).** Real AI analysis is not connected yet. In **demo mode**, photos are grouped by placeholder logic, clearly labeled as not AI-generated, and only photo IDs and sizes are sent to the app's own server. No photos are sent anywhere.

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
| `npm test` | Runs the automated tests (validation, on-device saving, server routes, grouping, Game Setup, Upload and Organize flows) |
| `npm run build` | Production build (output in `.cloudflare/`) |
| `npm run preview` | Builds, then serves the production build locally |

There is intentionally **no deploy script**. Deployment happens through the GitHub-connected Cloudflare build, set up in Stage 8 only with approval.

## Secrets

- **Locally:** copy `.dev.vars.example` to `.dev.vars` and fill in values. `.dev.vars` is git-ignored. No key is needed until Stage 4.
- **On Cloudflare:** secrets are set in the dashboard as encrypted secrets, never in code.

## Privacy

Original photos stay on the user's device. Once AI analysis exists (Stage 4), only resized copies with location metadata removed are sent through the Worker to the AI provider, after the user agrees to a notice. Nothing is stored on a server.
