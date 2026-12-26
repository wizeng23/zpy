# Modern hosting implementation plan

**Goal:** run ZPY on a current toolchain, testable locally, deployable to Railway.
**Spec:** `docs/superpowers/specs/2026-12-25-modern-hosting-design.md`
**Execution:** natively, in one session, tasks in order.

## Constraints
Node 26 LTS; one replica; SIGTERM reaches Node; no rule or visual changes.

## Tasks
- [x] 1. Toolchain: update deps, pin Node, `tsc --noEmit` clean, 32 tests pass.
- [x] 2. UI: Vite build, React 19 `createRoot`, bundled React, `@hello-pangea/dnd`,
      current react-router. Home, game and drag-and-drop work.
- [x] 3. Server: esbuild bundle, Express 5, ws 8, pg 8; `PORT`, `PUBLIC_URL`,
      `DATABASE_URL`; `/healthz`; cleanup job in-process instead of a timer.
- [x] 4. Local dev: `npm run dev` (Postgres in Docker, live reload), `npm run check`.
- [x] 5. Browser test: several players join, start and play; reload keeps the seat;
      server restart restores the game from its snapshot.
- [x] 6. Dockerfile, `railway.json`, GitHub Actions; remove webpack, nginx,
      systemd and Nix files; update README.
- [x] 7. Deploy to Railway.

## Review focus
- ws 8 delivers messages as Buffers, not strings: JSON parsing must still work.
- A websocket upgrade with no cookies must be rejected, not crash the server.
- Express 5 changed route patterns: `/zpy/:id(regex)` must be rewritten.
- Restart mid-game must restore hands and seats.
- Database not ready at boot must not leave the server running without tables.
