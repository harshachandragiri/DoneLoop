# Environment and Deployment

## 1. Development machine, checked 2026-12-25

| Item | Found | Needed | Action |
|---|---|---|---|
| Node | 22.22.2 | 22.22+ | None |
| pnpm | Missing | Current | Install in Stage 1 |
| Docker and Compose | **Missing** | Required | **Install before Stage 1 finishes** |
| Python | 3.10.12 | 3.11+ for FastAPI and Langfuse | Use the 3.12 container |
| PostgreSQL | 14, port 5432 in use | 17 with pgvector | Container on 55432 |
| Redis | 6.0.16, port 6379 in use | 6.2+ recommended by BullMQ | Container on 56379 |
| Memory, disk | 38 GB, 182 GB free | – | Sufficient |

The existing local Postgres and Redis belong to other work and are not used or changed.

The folder name `DONE LOOP` contains a space. All scripts must quote paths. Renaming it to `DoneLoop` is recommended but not required.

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

Target for the MVP is one Linux server running Docker Compose:

- Reverse proxy with automatic TLS, serving the web build and proxying `/api` and `/ws` on one origin. The session cookie and WebSocket depend on a shared origin.
- `api`, `worker` and `ai-service` as non-root containers with health checks and resource limits. Only the proxy is public.
- Managed Postgres with pgvector and managed S3 are preferred where available.

**Release order:** back up → run migrations as a separate job → start the new version → readiness check → switch. Migrations are backward compatible for one release, so rollback means running the previous image.

Hosting provider, domain and region are undecided. They are needed by Stage 12.

## 6. Git access

This repository uses its own credential, stored in `.git/project-auth.config` (readable only by the owner, never committed) and loaded through a local `include.path`. It is sent as a request header scoped to `https://github.com/`.

A credential helper is not enough on this machine, because `~/.netrc` holds another account's GitHub token and Git sends that first. The header takes priority over it. Keep the remote on HTTPS: a global rule rewrites `git@github.com:` URLs to use the other token. Global Git settings and `~/.netrc` are unchanged.
