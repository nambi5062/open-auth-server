# open-auth-server

A clean, opinionated authentication server built with **NestJS 11**, **PostgreSQL**, and **raw SQL** (via `postgres-js`). Designed to be the auth backbone for your applications — register / login / refresh / logout — with **per-session refresh-token rotation and reuse detection**, **role-based access**, and a database layer that can be swapped from PostgreSQL to MongoDB without touching business logic.

---

## Table of Contents

1. [Features](#features)
2. [Architecture at a Glance](#architecture-at-a-glance)
3. [How the Auth Flow Works](#how-the-auth-flow-works)
4. [Database Schema](#database-schema)
5. [Folder Structure](#folder-structure)
6. [Getting Started](#getting-started)
7. [Environment Variables](#environment-variables)
8. [Running the Server](#running-the-server)
9. [Database Migrations](#database-migrations)
10. [API Reference](#api-reference)
11. [Testing](#testing)
12. [Extending: Roles, OAuth, MongoDB](#extending-roles-oauth-mongodb)

---

## Features

- **Username/password** AND **email/password** login on a single unified `User` model.
- **JWT access tokens** (HS256, short-lived) + **opaque refresh tokens** (32 bytes, hashed at rest).
- **Per-session token families** with full rotation and **automatic reuse detection** — if a rotated refresh token is replayed, the entire session is killed.
- **Role management** — every user has one `default_role` plus an unbounded set of additional roles via the `user_roles` table. Allowed roles are declared in env and validated at boot.
- **Raw SQL** data access (no ORM query builders) via `postgres-js`. Drizzle is used only for schema declaration + migration generation.
- **Repository interface abstraction** — services depend only on `IUserRepository`, `IUserRoleRepository`, `ISessionRepository`, `IRefreshTokenRepository`. Swapping PostgreSQL for MongoDB later is a folder addition, not a refactor.
- **Lean custom guards + `@nestjs/jwt`** (no Passport). `JwtAuthGuard` is global; opt out with `@Public()`. `RolesGuard` is opt-in via `@Roles('admin')`.
- **bcrypt** for password hashing, configurable cost.
- **Validated env** via zod — server refuses to start on bad config.
- **Uniform error envelope** via a global `HttpExceptionFilter`.

---

## Architecture at a Glance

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

**Key principle:** services never see Drizzle types or `postgres.Sql`. They only see plain TypeScript row types (`UserRow`, `SessionRow`, etc.) returned by the interface implementations.

---

## How the Auth Flow Works

### Register / Login → Issue Token Pair

1. User submits credentials.
2. `AuthService` validates them, fetches the user's roles from `user_roles`.
3. `TokenService.issueTokenPair`:
   - Inserts a row into `sessions` (this row IS the token family — its `id` becomes the `sid` claim).
   - Generates a 32-byte opaque refresh token, hashes with SHA-256, stores **only the hash** in `refresh_tokens`.
   - Signs an access JWT with `{ sub: userId, sid: sessionId, roles: [...] }`.
4. Returns `{ accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }`.

### Refresh → Rotate (the security-critical path)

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

---

## Database Schema

The tables below are the **Postgres** schema (canonical, with the strictest constraints). The **MongoDB** schema mirrors them collection-for-collection (`users`, `user_roles`, `sessions`, `refresh_tokens`) with equivalent indexes — sparse unique on `username`/`email`, compound unique on `(userId, role)`, unique on `tokenHash`, partial index on active sessions. Mongoose schemas live in `src/database/mongo/schemas/`.

**ID format differs by provider, but the type does not.** All row types (`UserRow.id`, `SessionRow.id`, etc.) are declared `string`, and the mapper functions in each repository convert the underlying representation to a string at the boundary. Concretely:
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

## Folder Structure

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
│   │       ├── user.repository.ts
│   │       ├── user-role.repository.ts
│   │       ├── session.repository.ts
│   │       └── refresh-token.repository.ts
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

## Getting Started

### Prerequisites
- **Node.js 20+**
- **pnpm 9+** (or npm/yarn — adjust commands accordingly)
- **One of:**
  - **PostgreSQL 14+** (set `DATABASE_PROVIDER=postgresql`)
  - **MongoDB 6+ as a replica set** (set `DATABASE_PROVIDER=mongodb`; Atlas, the bundled docker-compose mongo, or any self-hosted replica set works)

### Install

```bash
git clone <your-repo>
cd open-auth-server
pnpm install
```

> If pnpm asks to approve build scripts (for `bcrypt`'s native binding), accept. Or run:
> ```bash
> pnpm rebuild bcrypt
> ```

### Configure environment

```bash
cp .env.example .env
```

Edit `.env` — at minimum:
- `DATABASE_URL` — point at your Postgres
- `JWT_SECRET` — a long random string (≥16 chars; the server refuses to start otherwise)

### Run the migration

```bash
pnpm db:migrate
```

This applies `src/database/migrations/0000_*.sql`, creating `users`, `user_roles`, `sessions`, `refresh_tokens` and their indexes/constraints.

### Start the server

```bash
pnpm start:dev
```

It listens on `http://localhost:3004` (or whatever `PORT` you set).

---

## Environment Variables

All variables are validated by zod at startup. A misconfiguration fails fast with a readable error.

| Variable                  | Required | Default       | Notes                                                                 |
|---------------------------|----------|---------------|-----------------------------------------------------------------------|
| `PORT`                    | no       | `3004`        |                                                                       |
| `ALLOWED_ORIGINS`         | no       | `*`           | `*` or comma-separated list of origins for CORS                       |
| `DATABASE_PROVIDER`       | yes      | —             | `postgresql` or `mongodb`. Picks the repository implementations at boot. |
| `DATABASE_URL`            | yes      | —             | Postgres: `postgres://user:pass@host:5432/dbname` · Mongo: `mongodb://…` or `mongodb+srv://…` (must point at a replica set) |
| `JWT_SECRET`              | yes      | —             | Min 16 characters                                                     |
| `ACCESS_TOKEN_TTL_MIN`    | no       | `15`          | Access JWT lifetime in minutes                                        |
| `REFRESH_TOKEN_TTL_DAYS`  | no       | `7`           | Refresh token lifetime in days                                        |
| `SESSION_TTL_DAYS`        | no       | `30`          | Absolute session cap                                                  |
| `AUTH_DEFAULT_ROLE`       | yes      | —             | Must be a member of `AUTH_ALLOWED_ROLES`                              |
| `AUTH_ALLOWED_ROLES`      | yes      | —             | Comma-separated, e.g. `user,admin,moderator`                          |
| `BCRYPT_COST`             | no       | `12`          | bcrypt salt rounds (4–15)                                             |

---

## Running the Server

```bash
pnpm start          # production-style run
pnpm start:dev      # watch mode
pnpm start:debug    # watch + inspector
pnpm start:prod     # run compiled dist/
pnpm build          # compile to dist/
pnpm lint           # eslint --fix
pnpm format         # prettier --write
```

---

## Database Migrations / Initialization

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

Mongoose creates collections lazily on first write, but the **indexes** declared in the schemas (`partialFilterExpression` unique indexes on `users.username` / `users.email`, compound unique on `user_roles.{userId, role}`, the partial index on active sessions, unique on `refresh_tokens.tokenHash`) only land if `Model.syncIndexes()` is called. The bundled init script does both — `createCollection()` (idempotent) and `syncIndexes()` per model — using the same schemas the runtime uses, so there is no drift.

```bash
pnpm db:mongo:init   # create the 4 collections and sync indexes against DATABASE_URL
```

Re-run it any time the mongoose schemas change. The script is idempotent — `NamespaceExists` (code 48) is swallowed, and `syncIndexes()` is a no-op when nothing differs.

---

## API Reference

All endpoints return JSON unless noted. Errors follow this envelope:

```json
{
  "statusCode": 401,
  "error": "UnauthorizedException",
  "message": "Invalid credentials",
  "path": "/auth/login",
  "timestamp": "2026-05-17T12:34:56.789Z"
}
```

### `POST /auth/register` — public
```json
// Request
{
  "username": "alice",       // optional, but at least one of username/email required
  "email": "alice@x.com",    // optional
  "password": "min8chars"
}
// Response 201
{
  "user": { "id": "...", "username": "alice", "email": "alice@x.com",
            "defaultRole": "user", "roles": ["user"], "metadata": {}, "createdAt": "..." },
  "tokens": { "accessToken": "...", "refreshToken": "...",
              "accessTokenExpiresAt": "...", "refreshTokenExpiresAt": "..." }
}
```

### `POST /auth/login` — public
```json
// Request
{ "identifier": "alice OR alice@x.com", "password": "min8chars" }
// Response 200 — same shape as /register
```

### `POST /auth/refresh` — public
```json
// Request
{ "refreshToken": "<the opaque token from a previous response>" }
// Response 200
{ "tokens": { "accessToken": "...", "refreshToken": "...", ... } }
```
The previous refresh token is now single-use. Replaying it triggers reuse detection and revokes the entire session.

### `POST /auth/logout` — auth required
`Authorization: Bearer <accessToken>` → 204 No Content. Revokes the current session.

### `GET /auth/me` — auth required
Returns the authenticated user's public profile (including current `roles[]`).

### Protecting your own endpoints
- Anything not marked `@Public()` requires a valid access JWT.
- Role-gate a route with `@Roles('admin')`:
  ```ts
  @Roles('admin')
  @UseGuards(RolesGuard)
  @Get('admin/stats')
  stats(@CurrentUser() me) { ... }
  ```

---

## Docker / Self-Hosting

You can run the entire stack with Docker Compose. The compose file is **provider-agnostic** — DB services are gated behind profiles (`postgres` and `mongo` today, more later) so you opt in to the database you want.

> **Schema/index setup is MANUAL — and provider-specific.** For Postgres, the compose file ships a one-shot `migrate` service (drizzle-kit) that is NOT started by `up`; you invoke it explicitly. For MongoDB, run `pnpm db:mongo:init` against `DATABASE_URL` to create the collections and sync indexes (it's idempotent — re-run any time the mongoose schemas change). Both flows are documented under [Database Migrations / Initialization](#database-migrations--initialization).

### Quick start (with bundled Postgres)

```bash
# 1. Configure
cp .env.example .env
# → edit JWT_SECRET (16+ chars), POSTGRES_PASSWORD, etc.
# → set DATABASE_URL=postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}

# 2. Start Postgres + the app
docker compose --profile postgres up -d --build

# 3. Apply migrations (one-time after first start; rerun after pulling new migrations)
docker compose --profile migrate run --rm migrate

# 4. Verify
curl http://localhost:3004/health
# → { "status": "ok", "db": "ok", ... }
```

### Quick start (with bundled MongoDB)

```bash
# 1. Configure
cp .env.example .env
# → edit JWT_SECRET (16+ chars)
# → set DATABASE_PROVIDER=mongodb
# → set DATABASE_URL=mongodb://mongo:27017/openauth?replicaSet=rs0&directConnection=true

# 2. Start MongoDB + the app
docker compose --profile mongo up -d --build

# 3. Create collections + sync indexes
pnpm db:mongo:init
# (Run again any time mongoose schemas change. Idempotent.)

# 4. Verify
curl http://localhost:3004/health
# → { "status": "ok", "db": "ok", ... }
```

> MongoDB is configured as a **single-node replica set** (`rs0`) so multi-document transactions work. The `refresh-token rotation` algorithm requires transactions for its reuse-detection guarantees. The compose healthcheck calls `rs.initiate()` idempotently on first start — no extra setup.

### Day-to-day

```bash
# Replace --profile postgres with --profile mongo if you chose MongoDB.
docker compose --profile postgres logs -f app    # tail logs
docker compose --profile postgres restart app    # restart app only
docker compose --profile postgres down           # stop everything (keeps volume)
docker compose --profile postgres down -v        # stop + WIPE the database
```

### Bring your own database

If you already run Postgres or MongoDB elsewhere, skip the corresponding profile and point `DATABASE_URL` at your own host:

```bash
# .env — Postgres example
DATABASE_PROVIDER=postgresql
DATABASE_URL=postgres://user:pass@your-db.example.com:5432/openauth

docker compose up -d --build app
docker compose --profile migrate run --rm migrate
```

```bash
# .env — MongoDB example (any replica set: Atlas, self-hosted RS, etc.)
DATABASE_PROVIDER=mongodb
DATABASE_URL=mongodb+srv://user:pass@cluster.example.mongodb.net/openauth

# NB: any special characters in <pass> (@, :, /, ?, #, %) must be URL-encoded
# (e.g. @ → %40). An unencoded @ in the password causes the URL parser to
# pick the wrong host, surfacing as "querySrv ENOTFOUND _mongodb._tcp.<garbage>".

docker compose up -d --build app
pnpm db:mongo:init                       # one-time: create collections + sync indexes
```

### Compose environment variables

In addition to the runtime variables documented in [Environment Variables](#environment-variables), the bundled DB images use:

| Variable             | Default     | Profile     | Purpose                                |
|----------------------|-------------|-------------|----------------------------------------|
| `POSTGRES_USER`      | `openauth`  | `postgres`  | Username for the bundled Postgres      |
| `POSTGRES_PASSWORD`  | `openauth`  | `postgres`  | Password for the bundled Postgres      |
| `POSTGRES_DB`        | `openauth`  | `postgres`  | Database name                          |

The bundled MongoDB has no auth enabled (intentional, for a one-command-up dev experience). For production-grade Mongo, use Atlas or run your own auth-enabled cluster and pass the connection string via `DATABASE_URL` — `bring your own database` above.

### What's inside

- **Multi-stage `Dockerfile`** with four targets — `deps`, `builder`, `migrate`, `runner`. The production `runner` image is non-root, ships only `dist/` + prod `node_modules`, and exposes a `HEALTHCHECK` that hits `/health`.
- **Base image:** `node:22-bookworm-slim` — small, but with full glibc so `bcrypt`'s prebuilt native binding loads cleanly.
- **`/health` endpoint** does a real DB ping (`SELECT 1` for Postgres, `admin.ping()` for Mongo) with a 2s timeout and returns `503` if unreachable. Used by Docker's health check.
- **`migrate` stage** is a separate slim image containing only `drizzle-kit` + the SQL migration files. The production image does NOT ship the schema source or `drizzle-kit`. (For Mongo, run `pnpm db:mongo:init` from any host that can reach `DATABASE_URL` — there is no separate compose service for it today.)

### Roadmap (future profiles)

MySQL would slot in as a third profile when the data layer gains a MySQL repository implementation. Service code and the `app` service block do not change — switch databases by changing `DATABASE_PROVIDER` and the active profile.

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

## Extending: Roles, OAuth, more DB providers

### Adding a new role
1. Add the role name to `AUTH_ALLOWED_ROLES` in `.env`.
2. Restart the server (config is validated at boot).
3. Assign the role to a user — write a small admin endpoint that calls `userRoleRepository.add(userId, 'moderator')`.

No migration required — roles are values, not schema.

### Switching database providers

Two are wired today: **Postgres** (raw SQL via `postgres-js`, schema declared with Drizzle) and **MongoDB** (mongoose, transactional rotate via `conn.startSession() + session.withTransaction()`).

#### How the wiring works

The whole switch lives in **one file**: `src/database/database.module.ts`. It is a `@Global()` `DynamicModule` whose `forRoot()` static method reads `process.env.DATABASE_PROVIDER` at module-build time and returns the matching set of providers:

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

| Token | Postgres binding | Mongo binding |
|-------|------------------|---------------|
| `USER_REPOSITORY`          | `PgUserRepository`         | `MongoUserRepository`         |
| `USER_ROLE_REPOSITORY`     | `PgUserRoleRepository`     | `MongoUserRoleRepository`     |
| `SESSION_REPOSITORY`       | `PgSessionRepository`      | `MongoSessionRepository`      |
| `REFRESH_TOKEN_REPOSITORY` | `PgRefreshTokenRepository` | `MongoRefreshTokenRepository` |
| `DATABASE_HEALTH`          | `PgDatabaseHealthCheck`    | `MongoDatabaseHealthCheck`    |

Services inject these tokens — never the concrete classes:

```ts
@Inject(USER_REPOSITORY) private readonly users: IUserRepository,
```

…so swapping providers is a Nest DI binding swap, not a refactor. `main.ts` loads `dotenv/config` before `AppModule` is constructed, so `process.env.DATABASE_PROVIDER` is populated by the time `forRoot()` runs.

Any value other than `postgresql` or `mongodb` causes the app to refuse to boot with a clear error — the "unhandled provider" case is handled by failing fast at startup, not by silent fallback.

#### To switch

1. Set `DATABASE_PROVIDER=postgresql` **or** `DATABASE_PROVIDER=mongodb` in `.env`.
2. Set `DATABASE_URL` to a connection string for that provider.
3. Run the matching init step:
   - Postgres → `pnpm db:migrate`
   - Mongo → `pnpm db:mongo:init`
4. `pnpm start:dev`.

Services, controllers, DTOs, tests, JWT payloads, and clients do not change.

#### Mongo gotchas

- The connection string must point at a **replica set** (`?replicaSet=...` for self-hosted, or any `mongodb+srv://` Atlas URL) — `session.withTransaction()` is required by `MongoRefreshTokenRepository.rotate()` and by `MongoUserRepository.createWithDefaultRole()`.
- The bundled docker-compose `mongo` service is preconfigured as a single-node replica set (`rs0`) and self-initiates on first start.
- Any special character (`@ : / ? # %`) inside the URL password must be URL-encoded.

### Adding another DB provider (e.g. MySQL)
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

## License

MIT.
