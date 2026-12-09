# Developing UserCue

You need [Bun](https://bun.com) and [PostgreSQL](https://www.postgresql.org) 17. The first boot creates the local `usercue` role and database if they are missing.

```sh
bun install
bun run dev
```

| Service | Address |
| --- | --- |
| App | [http://localhost:5173](http://localhost:5173) |
| API | [http://localhost:3000](http://localhost:3000) |

Prefer Docker? One command starts Postgres, the API, and Vite together with the source mounted, so edits reload.

```sh
bun run docker:dev
bun run docker:dev:down
```

> [!NOTE]
> Dev Postgres is published on port `5433` of this machine only, so it does not collide with a Postgres you already run on `5432`. `docker-compose.yml` is the production stack and `docker-compose.dev.yml` is the one above.

> [!WARNING]
> Never commit a real `.env`. Local development works without one.

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | App and API with reload |
| `bun run docker:dev` | The same stack in Docker |
| `bun run build` | Production web build |
| `bun run start` | App and API from one process. Run `bun run build` first, or every page fails to load |
| `bun test` | Run the test suite. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include integration tests |
| `bun audit` | Check the lockfile for known dependency advisories. CI checks high and critical advisories |
| `bun run typecheck` | TypeScript across the workspace |
| `bun run lint` | Biome |
| `bun run format` | Biome, with fixes applied |
| `bun run check` | Lint, typecheck, then the test suite |

Run `bun run check` before you open a pull request. Without `TEST_DATABASE_URL` the database tests are skipped, so point it at a disposable PostgreSQL database, as CI does:

```sh
TEST_DATABASE_URL=postgres://usercue:usercue@localhost:5432/usercue_test bun run check
```

## Project layout

| Path | Contents |
| --- | --- |
| `apps/web` | React 19 app with wouter, TanStack Query, and Tailwind 4 |
| `apps/server` | Hono API. The schema is applied from `src/db.ts` on startup |
| `packages/shared` | Types and limits shared by both |
| `docs` | The [API guide](api.md) and [release process](releases.md) |

Pages talk to the API through the typed client in `apps/web/src/lib/api.ts`. They never talk to Postgres directly.
