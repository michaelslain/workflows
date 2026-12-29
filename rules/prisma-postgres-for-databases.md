---
paths:
  - "**/prisma/**"
  - "**/*.prisma"
  - "**/*.sql"
  - "**/.env.example"
  - "**/package.json"
---

# Prisma Postgres For Databases

_Any project that needs a database uses Prisma as the ORM and Postgres as the engine: not sqlite, not raw SQL, not another ORM_

- `prisma/schema.prisma` with `provider = "postgresql"` and `url = env("DATABASE_URL")`.
- Real migrations: `prisma migrate dev` in development, `prisma migrate deploy` in CI and production; never `db push` on a live database.
- One shared client cached on `globalThis` in dev, in `lib/prisma.ts`.
- `.env.example` carries the shape of `DATABASE_URL`; `.env` is gitignored.
- **No sqlite "just to get started":** its missing types and locking get baked into the schema. Local Postgres is Docker, `brew services start postgresql@16` or a hosted free tier.

**Exceptions:** a portable file format (an editor's save file, a shipped offline cache), and a working project already on something else: raise it, let the user decide.

Examples and history: `~/.claude/rule-notes/prisma-postgres-for-databases.md`
