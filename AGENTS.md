# AGENTS.md — 6Stats

## Stack
- Backend (`src/`): Hono on Cloudflare Workers, Drizzle ORM, Postgres/Supabase, Upstash Redis (`wrangler.jsonc`)
- Frontend (`frontend/`): React + Vite + TypeScript + Recharts + Motion (`frontend/package.json`)

## Commands
- Backend dev: `npm run dev` (`wrangler dev`)
- Worker types: `npm run cf-typegen`
- DB schema push: `npm run db:push`
- Frontend dev / build: `cd frontend && npm run dev` / `cd frontend && npm run build`

## Deploy Target
- Cloudflare Workers (`npm run deploy:backend`, worker `6stats`)
- Cloudflare Pages (`npm run deploy:frontend`, project `6stats`, publish dir `frontend/dist`)
- Combined: `npm run deploy:all`

## UI Changes
- Run `$ui-polish` on all UI changes under `frontend/`.

## Docs & Verification MCPs
- Use the **Context7 MCP** (`resolve-library-id` / `query-docs`) for up-to-date Hono, Drizzle, Cloudflare Workers, React, Vite, and Recharts docs before guessing APIs.
- Use the **Chrome DevTools MCP** to visually verify UI changes under `frontend/` at desktop and mobile viewports (check console errors and horizontal overflow) before shipping.
