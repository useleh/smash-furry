# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Artifacts

- **VibeBrawl** (`artifacts/vibebrawl`, web, port 25396) — 3D Smash-style brawler. Pre-built bundle: `index.html` (inline UI/menu/online lobby), `public/assets/index-CbQS4CYo.js` (engine), `public/vb-map-system.js` (gameplay patcher: knockback, multi-target CPU AI, no-draw, one-way platforms, blast zones), `public/vb-overrides.js` (audio throttle, hit-stop killer, 3-2-1-READY countdown w/ input lock, no-draw safety net, smoke-puff impact FX using `public/smoke-puff.png` via THREE Sprite pool, dynamically imports `https://esm.sh/three@0.184.0`). Loaded in `index.html` via `<script src="/vb-map-system.js" defer>` then `<script src="/vb-overrides.js" defer>`. Workflow `artifacts/vibebrawl: web` is auto-managed by the artifact registration; the artifact's local web port (25396) is mapped to externalPort 3000.
- **API Server** (`artifacts/api-server`, api) — Express + WS, not currently used by VibeBrawl.
- **Canvas** (`artifacts/mockup-sandbox`, design).

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
