# Apollo

One place to run your AI workflow: your to-dos, your coding agents, and the notes they all share.

Apollo is a small web app you host on a computer that stays on, such as an old laptop. You open it from your desktop or phone. It's for one person, and it connects tools you already use instead of replacing them.

> **Early days.** Apollo is being built in stages, one branch at a time. The table below says what works today.

## What works

| Part | State |
|---|---|
| To-do list, live on every screen you have open | Works |
| Sign-in, with a list of devices you can sign out | Works |
| Wiki: short notes your agents read, with a health check | Works |
| A daily copy of your data, kept for 14 days | Works |
| T3 Code: see your agents, answer them, start new ones | Next |
| TV dashboard on a Roku | Planned |
| Cloud assistants, through one small public door | Planned |
| Alexa | Planned |

The full order, and what counts as done for each stage, is in [docs/PLAN.md](docs/PLAN.md).

## Start it

You need [Node](https://nodejs.org) 22.13 or newer, and Git.

```bash
git clone https://github.com/npyrz/Apollo.git
cd Apollo
npm install
npm run build
npm start
```

1. The window shows an address and a setup code. Open the address, `http://localhost:7400`.
2. Enter the code and choose a password.
3. Type something into "Tell Apollo…" and press Enter. That's your first to-do.

Press Ctrl+C in the window to stop it. Starting it automatically after a restart isn't covered yet.

## Use it from your phone

The hub only listens on its own computer, so nothing else can reach it until you put a private network in front. With [Tailscale](https://tailscale.com) on both devices:

1. On the hub's computer, run `tailscale serve --bg 7400`. It prints an address such as `https://laptop.example.ts.net`.
2. Add that name to `~/.apollo/config.toml`, then restart the hub:

   ```toml
   [hub]
   addresses = ["laptop.example.ts.net"]
   ```
3. Open the address on your phone. Use "Add to Home Screen" to keep it like an app.

Don't use `tailscale funnel`. That puts it on the public internet.

## Give your agents the wiki

The wiki is a folder of short Markdown pages, based on [Andrej Karpathy's LLM wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f). Agents read a small index, then only the pages they need, so a lookup stays cheap.

Apollo puts a starter wiki in `~/.apollo/wiki`. Replace the example pages with your own, then add one line to the instructions your agents already load, such as `~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`:

```text
Notes about my setup are in ~/.apollo/wiki. Read index.md there first, then only the pages you need.
```

`npm run wiki:check` finds broken links, long pages, old dates and keys. The Wiki page shows the same list.

## What stays private

This repo holds the app. Everything of yours is in `~/.apollo`, outside the repo:

| File | Holds |
|---|---|
| `config.toml` | Your settings |
| `apollo.db` | To-dos, devices and history |
| `backups/` | Daily copies of `apollo.db` |
| `wiki/` | Your notes |
| `header.jpg` | Optional. A picture for the top of the Today page |

To restore a copy, stop the hub and put one of the backups in place of `apollo.db`. Delete `apollo.db-wal` and `apollo.db-shm` too, if they're there.

Forgot your password? Stop the hub, run `npm run reset-password`, and start it again for a new setup code. Your to-dos stay.

## How it fits together

```text
   Browser        Phone                        Cloud assistants    Alexa
      \             /                                 \             /
       \  your private network                         \  public   /
        \         /                                     \         /
  +------v-------v-----------------------------+    +----v-------v----+
  |  Hub (the computer that's always on)       |<---|  Front door     |
  |  to-dos, needs-you queue, jobs, history    |    |  2 paths only   |
  +------+----------------------+--------------+    +-----------------+
         |                      ^
         v                      |  your desktop connects out to the hub
     TV dashboard        +------+-------------------+
                         |  Companion (desktop)     |
                         |  talks to T3 Code        |
                         +--------------------------+
```

## Work on it

`npm run check` runs everything CI runs. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest, and [SECURITY.md](SECURITY.md) explains the limits it's built around.

## It used to be Cuesheet

This repo held Cuesheet, a desktop app for managing coding agents. Apollo replaces it. The last Cuesheet version is the tag `cuesheet-final`.

## Licence

[Apache 2.0](LICENSE)
