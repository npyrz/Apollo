# AGENTS.md

Instructions for coding agents working in this repo. People should start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

```bash
npm install           # Node 22.13 or newer
npm run check         # everything CI runs, in CI's order
npm run build         # the packages import each other's dist/, so build first
npm start             # the hub on localhost:7400. Set APOLLO_HOME to a scratch folder first
npm run dev           # the web app on localhost:5173, talking to that hub
npx vitest run packages/hub/src/server.test.ts
```

Run `npm run check` before you say a change is done. Set `APOLLO_HOME` whenever you run the hub, or you will write to the owner's real data.

## This repo is public

Never write a real machine name, address, home path, email, account, project name or key into a file, test, commit message or screenshot. Use `laptop.example.ts.net`, `sam@example.com` and `/home/you`. `npm run check:private` catches many of these, not all. Settings and personal data live in `~/.apollo`, outside the repo.

## Layout

| Package | Owns |
|---|---|
| `packages/shared` | Types and rules used by the hub and the web app. No Node imports, because it runs in a browser |
| `packages/hub` | The one process that holds the data: API, sign-in, database, live updates, backups, wiki. `server.ts` lists every route |
| `packages/web` | The web app. It has no powers of its own, only the hub's API |

`docs/PLAN.md` holds the stages and the rules that don't change. Read the rules before designing a feature.

## Rules that are easy to break

- Every route under `/api/` needs a sign-in unless it's in `OPEN` in `server.ts`. Keep that list to what a signed-out browser needs.
- Live updates say that something changed, never what. The client fetches the new state, so a screen that was offline can't miss anything.
- A database migration that has shipped is never edited. Add another.
- The wiki holds things that stay true for months. Anything that changes by the hour goes in the database.
- The wiki folder belongs to its owner. Code may read it, and change only what the owner just asked to change.

## Conventions

- Comments say why, not what.
- Test the parts that can hurt: sign-in, jobs that must run once, the approval step, anything that faces the internet.
- Tests use a temporary folder and port 0. They never touch the real `~/.apollo`.
- Wait on a condition, never a fixed delay.
- Parsers for another program's output are tested against real captured output, with personal details replaced.
- Windows is a first-class target. Never build a command line out of user text: pass it on stdin.
- Keep README's "What works" table true. Don't mark a stage done until its "Done when" has been seen to happen.
- Prefer a few lines of code over a dependency, and a dependency over a hundred lines.
