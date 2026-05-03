# PRD — Smart Cube Web App (Layer 1)

## Context

User wants a web-based cubing app that connects to GAN smart cubes over Bluetooth, generates a scramble, verifies the scramble was performed, auto-times the solve, and shows the solve time + reconstructed solution. Hosted on `stick` (10.0.60.114) alongside racedata. This PRD scopes only **Layer 1 — the core "single solve" loop**. Future layers (history UI, stats, multi-puzzle, replay) are deliberately out of scope and listed at the bottom for context only.

User's chosen constraints:
- **Platform:** Web first (PWA), wrap in Tauri/Capacitor later if needed
- **Cube:** GAN line first (i3, 356i, 12, 13, etc.)
- **MVP slice:** connect → scramble → detect scrambled correctly → auto-start on first turn → show time + solution
- **Persistence:** server-hosted on stick

## Hard constraints to call out up front

- **Web Bluetooth API does NOT work in iOS Safari or Firefox.** Chrome/Edge desktop and Android Chrome only. This is an Apple/Mozilla policy issue, not fixable in our app. Acceptable for now per user's "web first, wrap later" answer (a Capacitor/Tauri wrapper later unlocks iOS via native BT).
- **Web Bluetooth requires a Secure Context** (HTTPS or `localhost`). LAN IP `http://10.0.60.114:PORT` will **not** work. We must terminate TLS in front of the app — see Deployment.

## Stack

Mirrors the racedata pattern on stick (verified in `c:\ai\racedata`):

- **Backend:** Node 22 + ESM, Fastify, `@fastify/static`, `@fastify/cors`, `better-sqlite3`. SQLite schema in `src/data/schema.sql`, idempotent `CREATE TABLE IF NOT EXISTS`, WAL mode, FK on. Init on boot.
- **Frontend:** Plain ES modules served as static files initially (no build step). Promote to Vite/React only if the UI grows past Layer 1. Single `index.html` + a few JS modules.
- **Cube + scrambles:** `cubing` npm package (v0.63.2, actively maintained, by Lucas Garron / cubing org).
  - Scramble: `import { randomScrambleForEvent } from "cubing/scramble"` → `randomScrambleForEvent("333")`
  - 3D viewer: `<twisty-player>` web component from `cubing/twisty` (drives off an alg string, accepts live move stream)
  - BT cube: cubing.js has its own GAN smart-puzzle module. **Prefer this over the unmaintained `gan-web-bluetooth`** package (last release Feb 2024). Fall back to `gan-web-bluetooth` only if cubing.js's BT API turns out to be hard to drive — verify in spike below.
- **State engine:** `KPuzzle` from `cubing/kpuzzle` to apply moves to a virtual cube and compare facelets against the scramble target state.

### Pre-build spike (1–2 hours, before any other work)

cubing.js's BT API surface is less documented than gan-web-bluetooth's. Before committing, write a 50-line scratch HTML page that:
1. Pairs a GAN cube via cubing.js
2. Logs each move event
3. Reads the cube's current facelets

If that works cleanly, we use cubing.js end-to-end. If it doesn't, swap in `gan-web-bluetooth` for the BT layer only and keep cubing.js for scramble + viewer + KPuzzle. **Do not start Layer 1 implementation until this spike succeeds.**

## Layer 1 — the solve loop

### State machine

```
IDLE → SCRAMBLE_GENERATED → AWAITING_SCRAMBLE → READY → SOLVING → DONE
```

| State | Trigger to enter | What's happening |
|---|---|---|
| IDLE | Page load, no cube connected | "Connect cube" button |
| SCRAMBLE_GENERATED | Cube connected & solved confirmed | Show scramble alg + 3D preview of scrambled state |
| AWAITING_SCRAMBLE | First move after scramble shown | Apply incoming moves to virtual cube; show progress vs. target |
| READY | Virtual cube state == scramble target | "Ready — first turn starts the timer" indicator |
| SOLVING | First move while in READY | Timer running; record every move with timestamp |
| DONE | Virtual cube state == solved | Stop timer; persist solve; show time + reconstruction |

### Move-to-state algorithm
- Maintain a `KPuzzle` instance starting from solved.
- On each BT move event, call `kpuzzle.applyMove(move)`.
- Compute scramble target state once: `solvedState.applyAlg(scrambleAlg)`. Cache its facelets.
- After each applied move, compare current facelets to (a) scramble target → state transition, (b) solved → solve complete.

### What gets persisted on DONE
One `solves` row:
- `id` (uuid), `created_at` (epoch ms)
- `scramble` (string, WCA notation)
- `solution` (string, space-separated moves with per-move timestamps in a separate `solve_moves` table OR a single JSON column for Layer 1 simplicity — pick JSON for now)
- `time_ms` (int, first-move timestamp → last-move timestamp)
- `cube_model` (string, from BT device name)

### UI (single page, no routing)
- Top bar: cube connection status + "Connect" button
- Main: scramble alg text (large, monospace) + `<twisty-player>` showing scramble target
- Status pill: current state (`IDLE` / `AWAITING_SCRAMBLE` / `READY` / `SOLVING` / `DONE`)
- Timer (large, centered when SOLVING)
- On DONE: time + solution alg + "New scramble" button. No history list yet — that's Layer 2.

### Backend endpoints (Fastify)
- `POST /api/solves` — body = solve record above; insert into SQLite
- `GET /api/solves/:id` — return one solve (smoke test only for L1)
- `GET /` — serve `public/index.html`
- `GET /static/*` — serve JS modules

## Deployment on stick

Mirror racedata's compose layout but on a new port and new data dir.

- **Port:** `4001` (4000 = racedata). Document in CLAUDE.md after deploy.
- **Container:** `cubef`
- **Data volume:** `/cubef:/cubef` on host → SQLite at `/cubef/cube.db`
- **Image:** Node 22-slim, same Dockerfile pattern as `c:\ai\racedata\Dockerfile`
- **Compose:** new `docker-compose.yml` in the project root — same shape as `c:\ai\racedata\docker-compose.yaml`

### TLS — use existing NPM Plus reverse proxy

Web Bluetooth refuses to run over `http://10.0.60.114:4001`. **NPM Plus** (Nginx Proxy Manager, LXC at `10.0.60.211`, fact #107) already terminates TLS for the homelab with wildcard Let's Encrypt certs for `*.relabs.net` and `*.jarre.cc`. TheLounge on stick already uses this exact pattern: `lounge.relabs.net → 10.0.60.114:9003`. SeedRPG and JTM also route through NPM Plus.

**Plan:** add one new proxy host entry in NPM Plus:
- Domain: `cube.relabs.net`
- Forward to: `10.0.60.114:4001`
- SSL: select existing wildcard cert `npm-1` (`*.relabs.net`)
- Force HTTPS: ON (Web Bluetooth requires it)
- WebSocket support: ON (in case we add live state push later)

No Caddy, no Tailscale, no new cert tooling. The container only listens on plain HTTP on `4001`; NPM Plus handles TLS.

DNS: confirm wildcard CNAME for `*.relabs.net` (or `*.jarre.cc`) already resolves to NPM Plus's public ingress before adding the host entry. If not, fall back to a host-file entry on the test client.

## Files to create

- `c:\ai\cubef\package.json` — type: module, deps: `fastify`, `@fastify/static`, `@fastify/cors`, `better-sqlite3`, `cubing`
- `c:\ai\cubef\Dockerfile` — copy pattern from `c:\ai\racedata\Dockerfile`
- `c:\ai\cubef\docker-compose.yml` — copy pattern from `c:\ai\racedata\docker-compose.yaml`, port 4001, volume `/cubef`
- `c:\ai\cubef\src\server.js` — Fastify factory, schema init on boot
- `c:\ai\cubef\src\db.js` — better-sqlite3 init, schema exec
- `c:\ai\cubef\src\schema.sql` — `solves` table
- `c:\ai\cubef\src\routes.js` — `POST /api/solves`, `GET /api/solves/:id`
- `c:\ai\cubef\public\index.html` — single-page UI
- `c:\ai\cubef\public\app.js` — state machine, BT pairing, timer, POST on done
- `c:\ai\cubef\public\cube.js` — KPuzzle wrapper, move-to-state logic

## Verification

End-to-end test, in order:
1. **Spike passes** — pair cube, see moves logged, read facelets. Block on this.
2. **`docker compose up` on stick succeeds**, `https://<stick-host>/healthz` returns 200.
3. **Browser flow on Chrome desktop:**
   - Click Connect → OS Bluetooth pairing dialog → cube name appears in UI
   - Scramble alg shown, twisty-player shows the scrambled state
   - Perform the scramble on the physical cube → status pill flips through `AWAITING_SCRAMBLE` → `READY`
   - Make any turn → timer starts → solve the cube → timer stops on solved state
   - Final screen shows time + reconstructed solution
4. **Hit DB:** `sqlite3 /cubef/cube.db "SELECT id, time_ms, scramble FROM solves ORDER BY created_at DESC LIMIT 1"` returns the just-completed solve.
5. **Negative test:** mis-perform the scramble (skip a move). Confirm app stays in `AWAITING_SCRAMBLE` and never enters `READY`.
6. **Per golden-rule 9:** Playwright agent visits the page, takes a screenshot of each state, all visible elements interact-tested. Hardware-dependent flows (BT pairing, real solve) are exercised manually.

## Out of scope for Layer 1 — future layers (for context, do not build)

- L2: Solve history list, ao5 / ao12 / mean-of-3, session view, charts
- L3: Multi-puzzle (2x2, 4x4, pyraminx, skewb) — requires per-event scramble engines, all already in cubing.js
- L4: Solve replay (scrub through `solve_moves` table on `<twisty-player>`)
- L5: Algs trainer, OLL/PLL recognition drills
- L6: Mobile wrapper for iOS BT (Capacitor) once Layer 1 is stable

## Open questions surfaced during planning (resolved)

- ✅ Library choice: cubing.js primary; gan-web-bluetooth as fallback only if BT spike fails
- ✅ Port: 4001 on stick
- ✅ TLS: existing NPM Plus reverse proxy (10.0.60.211) — add a new host entry, reuse wildcard Let's Encrypt cert. Confirmed via fact #107.
- ✅ App name: `cubef` (chosen 2026-05-02). Project dir `c:\ai\cubef`, container `cubef`, volume `/cubef`, domain `cube.relabs.net`.
