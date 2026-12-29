# Environment and Deployment

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. What you need

Node 22.12 or later and pnpm. The hackathon build needs no Docker, Postgres or Redis: the database runs inside the app. Section 2 describes the full product.

## 2. Local services

| Service | Image | Host port |
|---|---|---|
| Postgres | `pgvector/pgvector:1.0.0-pg17` | 55432 |
| Redis | Redis 7 or later, `noeviction` | 56379 |
| SeaweedFS | `chrislusf/seaweedfs`, S3 API | 58333 |
| Mailpit | SMTP and web inbox | 51025, 58025 |
| AI service | Built locally | 58000 |
| API, web | Run on the host for fast reload | 53000, 55173 |

Ports bind to `127.0.0.1`. Images are pinned to an exact version. `docker-compose.yml` is created in Stage 1.

MinIO is not used: its community images were withdrawn in October 2025 and the repository was archived in 2026.

## 3. Configuration

Names are in [.env.example](../.env.example). Each process validates its configuration at startup.

## 4. Langfuse

Self-hosting needs web, worker, Postgres, Redis, ClickHouse and object storage; Langfuse's guide suggests about 8 GiB for ClickHouse alone. The free cloud plan lists 50,000 units per month and 30 days of access. The proposal is cloud for development, metadata only (D-010).

## 5. Deployment

**Hackathon build:** one Node process serves the website and the API at one address, with Postgres and pgvector. Two ways are prepared:

- **Own server:** `deploy/create-vm.sh` makes a free Oracle Cloud machine, and `deploy/setup-server.sh` installs Postgres, the app and Caddy with HTTPS. It restores the previous version if a new one does not start, and backs up the database daily.
- **Another local database:** without `DATABASE_URL`, `DATA_DIR` names the folder of the embedded database. The made-up academy uses `.data/academy`.
- **Render:** `render.yaml` runs the app as one free service. `DATABASE_URL` points to a hosted Postgres with pgvector, such as Neon.

The rest of this section describes the full product.

Target for the MVP is one Linux server running Docker Compose:

- Reverse proxy with automatic TLS, serving the web build and proxying `/api` and `/ws` on one origin. The session cookie and WebSocket depend on a shared origin.
- `api`, `worker` and `ai-service` as non-root containers with health checks and resource limits. Only the proxy is public.
- Managed Postgres with pgvector and managed S3 are preferred where available.

**Release order:** back up → run migrations as a separate job → start the new version → readiness check → switch. Migrations are backward compatible for one release, so rollback means running the previous image.

Hosting provider, domain and region are undecided. They are needed by Stage 12.
