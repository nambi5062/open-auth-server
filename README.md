<div align="center">

# Vaayil — the gateway to your apps

**வாயில்** · *vaa-yil* · classical Tamil for "gateway / entrance"

A self-hosted authentication server you actually own. Register, login, refresh, logout — with **per-session refresh-token rotation and reuse detection**, **role-based access**, and a database layer that can be swapped between **PostgreSQL** and **MongoDB** without touching a line of business logic.

[![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![Node](https://img.shields.io/badge/Node-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-6%2B-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)](#self-hosting)
[![Status](https://img.shields.io/badge/status-pre--1.0-orange)](#faq)

</div>

---

## Why Vaayil

- 🚪 **Self-hosted, no vendor lock-in.** Your users, your database, your binary. No per-MAU pricing.
- 🔁 **Refresh-token rotation with reuse detection.** A stolen refresh token gets exactly *one* use before the entire session is killed — industry-standard, transactional, and tested.
- 🗄️ **BYO database — PostgreSQL or MongoDB.** Switch with a single env var. Services never see the underlying driver.
- 🛡️ **Role-based access built in.** `@Roles('admin')` decorator + global JWT guard. Roles are validated at boot.
- 📦 **One container, one command.** Multi-stage Docker image, non-root runner, `/health` endpoint, healthcheck wired in.
- 🧱 **Small enough to read in an afternoon.** No Passport, no opaque framework magic — just NestJS, `@nestjs/jwt`, raw SQL / mongoose, and zod for env validation.

---

## Table of Contents

1. [Quick start (Docker)](#quick-start-docker)
2. [Try it in 60 seconds — curl walkthrough](#try-it-in-60-seconds--curl-walkthrough)
3. [API reference](#api-reference)
4. [Configuration](#configuration)
5. [Self-hosting](#self-hosting)
6. [How it works](#how-it-works)
7. [Database schema](#database-schema)
8. [Database migrations / initialization](#database-migrations--initialization)
9. [Folder structure](#folder-structure)
10. [Extending: roles, OAuth, more DB providers](#extending-roles-oauth-more-db-providers)
11. [Testing](#testing)
12. [Roadmap](#roadmap)
13. [FAQ](#faq)
14. [Contributing](#contributing)
15. [License](#license)

---

## Quick start (Docker)

You need **Docker** + **Docker Compose**. Pick one of the two paths below — they each get you from `git clone` to a working `/health` in under five minutes.

### Path A — with bundled PostgreSQL

```bash
git clone <this-repo> vaayil && cd vaayil

# 1. Configure
cp .env.example .env
# Edit .env — at minimum set JWT_SECRET to a 16+ char random string.
# Leave DATABASE_PROVIDER=postgresql.
# Set DATABASE_URL=postgres://openauth:openauth@postgres:5432/openauth

# 2. Start Postgres + the app
docker compose --profile postgres up -d --build

# 3. Run migrations (one-time; rerun after pulling new ones)
docker compose --profile migrate run --rm migrate

# 4. Verify
curl http://localhost:3004/health
# → { "status": "ok", "db": "ok", ... }
```

### Path B — with bundled MongoDB

```bash
git clone <this-repo> vaayil && cd vaayil

# 1. Configure
cp .env.example .env
# Edit .env:
#   JWT_SECRET=<16+ char random string>
#   DATABASE_PROVIDER=mongodb
#   DATABASE_URL=mongodb://mongo:27017/openauth?replicaSet=rs0&directConnection=true

# 2. Start MongoDB + the app
docker compose --profile mongo up -d --build

# 3. Create collections + sync indexes (idempotent; re-run when schemas change)
pnpm db:mongo:init
# OR, if you don't have pnpm locally:
#   docker compose exec app node dist/scripts/mongo-init.js

# 4. Verify
curl http://localhost:3004/health
# → { "status": "ok", "db": "ok", ... }
```

> **Why MongoDB needs a replica set:** the refresh-token rotation algorithm runs inside a multi-document transaction (`session.withTransaction()`), which MongoDB only allows on replica sets. The bundled `mongo` service is a single-node replica set (`rs0`) and self-initiates on first start.

---

## Try it in 60 seconds — curl walkthrough

With the server running, paste this whole block into your shell. It registers a user, logs in, refreshes the tokens, hits the protected `/auth/me`, and logs out — verifying every endpoint end-to-end.

```bash
BASE=http://localhost:3004

# 1. Register
REG=$(curl -s -X POST $BASE/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"username":"alice","email":"alice@example.com","password":"hunter2hunter2"}')
echo "$REG" | jq .

ACCESS=$(echo "$REG" | jq -r '.tokens.accessToken')
REFRESH=$(echo "$REG" | jq -r '.tokens.refreshToken')

# 2. Whoami
curl -s $BASE/auth/me -H "Authorization: Bearer $ACCESS" | jq .

# 3. Rotate the refresh token
ROT=$(curl -s -X POST $BASE/auth/refresh \
  -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"$REFRESH\"}")
NEW_ACCESS=$(echo "$ROT" | jq -r '.tokens.accessToken')
NEW_REFRESH=$(echo "$ROT" | jq -r '.tokens.refreshToken')
echo "rotated. old refresh is now single-use-spent."

# 4. Confirm the OLD refresh token now kills the session (reuse detection)
curl -s -X POST $BASE/auth/refresh \
  -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"$REFRESH\"}" | jq .
# → 401, and the whole session is revoked. The new pair above is dead too.

# 5. Log in fresh and log out cleanly
LOGIN=$(curl -s -X POST $BASE/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"identifier":"alice","password":"hunter2hunter2"}')
TOK=$(echo "$LOGIN" | jq -r '.tokens.accessToken')

curl -s -X POST $BASE/auth/logout -H "Authorization: Bearer $TOK" -o /dev/null -w "%{http_code}\n"
# → 204
```

If every step prints what's described, you've got a working install. 🎉

---

## API reference

All endpoints return JSON. Errors follow a uniform envelope:

```json
{
  "statusCode": 401,
  "error": "UnauthorizedException",
  "message": "Invalid credentials",
  "path": "/auth/login",
  "timestamp": "2026-05-19T12:34:56.789Z"
}
```

| Method | Path             | Auth        | Purpose                                                  |
|--------|------------------|-------------|----------------------------------------------------------|
| POST   | `/auth/register` | public      | Create a user, issue first token pair                    |
| POST   | `/auth/login`    | public      | Verify credentials, issue token pair                     |
| POST   | `/auth/refresh`  | public      | Rotate refresh token; returns a fresh pair               |
| POST   | `/auth/logout`   | Bearer      | Revoke the current session (204)                         |
| GET    | `/auth/me`       | Bearer      | Return the authenticated user's profile + current roles  |
| GET    | `/health`        | public      | DB-backed liveness probe (used by Docker healthcheck)    |

### `POST /auth/register`

```json
// Request — at least one of username/email is required
{ "username": "alice", "email": "alice@x.com", "password": "min8chars" }

// 201 Response
{
  "user": {
    "id": "...",
    "username": "alice",
    "email": "alice@x.com",
    "defaultRole": "user",
    "roles": ["user"],
    "metadata": {},
    "createdAt": "..."
  },
  "tokens": {
    "accessToken": "...",
    "refreshToken": "...",
    "accessTokenExpiresAt": "...",
    "refreshTokenExpiresAt": "..."
  }
}
```

### `POST /auth/login`

```json
// Request — identifier matches either username OR email
{ "identifier": "alice", "password": "min8chars" }
// 200 Response — same shape as /register
```

### `POST /auth/refresh`

```json
// Request
{ "refreshToken": "<the opaque token from a previous response>" }
// 200 Response
{ "tokens": { "accessToken": "...", "refreshToken": "...", "...": "..." } }
```

The previous refresh token is now single-use. Replaying it triggers reuse detection and revokes the entire session.

### `POST /auth/logout`

`Authorization: Bearer <accessToken>` → **204 No Content**. The session is marked revoked; subsequent calls with the same access token fail because `TokenService.verifyAccessToken` also checks `sessions.revoked_at`.

### `GET /auth/me`

`Authorization: Bearer <accessToken>` → the user's public profile including the *current* `roles[]` (always re-read from the DB, not from the JWT claim).

### Protecting your own endpoints

Anything not marked `@Public()` requires a valid access JWT (the `JwtAuthGuard` is global). Role-gate a route with `@Roles('admin')`:

```ts
@Roles('admin')
@UseGuards(RolesGuard)
@Get('admin/stats')
stats(@CurrentUser() me) { /* ... */ }
```

---

## Configuration

All variables are validated by zod at startup. A misconfiguration **fails fast** with a readable error — the server refuses to boot rather than running with bad config.

| Variable                  | Required | Default       | Notes                                                                 |
|---------------------------|----------|---------------|-----------------------------------------------------------------------|
| `PORT`                    | no       | `3004`        |                                                                       |
| `ALLOWED_ORIGINS`         | no       | `*`           | `*` or comma-separated list of origins for CORS                       |
| `DATABASE_PROVIDER`       | **yes**  | —             | `postgresql` or `mongodb`. Picks the repository implementations at boot. |
| `DATABASE_URL`            | **yes**  | —             | Postgres: `postgres://user:pass@host:5432/dbname` · Mongo: `mongodb://…` or `mongodb+srv://…` (must point at a replica set) |
| `JWT_SECRET`              | **yes**  | —             | Min 16 characters                                                     |
| `ACCESS_TOKEN_TTL_MIN`    | no       | `15`          | Access JWT lifetime in minutes                                        |
| `REFRESH_TOKEN_TTL_DAYS`  | no       | `7`           | Refresh token lifetime in days                                        |
| `SESSION_TTL_DAYS`        | no       | `30`          | Absolute session cap                                                  |
| `AUTH_DEFAULT_ROLE`       | **yes**  | —             | Must be a member of `AUTH_ALLOWED_ROLES`                              |
| `AUTH_ALLOWED_ROLES`      | **yes**  | —             | Comma-separated, e.g. `user,admin,moderator`                          |
| `BCRYPT_COST`             | no       | `12`          | bcrypt salt rounds (4–15)                                             |

**MongoDB URLs:** any special character (`@ : / ? # %`) inside the password must be URL-encoded (e.g. `@` → `%40`). An unencoded `@` causes the URL parser to pick the wrong host and surfaces as `querySrv ENOTFOUND _mongodb._tcp.<garbage>`.

---

## Self-hosting

### Bring your own database

If you already run Postgres or MongoDB, skip the bundled DB profile and point `DATABASE_URL` at your own host.

```bash
# .env — Postgres example
DATABASE_PROVIDER=postgresql
DATABASE_URL=postgres://user:pass@your-db.example.com:5432/openauth

docker compose up -d --build app
docker compose --profile migrate run --rm migrate
```

```bash
# .env — MongoDB example (Atlas or any replica set)
DATABASE_PROVIDER=mongodb
DATABASE_URL=mongodb+srv://user:pass@cluster.example.mongodb.net/openauth

docker compose up -d --build app
pnpm db:mongo:init           # one-time: create collections + sync indexes
```

### What's inside the image

- **Multi-stage `Dockerfile`** with four targets: `deps`, `builder`, `migrate`, `runner`. The production `runner` is non-root, ships only `dist/` + prod `node_modules`, exposes a `HEALTHCHECK` that hits `/health`.
- **Base image:** `node:22-bookworm-slim` — small, but with full glibc so `bcrypt`'s prebuilt native binding loads cleanly.
- **`/health` endpoint** does a real DB ping (`SELECT 1` for Postgres, `admin.ping()` for Mongo) with a 2s timeout and returns `503` if unreachable.
- **`migrate` stage** is a separate slim image containing only `drizzle-kit` + the SQL migration files. The production image does NOT ship the schema source or `drizzle-kit`. (For Mongo, run `pnpm db:mongo:init` from any host that can reach `DATABASE_URL`.)

### Compose profiles

| Profile     | Brings up         | When to use                                                          |
|-------------|-------------------|----------------------------------------------------------------------|
| `postgres`  | `app` + `postgres`| You want the bundled Postgres for dev/self-hosted single-node.       |
| `mongo`     | `app` + `mongo`   | You want the bundled MongoDB (auto-initiated `rs0` replica set).     |
| `migrate`   | `migrate` (one-shot) | Manually invoke Drizzle migrations against the active Postgres.  |
| *(none)*    | `app` only        | You're bringing your own database via `DATABASE_URL`.                |

### Day-to-day

```bash
# Replace --profile postgres with --profile mongo if you chose MongoDB.
docker compose --profile postgres logs -f app    # tail logs
docker compose --profile postgres restart app    # restart app only
docker compose --profile postgres down           # stop everything (keeps volume)
docker compose --profile postgres down -v        # stop + WIPE the database
```

### Production checklist

- [ ] **`JWT_SECRET`** is a 32+ byte random string, stored in your secrets manager — not committed.
- [ ] **`ALLOWED_ORIGINS`** is set to the explicit list of your frontends, not `*`.
- [ ] The server runs behind **TLS** (reverse proxy / load balancer terminating HTTPS).
- [ ] The DB volume (`pg_data` or `mongo_data`) is on **persistent storage** with backups.
- [ ] **`BCRYPT_COST`** is `12+` (raise it if your CPU can afford a longer hash).
- [ ] The bundled MongoDB has **no auth enabled** by default — for production, use Atlas or a self-hosted Mongo with `--auth` and pass credentials via `DATABASE_URL`.
- [ ] `AUTH_ALLOWED_ROLES` is the closed set of roles your app will ever use — adding one later requires a restart.

---

## How it works

### Architecture at a glance

```
                ┌──────────────────┐
HTTP request →  │   AuthController │  (DTOs validated by class-validator)
                └────────┬─────────┘
                         ▼
                ┌──────────────────┐         ┌──────────────────┐
                │   AuthService    │ ─────▶  │   UserService    │
                └────────┬─────────┘         └──────────────────┘
                         ▼
                ┌──────────────────┐
                │  TokenService    │  (issuePair / rotate / revokeSession / verifyAccess)
                └────────┬─────────┘
                         ▼
        ┌────────────────┴────────────────┐
        ▼                                 ▼
  Interface tokens                 JwtService (HS256)
  USER_REPOSITORY                  signs / verifies access JWTs
  USER_ROLE_REPOSITORY
  SESSION_REPOSITORY
  REFRESH_TOKEN_REPOSITORY
        │
        ▼
  ┌─────────────────────────────────┐
  │   DatabaseModule (Global)       │   switches on DATABASE_PROVIDER
  │                                 │
  │   postgres/ → raw SQL impls     │
  │   mongo/    → mongoose impls    │
  └─────────────────────────────────┘
```

**Key principle:** services never see Drizzle types or `postgres.Sql` or `mongoose.Model`. They only see plain TypeScript row types (`UserRow`, `SessionRow`, etc.) returned by the interface implementations.

### Register / Login → issue token pair

1. User submits credentials.
2. `AuthService` validates them, fetches the user's roles from `user_roles`.
3. `TokenService.issueTokenPair`:
   - Inserts a row into `sessions` (this row IS the token family — its `id` becomes the `sid` claim).
   - Generates a 32-byte opaque refresh token, hashes with SHA-256, stores **only the hash** in `refresh_tokens`.
   - Signs an access JWT with `{ sub: userId, sid: sessionId, roles: [...] }`.
4. Returns `{ accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }`.

### Refresh → rotate (the security-critical path)

For each refresh, all of this happens **inside a single DB transaction**:

```
1. Hash the incoming refresh token (SHA-256).
2. SELECT FROM refresh_tokens WHERE token_hash = $hash FOR UPDATE.
   ─ Not found?           → 401
3. SELECT FROM sessions WHERE id = $session_id FOR UPDATE.
   ─ session.revoked_at is set?  → 401
4. refresh_tokens.used_at is set?   ← REUSE DETECTED
   ─ Revoke the WHOLE session (reason='reuse_detected').
   ─ Every sibling refresh token in the family is now dead.
   ─ Return 401.
5. expired?  → 401
6. Happy path:
   ─ UPDATE refresh_tokens SET used_at = now() WHERE id = $current_id
   ─ INSERT a new refresh_tokens row (parent_id = $current_id, fresh hash)
   ─ UPDATE current row SET replaced_by_id = $new_id
   ─ UPDATE sessions SET last_used_at = now()
   ─ Sign a new access JWT (with FRESH roles re-read from user_roles)
   ─ Return the new pair.
```

This is the industry-standard reuse-detection pattern. A stolen refresh token can be used **once** — the moment either the attacker OR the legitimate user uses the next rotation, the other side's attempt triggers reuse detection and kills the whole session.

### Logout

`UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout'`. The access JWT remains valid until its TTL expires — but `TokenService.verifyAccessToken` also checks `sessions.revoked_at`, so the access token effectively dies too. This costs one extra DB read per authenticated request; it's intentional.

### Database provider abstraction

The whole provider switch lives in **one file**: `src/database/database.module.ts`. It is a `@Global()` `DynamicModule` whose `forRoot()` static method reads `process.env.DATABASE_PROVIDER` at module-build time and returns the matching set of providers:

```ts
// database.module.ts (abbreviated)
@Global()
@Module({})
export class DatabaseModule {
  static forRoot(): DynamicModule {
    const raw = process.env.DATABASE_PROVIDER;
    if (raw !== 'postgresql' && raw !== 'mongodb') {
      throw new Error(`DATABASE_PROVIDER must be one of "postgresql" or "mongodb" — got "${raw ?? '(unset)'}"`);
    }
    const providers = raw === 'postgresql' ? postgresProviders() : mongoProviders();
    return { module: DatabaseModule, providers, exports: exportedTokens };
  }
}
```

Each branch returns the same five abstraction tokens bound to provider-specific implementations:

| Token                      | Postgres binding           | Mongo binding                 |
|----------------------------|----------------------------|-------------------------------|
| `USER_REPOSITORY`          | `PgUserRepository`         | `MongoUserRepository`         |
| `USER_ROLE_REPOSITORY`     | `PgUserRoleRepository`     | `MongoUserRoleRepository`     |
| `SESSION_REPOSITORY`       | `PgSessionRepository`      | `MongoSessionRepository`      |
| `REFRESH_TOKEN_REPOSITORY` | `PgRefreshTokenRepository` | `MongoRefreshTokenRepository` |
| `DATABASE_HEALTH`          | `PgDatabaseHealthCheck`    | `MongoDatabaseHealthCheck`    |

Services inject these tokens — never the concrete classes:

```ts
@Inject(USER_REPOSITORY) private readonly users: IUserRepository,
```

…so swapping providers is a Nest DI binding swap, not a refactor. Any value other than `postgresql` or `mongodb` causes the app to refuse to boot — the "unhandled provider" case is handled by failing fast at startup, not by silent fallback.

---

## Database schema

The tables below are the **Postgres** schema (canonical, with the strictest constraints). The **MongoDB** schema mirrors them collection-for-collection (`users`, `user_roles`, `sessions`, `refresh_tokens`) with equivalent indexes — sparse unique on `username`/`email`, compound unique on `(userId, role)`, unique on `tokenHash`, partial index on active sessions.

**ID format differs by provider, but the type does not.** All row types (`UserRow.id`, `SessionRow.id`, etc.) are declared `string`, and the mapper functions in each repository convert the underlying representation to a string at the boundary:

- **Postgres** uses `uuid` columns — `id` is a 36-char UUID like `7a8b9c10-1d2e-3f4a-5b6c-7d8e9f0a1b2c`.
- **MongoDB** uses native `ObjectId` `_id`s — `id` is the 24-char hex form like `663ca0fa1d2e3f4a5b6c7d8e`. Foreign-key fields (`userId`, `sessionId`, `parentId`, `replacedById`) are stored as `String`, holding the hex representation of the referenced `_id`.

Consumers (services, controllers, JWT payloads) never need to know which form they're holding — the `string` contract is identical.

### `users`

| column          | type           | notes                                                |
|-----------------|----------------|------------------------------------------------------|
| id              | uuid PK        | `gen_random_uuid()`                                  |
| username        | varchar(50)    | unique, nullable                                     |
| email           | varchar(255)   | unique, nullable                                     |
| password_hash   | varchar(255)   | nullable (future OAuth-only users)                   |
| default_role    | varchar(32)    | must be in `AUTH_ALLOWED_ROLES`                      |
| metadata        | jsonb          | `default '{}'::jsonb` — open-ended app data          |
| created_at      | timestamptz    |                                                      |
| updated_at      | timestamptz    |                                                      |

`CHECK (username IS NOT NULL OR email IS NOT NULL)` — every user has at least one identifier.

### `user_roles`

| column     | type        | notes                                       |
|------------|-------------|---------------------------------------------|
| id         | uuid PK     |                                             |
| user_id    | uuid FK     | `→ users.id ON DELETE CASCADE`              |
| role       | varchar(32) | validated against `AUTH_ALLOWED_ROLES`      |
| created_at | timestamptz |                                             |
| updated_at | timestamptz |                                             |

`UNIQUE (user_id, role)` — a user can't hold the same role twice. On registration the `default_role` is also inserted here, so `user_roles` is the canonical "all roles a user has" lookup.

### `sessions` — the token-family anchor

| column          | type        | notes                                                  |
|-----------------|-------------|--------------------------------------------------------|
| id              | uuid PK     | this is the `sid` claim in JWTs                        |
| user_id         | uuid FK     | `→ users.id ON DELETE CASCADE`                         |
| user_agent      | text        | nullable                                               |
| created_at      | timestamptz |                                                        |
| last_used_at    | timestamptz | bumped on every refresh                                |
| expires_at      | timestamptz | absolute session cap (default 30d)                     |
| revoked_at      | timestamptz | if set → the whole family is dead                      |
| revoked_reason  | varchar(32) | `logout` / `reuse_detected` / `admin` / `expired`      |

### `refresh_tokens`

| column         | type         | notes                                              |
|----------------|--------------|----------------------------------------------------|
| id             | uuid PK      |                                                    |
| session_id     | uuid FK      | `→ sessions.id ON DELETE CASCADE`                  |
| token_hash     | varchar(64)  | unique; **SHA-256 hex of raw token, never raw**    |
| parent_id      | uuid FK      | self-ref — rotation chain                          |
| replaced_by_id | uuid FK      | self-ref — filled when this token rotates          |
| issued_at      | timestamptz  |                                                    |
| expires_at     | timestamptz  |                                                    |
| used_at        | timestamptz  | **reuse after this is set = compromise**           |

---

## Database migrations / initialization

The data-layer setup step depends on which provider is active.

### PostgreSQL — Drizzle migrations

The Drizzle schema lives in `src/database/schema/*.schema.ts`. Migrations are SQL files committed to `src/database/migrations/`.

```bash
pnpm db:generate    # diff schema vs current state → new SQL migration file
pnpm db:migrate     # apply pending migrations to DATABASE_URL
```

**Workflow:**
1. Change a `*.schema.ts` file.
2. Run `pnpm db:generate` — drizzle-kit writes a new `NNNN_<name>.sql` under `migrations/`.
3. Review the SQL. Commit it.
4. Run `pnpm db:migrate` (locally and in your CI/deploy pipeline).

### MongoDB — collection init + index sync

Mongoose creates collections lazily on first write, but the **indexes** declared in the schemas only land if `Model.syncIndexes()` is called. The bundled init script does both — `createCollection()` (idempotent) and `syncIndexes()` per model — using the same schemas the runtime uses, so there is no drift.

```bash
pnpm db:mongo:init   # create the 4 collections and sync indexes against DATABASE_URL
```

Re-run it any time the mongoose schemas change. The script is idempotent — `NamespaceExists` (code 48) is swallowed, and `syncIndexes()` is a no-op when nothing differs.

---

## Folder structure

```
src/
├── main.ts                              # ValidationPipe, helmet, CORS, shutdown hooks
├── app.module.ts                        # imports all feature modules, registers global guard
│
├── config/
│   ├── env.schema.ts                    # zod schema → validated AppConfig type
│   └── config.module.ts
│
├── database/
│   ├── database.module.ts               # global; forRoot() switches on DATABASE_PROVIDER
│   ├── postgres/                        # provider: postgresql
│   │   ├── postgres.client.ts           # postgres-js Sql instance + graceful shutdown
│   │   ├── postgres.health.ts           # IDatabaseHealthCheck → SELECT 1
│   │   └── repositories/                # raw SQL implementations
│   ├── mongo/                           # provider: mongodb
│   │   ├── mongo.client.ts              # mongoose Connection + graceful shutdown
│   │   ├── mongo.health.ts              # IDatabaseHealthCheck → admin.ping()
│   │   ├── mongo.models.ts              # factory: registers the 4 mongoose Models
│   │   ├── schemas/                     # mongoose Schemas (one per collection)
│   │   └── repositories/                # mongoose-backed implementations
│   ├── schema/                          # Drizzle schemas — Postgres migration generation only
│   ├── migrations/                      # drizzle-kit output (committed) — Postgres only
│   └── types/                           # plain TS row types returned by repositories
│
├── common/
│   ├── decorators/                      # @Public, @Roles, @CurrentUser
│   ├── guards/                          # JwtAuthGuard (global), RolesGuard (opt-in)
│   └── filters/                         # HttpExceptionFilter (uniform error envelope)
│
├── modules/
│   ├── auth/                            # /auth/* endpoints, DTOs, AuthService
│   ├── token/                           # TokenService + repository interface tokens
│   └── user/                            # UserService + repository interface tokens
│
└── utils/
    ├── hash.util.ts                     # bcrypt wrappers
    ├── token.util.ts                    # opaque token, SHA-256, timing-safe equality
    └── time.util.ts
```

---

## Extending: roles, OAuth, more DB providers

### Adding a new role

1. Add the role name to `AUTH_ALLOWED_ROLES` in `.env`.
2. Restart the server (config is validated at boot).
3. Assign the role to a user — write a small admin endpoint that calls `userRoleRepository.add(userId, 'moderator')`.

No migration required — roles are values, not schema.

### Switching database providers

1. Set `DATABASE_PROVIDER=postgresql` **or** `DATABASE_PROVIDER=mongodb` in `.env`.
2. Set `DATABASE_URL` to a connection string for that provider.
3. Run the matching init step:
   - Postgres → `pnpm db:migrate`
   - Mongo → `pnpm db:mongo:init`
4. `pnpm start:dev`.

Services, controllers, DTOs, tests, JWT payloads, and clients do not change.

### Adding a third DB provider (e.g. MySQL)

The data access layer is repository-interface-driven. To add a new provider:

1. Implement `IUserRepository`, `IUserRoleRepository`, `ISessionRepository`, `IRefreshTokenRepository`, `IDatabaseHealthCheck` against your driver under `src/database/<provider>/repositories/`.
2. Add the literal to the `DATABASE_PROVIDER` enum in `env.schema.ts`.
3. Add a `<provider>Providers()` function and a branch in `DatabaseModule.forRoot()` that returns the new provider list. Update the unhandled-value error message to include the new literal.
4. (Optional) Add an init script under `scripts/` and a `db:<provider>:init` entry in `package.json`.
5. (Optional) Add a service block + profile in `docker-compose.yml`.

Services, controllers, DTOs, and tests do not change.

### Adding OAuth providers

The schema is ready: `users.password_hash` is nullable, so an OAuth-only user is valid. Suggested extension:

1. New table/collection `oauth_accounts` (id, user_id, provider, provider_account_id, ...).
2. New module `modules/auth/oauth/` with one strategy file per provider (`google.strategy.ts`, `github.strategy.ts`).
3. On callback, find-or-create the user, then call `TokenService.issueTokenPair` — same downstream as password login.

---

## Testing

```bash
pnpm test           # unit
pnpm test:watch
pnpm test:cov
pnpm test:e2e
```

The unit suites cover:

- `token.util` — token uniqueness, known SHA-256 vector, timing-safe equality.
- `hash.util` — bcrypt round-trip and salt randomness.
- `env.schema` — config validation including the cross-field default-role/allowed-roles check.
- `TokenService.rotate` — every `RotateOutcome` branch (`not_found`, `expired`, `session_revoked`, `reuse_detected`, `ok`) against an in-memory fake repository.

---

## Roadmap

Vaayil is pre-1.0. The path to 1.0:

- **OAuth providers** — Google & GitHub strategies on top of the existing nullable `password_hash` schema.
- **MySQL provider** — a third repository implementation behind the same `IUserRepository` / `ISessionRepository` interfaces.
- **2FA / TOTP** — opt-in second factor, stored per-user, enforced at login.
- **Magic-link login** — passwordless email flow that issues the same token pair.
- **Outbound webhooks** — fire `user.created`, `session.revoked`, `session.reuse_detected` to a configured URL.
- **Admin endpoints** — list/revoke sessions, assign roles, without writing your own admin module.
- **CI** — GitHub Actions running lint + build + unit + e2e on every PR.

Have a different priority? Open an issue.

---

## FAQ

**Is it production-ready?**
Pre-1.0. The auth core (rotation, reuse-detection, bcrypt, env validation) is solid and unit-tested. What's missing for a "yes" is a release tag, a CI pipeline, and an external security review. Try it in staging; read the rotation algorithm above; decide for yourself.

**Why no Passport?**
Passport adds a strategy abstraction this project doesn't need. `@nestjs/jwt` plus a ~30-line `JwtAuthGuard` is clearer, easier to debug, and one fewer dependency to track for CVEs.

**Why both PostgreSQL and MongoDB?**
To prove the repository abstraction is real, not theoretical. Two providers force the interface to stay honest. Pick whichever your stack already runs — you're not paying a tax for the other one.

**How is this different from Auth0 / Keycloak / Supabase Auth?**
You own the database and the binary. No vendor, no MAU pricing, no SSO seat tax, no data leaving your perimeter. The trade-off vs Keycloak: less batteries-included (no admin UI, no SAML yet) — but the codebase is small enough to read in an afternoon. The trade-off vs Auth0/Supabase: you operate it.

**Can I run it without Docker?**
Yes — `pnpm install && pnpm db:migrate && pnpm start:dev` is the same thing the Docker image does, just locally. You need Node 20+ and a reachable Postgres or Mongo replica set.

**Why a replica set for MongoDB even on a single node?**
Multi-document transactions (required by the refresh-rotation algorithm) only work on replica sets. The bundled `mongo` service is a single-node `rs0` and self-initiates — there's no manual setup.

---

## Contributing

Issues and PRs welcome. Vaayil is pre-1.0, so the public API may shift before the first tagged release — expect breaking changes called out in release notes once tags exist.

Before opening a PR:

- `pnpm lint && pnpm test` should pass.
- For schema changes: regenerate the Postgres migration (`pnpm db:generate`) and commit it; for Mongo, update the schema files and confirm `pnpm db:mongo:init` is still idempotent.
- Keep the repository abstraction intact — services depend on interface tokens, never concrete repositories.

---

## License

**Not yet licensed for redistribution.** A permissive license (likely MIT or Apache-2.0) will be added before the 1.0 tag. Until then, the source is published for evaluation; please open an issue if you need a usage clarification.
