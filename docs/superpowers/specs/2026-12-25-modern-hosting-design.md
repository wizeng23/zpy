# Modern hosting, toolchain and local testing

**Why:** the owner of this fork is hosting their own copy of ZPY and wants a current, maintainable
base before fixing game bugs.

**Goals**
- Node 26 LTS, pinned; all dependencies current (React 19, Express 5, TypeScript).
- Vite builds the UI (React bundled, no unpkg); esbuild builds the server.
- `react-beautiful-dnd` replaced by its maintained fork `@hello-pangea/dnd`.
- One command for local dev: Postgres in Docker plus the app with live reload.
- Existing 32 tests kept; a multi-player browser test added; CI runs all of it.
- One Dockerfile, deployed on Railway. Port and site URL are settings.

**Non-goals:** game rule changes, UI redesign, bug fixes (separate changes later).

**Constraints:** games live in one process's memory, so exactly one replica.
SIGTERM must reach Node so games are snapshotted on deploy. "Railway for now":
nothing Railway-specific in the app itself.

**Approaches**
- Railway (picked): HTTPS, Postgres and GitHub deploys handled; brief reconnect
  on each deploy.
- Own server (e.g. Linode): more control, but OS updates, certs and backups are
  manual. The Docker image keeps this open.

**Removed:** webpack, nginx/systemd configs, Nix files.
