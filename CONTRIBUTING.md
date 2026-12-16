# Contributing to Apollo

Thanks for taking a look. Apollo is early, so small pull requests are easiest to accept. For anything bigger, open an issue first.

## Set up

You need Node 22.13 or newer, and Git.

```bash
npm install
npm run check
```

`npm run check` runs the build, type check, lint, format check, tests and the private-details check. CI runs the same steps on Windows and Linux.

Commit in small steps that each pass the check. They are easier to review, and to undo.

## Keep personal details out

This repo is public. Don't commit keys, machine names, private addresses, or screenshots of your own data.

`npm run check:private` looks for the common ones. To add names only you would recognise, list them one per line in `~/.apollo/private-words.txt`. That file never leaves your machine.

## What fits

- Fixes, and anything in the next stage of [the plan](docs/PLAN.md).
- A connection to a tool you use yourself. Connections are optional, so nobody else has to turn yours on.

The plan also lists what Apollo won't do.

Report security problems privately, as [SECURITY.md](SECURITY.md) explains. The [code of conduct](CODE_OF_CONDUCT.md) applies everywhere in the project.
