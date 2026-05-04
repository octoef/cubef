# cubef

Web-based smart-cube companion. Connects to GAN Bluetooth cubes, generates WCA-legal scrambles, verifies the scramble was performed, auto-times the solve, and reconstructs the solution.

Hosted at **https://cube.relabs.net** (via NPM Plus → stick:4001).

## Status

Layer 1 — single-solve loop (connect → scramble → verify → time → reconstruct). See [PRD](https://github.com/octoef/cubef/blob/main/docs/prd.md) (TBD).

## Stack

- Node 22 + ESM, Fastify, better-sqlite3
- [cubing.js](https://github.com/cubing/cubing.js) for scrambles, BT cube I/O, KPuzzle state, `<twisty-player>` 3D viewer
- Plain ES modules served as static files (no build step)

## Layout

| Path | What |
|---|---|
| `spike/` | Pre-build BT prototype — minimal page that pairs a GAN cube and logs moves. Served by tiny static `server.js`. |
| `src/` | Backend (Fastify + better-sqlite3) — `POST /api/solves`, `GET /api/solves/:id`, `GET /api/health` |
| `public/` | Frontend (single-page) — TBD |

## Constraints

- Web Bluetooth = Chromium-based browsers only (Chrome, Edge, Brave). No Firefox, no iOS Safari.
- Web Bluetooth requires a **secure context** — page must be served over HTTPS or `localhost`. LAN IPs over plain HTTP are rejected by the browser.
