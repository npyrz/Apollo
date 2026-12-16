# AGENTS.md

Instructions for coding agents working in this repo. People should start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

```bash
npm install           # Node 22.13 or newer
npm run check         # everything CI runs, in CI's order
npm run build         # the packages import each other's dist/, so build first
npx vitest run packages/shared/src/private.test.ts
```

Run `npm run check` before you say a change is done.

## This repo is public

Never write a real machine name, address, home path, email, account, project name or key into a file, test, commit message or screenshot. Use `laptop.example.ts.net`, `sam@example.com` and `/home/you`. `npm run check:private` catches many of these, not all. Settings and personal data live in `~/.apollo`, outside the repo.

## Layout

| Package | Owns |
|---|---|
| `packages/shared` | Types and rules used by the hub and the web app. No Node imports, because it runs in a browser |

`docs/PLAN.md` holds the stages and the rules that don't change. Read the rules before designing a feature.

## Conventions

- Comments say why, not what.
- Test the parts that can hurt: sign-in, jobs that must run once, the approval step, anything that faces the internet.
- Tests use a temporary folder and port 0. They never touch the real `~/.apollo`.
- Wait on a condition, never a fixed delay.
- Parsers for another program's output are tested against real captured output, with personal details replaced.
- Windows is a first-class target. Never build a command line out of user text: pass it on stdin.
- Keep README's "What works" table true. Don't mark a stage done until its "Done when" has been seen to happen.
- Prefer a few lines of code over a dependency, and a dependency over a hundred lines.
