# Apollo

One place to run your AI workflow: your to-dos, your coding agents, and the notes they all share.

Apollo is a small web app you host on a computer that stays on, such as an old laptop. You open it from your desktop or phone. It's for one person, and it connects tools you already use instead of replacing them.

![The Today page: an agent's question waiting for an answer, a draft for another agent, today's to-dos, and a list of agents.](docs/today.png)

> **Early days.** Apollo is being built in stages, one branch at a time. The table below says what works today.

## What works

| Part | State |
|---|---|
| To-do list, live on every screen you have open | Works |
| Sign-in, with a list of devices you can sign out | Works |
| Wiki: short notes your agents read, with a health check | Works |
| A daily copy of your data, kept for 14 days | Works |
| T3 Code: see your agents, answer them, start new ones | Works, [not yet used with real answers or starts](docs/PLAN.md#where-things-stand) |
| Map: choose which agent gets which kind of work | Works |
| TV dashboard on a Roku | Built. On-device verification pending |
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

## Connect T3 Code

[T3 Code](https://t3.codes) runs your coding agents. A small program called the companion runs next to it, tells the hub what it sees, and carries out what you approve. It connects out to the hub, so that computer needs no open port.

1. In Apollo, open **System**, type a name for the computer and press **Add a computer**.
2. On that computer, download and build Apollo as above. You don't need `npm start` there.
3. Save the text Apollo shows you as `~/.apollo/companion.toml`, and change the projects to your own.
4. Run `npm run companion -- check`. It lists the agents it can see, without contacting the hub.
5. Run `npm run companion` and leave it running.

Then, in Apollo:

- **An agent has a question.** It shows under "Needs you", usually within 15 seconds. Type an answer there.
- **You want something done.** Type `ask Recipes: add a print button`. That makes a draft. Choose the kind of work and press **Start**.
- **That computer is asleep.** The job waits and runs once when it's back. You can cancel it until then.

Two limits come from T3 Code's own command. It doesn't pass on a question's exact wording or choices, so Apollo shows the agent's last message and a link. And agents run with whatever access T3 Code gives them, which Apollo can't narrow.

## Choose who does what

The Map page decides which agent gets which kind of work. It's the file `routes.toml` in your wiki, so your agents can read the same rules. Following it is ordinary code and costs no tokens.

The starter file has Claude Opus for building, Claude Haiku for small chores and Codex for second opinions. Change them on the page, or add your own in the file.

## Give your agents the wiki

The wiki is a folder of short Markdown pages, based on [Andrej Karpathy's LLM wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f). Agents read a small index, then only the pages they need, so a lookup stays cheap.

Apollo puts a starter wiki in `~/.apollo/wiki`. Replace the example pages with your own, then add one line to the instructions your agents already load, such as `~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`:

```text
Notes about my setup are in ~/.apollo/wiki. Read index.md there first, then only the pages you need.
```

`npm run wiki:check` finds broken links, long pages, old dates and keys. The Map page shows the same list.

## Show Apollo on a Roku

Use the Apollo-compatible build of [CleanYourRoku](https://github.com/npyrz/CleanYourRoku).
Its dashboard shows open to-dos for Today and counts of working and waiting agents.
The news cards return whenever the feed is unavailable.

On the computer that runs the hub, generate a dedicated TV key:

```sh
node -e "console.log('apollo_tv_' + require('node:crypto').randomBytes(32).toString('base64url'))"
```

Save these settings as `tv.toml` in your Apollo data folder. Replace both example
addresses with the real LAN addresses and paste the generated key.

```toml
host = "192.0.2.20"
roku = "192.0.2.30"
port = 8770
key = "REPLACE_WITH_GENERATED_KEY"
```

Allow inbound TCP on that port from the Roku's address in the host firewall.
Run `npm run tv` alongside the hub. In CleanYourRoku's local build settings, set
`APOLLO_TV_HOST`, `APOLLO_TV_PORT` and `APOLLO_TV_KEY` to match, then build and
install the zip. Keep the zip private because it contains the TV key.

## What stays private

This repo holds the app. Everything of yours is in `~/.apollo`, outside the repo:

| File | Holds |
|---|---|
| `config.toml` | Your settings |
| `apollo.db` | To-dos, devices, jobs, history, and a copy of your agents' status |
| `backups/` | Daily copies of `apollo.db` |
| `wiki/` | Your notes, and the Map |
| `companion.toml` | On a computer with agents: its key and projects |
| `companion-jobs/` | On a computer with agents: which jobs have run, so none runs twice |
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
