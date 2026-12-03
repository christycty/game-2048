# Runtime

How the client, API, and host Ollama run together. Human quick path: [../getting-started.md](../getting-started.md). Every Compose service sits behind a profile: `docker compose up` alone starts nothing.

## Local processes

Typical loop:

1. Ollama on the host at `http://localhost:11434`, with the model named in `OLLAMA_MODEL` (default `gemma4:latest`).
2. API from `server/` on `127.0.0.1:${API_HOST_PORT}` (default `8000`).
3. Client from `client/` on `localhost:${CLIENT_HOST_PORT}` (default `5173`; Vite loads those names from the repo-root `.env`). Vite binds `localhost`, which can resolve to `::1` only, so `127.0.0.1` may be refused.

The page calls **same-origin** `/suggest`, `/client-events`, and `/replays` by default. Vite proxies those paths to `http://127.0.0.1:${API_HOST_PORT}` (override with `API_PROXY_TARGET`); `/replays` must be a **prefix** proxy so `GET /replays/{id}` works. Set `VITE_API_BASE_URL` to an absolute API origin only when you intentionally bypass the proxy. CORS allows `http://localhost:${CLIENT_HOST_PORT}` and `http://127.0.0.1:${CLIENT_HOST_PORT}` for that absolute-origin case.

Host API env comes from `server/.env` or the shell. Copy `server/.env.example` for local uvicorn. That file is not read by Compose for the API container. Keep `CLIENT_HOST_PORT` in sync with the page port when you use absolute API URLs.

## Worktrees and ports

Multiple checkouts on one machine collide on Compose project name and on host ports. In the repo-root `.env` (from `.env.example`):

| Variable | Role |
|---|---|
| `COMPOSE_PROJECT_NAME` | Distinct Compose project (networks, volumes, container names) |
| `API_HOST_PORT` | Host loopback port published for the **dev** API (default `8000`) |
| `CLIENT_HOST_PORT` | Host loopback port for Vite / nginx (default `5173`); also drives API CORS |
| `PROMETHEUS_HOST_PORT` | Host loopback port for Prometheus (default `9090`) |
| `GRAFANA_HOST_PORT` | Host loopback port for Grafana (default `3000`) |
| `COMPOSE_OLLAMA_BASE_URL` | Optional override for the API container’s Ollama URL (default `http://host.docker.internal:11434`) |
| `COMPOSE_PHOENIX_COLLECTOR_ENDPOINT` | Optional override for the API container’s Phoenix base URL (default `http://host.docker.internal:6006`) |

Container-listen ports stay `8000` (API), `5173` / `80` (client), `9090` / `3000` (metrics). Only the **host** mapping moves.

Default LLM attempt timeout is 20s and suggestion budget 40s (budget must cover two attempts). Phoenix export is opt-in (`EXPORT_TRACES=true`): host uvicorn reads `EXPORT_TRACES` / `PHOENIX_COLLECTOR_ENDPOINT` from `server/.env` (or the shell). Compose `dev` / `prod` pass through `EXPORT_TRACES` from the root `.env` (default `false`) and inject `COMPOSE_PHOENIX_COLLECTOR_ENDPOINT` the same way they do for Ollama. Optional `PHOENIX_API_KEY` is passed through Compose with the same bearer rules as the host. The API stays healthy if export is off or the collector is down.

## Compose

From the repo root:

```bash
cp .env.example .env   # then set COMPOSE_PROJECT_NAME + ports for this worktree
docker compose --profile dev up
docker compose --profile prod up
# optional scrapers alongside either API profile:
docker compose --profile dev --profile metrics up
```

| Profile | Services | Ports (loopback only) |
|---|---|---|
| `dev` | `dev` (API with reload), `client-dev` (Vite) | API `${API_HOST_PORT}`→8000, client `${CLIENT_HOST_PORT}`→5173 |
| `prod` | `prod` (API, **unpublished**), `client` (nginx) | client `${CLIENT_HOST_PORT}`→80 only |
| `metrics` | `prometheus`, `grafana` (pair with `dev` or `prod`) | Prometheus `${PROMETHEUS_HOST_PORT}`→9090, Grafana `${GRAFANA_HOST_PORT}`→3000 |

Published ports bind `127.0.0.1` and `::1` so a LAN peer cannot reach them. Prod does **not** publish the API. The page origin is the client host port; nginx in the client image forwards `/suggest`, `/client-events`, and prefix `/replays` to `prod:8000` on the Compose network (Docker DNS `127.0.0.11`, 50s read timeout on `/suggest` over the 40s suggestion budget). Dev Compose still publishes the API so a host process can call it; `client-dev` sets `API_PROXY_TARGET=http://dev:8000`. Replay SQLite defaults to `REPLAY_DB_PATH=data/replays.sqlite3` (TTL via `REPLAY_TTL_SECONDS`); mount/persist that path if the API container should keep links across restarts. Production-scale hosts often use object storage (S3/GCS/R2) + lifecycle TTL instead — out of scope here.

Ollama stays on the host. Inside the API container the default URL is `http://host.docker.internal:11434`. Set `COMPOSE_OLLAMA_BASE_URL` in the root `.env` to override that. Do not set `OLLAMA_BASE_URL` in the root `.env`: that name is for a host uvicorn process (`server/.env.example` uses localhost), and Compose must not replace the container URL with it. Same rule for Phoenix: use `COMPOSE_PHOENIX_COLLECTOR_ENDPOINT`, not `PHOENIX_COLLECTOR_ENDPOINT`, in the root `.env`.

Phoenix (OTLP traces) also stays on the host by default (`http://host.docker.internal:6006`). Override with `COMPOSE_PHOENIX_COLLECTOR_ENDPOINT`. Do not set `PHOENIX_COLLECTOR_ENDPOINT` in the root `.env` for the same reason as Ollama. Set `EXPORT_TRACES=true` in the root `.env` (Compose) or `server/.env` (host uvicorn) once a collector is running; CI keeps export off on the API image.

`host.docker.internal` is added via `host-gateway` so Linux Docker Engine can resolve it. Docker Desktop can reach an Ollama bound to `127.0.0.1` at that name. Linux Docker Engine cannot: start that Ollama with `OLLAMA_HOST=0.0.0.0`.

Dev client mounts `./client` and keeps Linux `node_modules` in a named volume. `CHOKIDAR_USEPOLLING=true` keeps Vite watching under Docker. The entrypoint reinstalls modules when `package-lock.json` changes.

### Suggestion rate limit

Two layers for **both** LLM and Expectimax (separate buckets / gates so modes do not share budget or capacity).

**Layer 1 — hard ceiling (spend / runaway safety):** per-mode sliding window (`SUGGEST_RATE_LIMIT_WINDOW_SECONDS`, default 60s):

| Mode | Env | Default |
|---|---|---|
| LLM | `SUGGEST_RATE_LIMIT_REQUESTS` | 60 |
| Expectimax | `SUGGEST_RATE_LIMIT_EXPECTIMAX_REQUESTS` | 360 |

Expectimax spend default is sized for a **design load of ~4 concurrent Auto Play tabs**. `SETTLE_MS` + `AUTO_PLAY_GAP_MS` (~910ms) is an **upper-bound** cadence if search were free (~65/min per tab); real Auto Play is slower because suggest latency is extra. Cap uses that upper bound: `4 × ~65 × ~1.4 cushion ≈ 360` / window. Prove with `pytest --load -m load` (expectimax cadence: full-window soak at 360 with **0** spend `429` and `ok` > 120; undersized spend cap trips; undersized `EXPECTIMAX_MAX_IN_FLIGHT=1` trips capacity). Raise spend via env up to 600 if needed.

**Layer 2 — capacity gate (real throttle):** independent in-flight caps per mode:

| Mode | Env | Default | Limits |
|---|---|---|---|
| LLM | `LLM_MAX_IN_FLIGHT` | `1` | Concurrent Ollama admits |
| Expectimax | `EXPECTIMAX_MAX_IN_FLIGHT` | `4` | Concurrent CPU searches (matches demo tab count) |

Modes do not share slots. Same `429` contract for both.

Either layer returns `429` with `Retry-After`, but **details differ**: spend uses `detail: "too many suggestions"` + `X-Suggest-Limit: spend`; capacity uses `detail: "model busy"` + `X-Suggest-Limit: capacity` + short `Retry-After: 1`. Spend `Retry-After` is remaining window seconds (often `60` when just filled) but **also collapses to `1` near window end** — prefer detail / `X-Suggest-Limit` over `Retry-After` alone. Auto Play **retries** capacity a few times with that backoff, and **stops** on spend. The caps are not per browser: in prod the only caller is nginx. A mid-run cancel (`499`) releases **that request’s** hard-ceiling token and its in-flight slot so Stop/disconnect does not burn the mode cap, a sibling’s hit, or capacity. Auto Play may still hit the hard ceiling only as a safety net; under normal serial play the capacity gate dominates.

**Verify (no code reading):** from `server/`, `pytest tests/test_rate_limit.py tests/test_suggest.py tests/test_suggest_http_contract.py tests/test_cancel.py -q` — expect gate unit tests, capacity (`model busy`) vs spend (`too many suggestions`) HTTP cases for **LLM and Expectimax** (incl. spend `Retry-After` collapse to `1`), cancel frees LLM and Expectimax in-flight slots **and** refunds each mode’s spend hit, mid-flight occupancy under `max_in_flight=2` for both modes, and concurrent isolation with `LLM_MAX_IN_FLIGHT=2` / `EXPECTIMAX_MAX_IN_FLIGHT=4`. Full ladder (incl. opt-in `--load` + image smokes): [server.md](server.md#verification-checklist).

### Client-events integrity gate

`POST /client-events` has its own process-wide sliding window (`CLIENT_EVENTS_RATE_LIMIT_REQUESTS` / `CLIENT_EVENTS_RATE_LIMIT_WINDOW_SECONDS`, default 60 / 60s), separate from the suggest buckets. Over the cap → `429` + `Retry-After` and no scrape bump. Compose passes the same env names from the root `.env` (like the suggest caps). This is ops metric trust (harder to spam Grafana casually), not player auth. The page already ignores beacon failures.

`/replays` uses separate caps: `REPLAY_RATE_LIMIT_REQUESTS` (POST, default 30) and `REPLAY_GET_RATE_LIMIT_REQUESTS` (GET, default 120) over `REPLAY_RATE_LIMIT_WINDOW_SECONDS` (default 60).

**Verify:** `pytest tests/test_suggest_http_contract.py -q` — beacons under the cap still `204` + scrape series; exhausted cap → `429` with counter unchanged; suggest and beacon limits stay independent.

### Metrics profile

`GET /metrics` on the API is always on (Prometheus text). Pair `--profile metrics` with `dev` or `prod` to scrape it:

- Prometheus scrapes Compose DNS `api:8000` (`dev` and `prod` both publish that alias) every **5s**.
- Grafana **GenAI ops** (`/d/game2048-genai`): API row (`/suggest` by status, suggest by source, latency p50/p95, in-flight POSTs via `max_over_time` — often 0 while idle or when calls finish between scrapes, suggest limit rejects by `capacity` vs `spend`), Client row (fail / rate_limit / model_busy / cancel beacons), and LLM row (success rate excluding cancelled, outcomes incl. cancelled, error types, duration p50/p95, tokens). Unstacked rate lines; legend **Last \*** skips idle zeros. Inventory: [telemetry.md](telemetry.md).
- Anonymous Viewer access on loopback; no Alertmanager or retention stack. Prometheus Graph is ad-hoc only.

Config lives under `observability/` (`prometheus.yml`, Grafana provisioning).

## Images

```bash
docker build -t game-2048-server ./server
docker build -t game-2048-client ./client   # default target is prod (nginx)
```

Server image: `python:3.12-slim`, locked `uv sync --frozen --no-dev` into `/opt/venv` (`UV_PROJECT_ENVIRONMENT=/opt/venv`, keeping the virtualenv outside `/app` so Compose `dev` `./server:/app` bind-mounts do not shadow it), running uvicorn on `0.0.0.0:8000` as non-root `appuser`. Client Dockerfile stages: `dev` (Vite), `build`, `prod` (nginx serving `dist`, SPA `try_files`, plus `/suggest` and `/client-events` proxies). Local env files are dockerignored.

## CI

`.github/workflows/ci.yml` (`pull_request`, `push` to `main`, and `workflow_dispatch`; four required jobs + optional load):

- Docs (Python 3.12): script unit tests, `check_doc_links.py` (**fails** on broken links), freshness nudge (`check_docs_freshness.py`, warn-only).
- Server: locked `uv sync --frozen --extra dev`, `ruff format --check`, `ruff check`, `pytest` (e2e and load off; `EXPORT_TRACES` off for tests). Metrics stay on regardless.
- Client (Node 22): install, lint, test, build.
- Docker: build both images; client image smoke (`id="root"`); API image with `APP_ENV=prod` + `EXPORT_TRACES=false` (health); **`scripts/smoke_api_images.sh`** (CI `docker run` + `prod` alias) — health, prod `/docs`+`/openapi.json` 404, expectimax `/suggest` + `/client-events` through nginx, `GET /metrics` with joined `/suggest`+`200` sample + `outcome="fail"`, nginx does not proxy `/health` or `/metrics`; Compose config checks for default Ollama/Phoenix URLs on `host.docker.internal`, loopback publish binds, **prod API unpublished** (client still publishes `${CLIENT_HOST_PORT}`→80), the `api` alias, metrics-profile ports, `API_HOST_PORT` / `CLIENT_HOST_PORT` / `PROMETHEUS_HOST_PORT` / `GRAFANA_HOST_PORT` remaps, Compose API `EXPORT_TRACES` default `false` plus opt-in `true`, and `COMPOSE_OLLAMA_BASE_URL` / `COMPOSE_PHOENIX_COLLECTOR_ENDPOINT` overrides.
- **Load** (manual only): `workflow_dispatch` with `run_load` (default on) installs locked deps via `uv sync --frozen --extra dev` and runs `pytest --load -m load` against FakeLLM; set `load_only` to skip docs/lint/client/docker. Not required on every PR. Local checklist: [server.md](server.md#verification-checklist).

## Not in this layout

There is no TLS terminator, no auth, and no public demo host. Metrics Compose has no Alertmanager or long retention. A later host would push the images CI already builds, pin tags, terminate TLS, and keep the model on a private network.
