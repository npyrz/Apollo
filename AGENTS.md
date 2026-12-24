# AGENTS.md

Instructions for coding agents working in this repo. People should start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

```bash
npm install           # Node 22.13 or newer
npm run check         # everything CI runs, in CI's order
npm run build         # the packages import each other's dist/, so build first
npm start             # the hub on localhost:7400. Set APOLLO_HOME to a scratch folder first
npm run companion     # connects this computer's T3 Code to a hub. Add `-- check` to only look
npm run front-door    # answers Alexa, Duet and Dot. Needs the hub, and a key from `npm run door-key`
npm run autostart     # starts the hub, TV feed or companion with the computer. Changes the computer: see the rules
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
| `packages/hub` | The one process that holds the data: API, sign-in, database, live updates, backups, wiki, the Map and the job queue. `server.ts` lists every route. `autostart.ts` writes what `npm run autostart` sets up, and `run.ts` is what that runs |
| `packages/companion` | Runs next to T3 Code. `t3.ts` holds everything that knows about T3 Code, `journal.ts` makes each job run once |
| `packages/front-door` | The only part on the public internet. Answers Alexa, Claude Duet and Dot. For Alexa, `alexa.ts` holds what it says and `server.ts` who it answers. `mcp.ts` does both for the other two. `link/` is a small Go program that gives it an address, and `npm run check` doesn't cover it: run `go vet`, `go test` and `go build` there |
| `packages/web` | The web app. It has no powers of its own, only the hub's API |

`docs/PLAN.md` holds the stages and the rules that don't change. Read the rules before designing a feature. `docs/whole-setup.md` is the guide to running it on several devices. The pictures in `docs/images` are made with a scratch `APOLLO_HOME` and invented data, never a real hub.

## Rules that are easy to break

- Every route under `/api/` needs a sign-in unless it's in `OPEN` in `server.ts`. Keep that list to what a signed-out browser needs.
- Only a person pressing Start may start an agent. `Agents.startDraft` is the one place that does it.
- A job may never run twice. The hub hands it over until it hears a result, and the companion records it on disk before it begins. If it's unclear whether one ran, report that and let the person decide.
- `t3 thread send` answers a question if one is open, and otherwise gives the agent new work. Check first, as `t3.ts` does.
- A companion's key opens `/api/companion/` and nothing else.
- The front door's key opens `/api/door/` and nothing else. Anything added there can be reached from the internet. It may add a suggestion or a draft, never accept or start one. Keep anything said, anything an assistant sends, and Amazon user IDs out of its log.
- A public MCP path always asks for `mcp_key`. The listener on `tunnel_port` asks for none, so only OpenAI's tunnel may be pointed at it, never the link.
- The TV feed crosses the home network unencrypted. Send only what has a widget in the saved arrangement, and never a draft's words.
- The TV app draws the widgets, in [another repo](https://github.com/npyrz/CleanYourRoku). One it doesn't know makes it drop the whole arrangement, so ship a new widget there first and name the version in the README.
- A phrase in `alexa/en-US.json` needs an answer in `alexa.ts`. While it's asking about a draft, treat whatever comes back as the answer: Amazon may take "add a button" for a to-do. The model has to be pasted into Amazon's console by hand.
- `npm run autostart` changes the computer. To try it, set a scratch `APOLLO_HOME`, which gets names of its own, and run `off` afterwards. It refuses to replace or remove what it didn't make. Keep it that way.
- Never run `t3 thread start` or `t3 thread send` for real to test something. Use the stand-in in `t3.test.ts`.
- Live updates say that something changed, never what. The client fetches the new state, so a screen that was offline can't miss anything.
- A database migration that has shipped is never edited. Add another.
- The wiki holds things that stay true for months. Anything that changes by the hour goes in the database.
- The wiki folder belongs to its owner. Code may read it, and change only what the owner just asked to change.

## Conventions

- Commit each step as soon as it works and `npm run check` passes, one subject per commit. Never save a whole stage for one commit.
- Comments say why, not what.
- Test the parts that can hurt: sign-in, jobs that must run once, the approval step, anything that faces the internet.
- Tests use a temporary folder and port 0. They never touch the real `~/.apollo`.
- Wait on a condition, never a fixed delay.
- Parsers for another program's output are tested against real captured output, with personal details replaced.
- Windows is a first-class target. Never build a command line out of user text: pass it on stdin.
- Keep README's "What works" table true. Don't mark a stage done until its "Done when" has been seen to happen.
- Prefer a few lines of code over a dependency, and a dependency over a hundred lines.
