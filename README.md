# Apollo

One place to run your AI workflow: your to-dos, your coding agents, and the notes they all share.

Apollo is a small web app you host on a computer that stays on, such as an old laptop. You open it from your desktop or phone. It's for one person, and it connects tools you already use instead of replacing them.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/today.png">
  <img src="docs/images/demo.webp" alt="A demo. A to-do suggested by Claude Duet waits on the Today page, and shows on the TV. Then a prompt drafted through Alexa waits too. Pressing Start begins an agent, which asks a question, gets a typed answer and finishes.">
</picture>

<sub>Made with sample data. What you'd say to Claude Duet and Alexa is in the captions, and the TV is a Roku simulator. Skyline: [the Dronalist](https://commons.wikimedia.org/wiki/File:Aerial_views_at_sunrise_of_Chicago,_Illinois,_USA.webm), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), darkened.</sub>

> **Early days.** Apollo is being built in stages. The table below says what works today.

## What works

| Part | State |
|---|---|
| To-do list, live on every screen you have open | Works |
| Sign-in, with a list of devices you can sign out | Works |
| Wiki: short notes your agents read, with a health check | Works |
| A daily copy of your data, kept for 14 days | Works |
| T3 Code: see your agents, answer them, start new ones | Works, [answering not yet tried on a real question](docs/PLAN.md#where-things-stand) |
| Dashboard: to-dos, agents, weather and news on one page | Works. The news needs a [CleanYourRoku](https://github.com/npyrz/CleanYourRoku) relay |
| VMs: see whether your [vm-it](https://github.com/npyrz/vm-it) machines are up, and open them | Works |
| Map: choose which agent gets which kind of work | Works |
| TV dashboard on a Roku | Today and Agents verified on a Roku. Arranging the widgets, and the two for Claude Duet and Dot, are built and [tried only in a Roku simulator so far](docs/PLAN.md#where-things-stand) |
| Alexa: hear today's list, add to-dos, draft prompts for agents | Works, [not all of it tried on a real Echo](docs/PLAN.md#where-things-stand) |
| Lights: a Tuya strip from the System page and by voice | Works against a real strip: status, colour and brightness changed through Apollo and read back. [Setup is docs/lights.md](docs/lights.md) |
| Claude Duet and OpenAI's Dot: read today's list, suggest to-dos, draft prompts for agents | Works, [suggesting and drafting tried only on made-up data](docs/PLAN.md#where-things-stand) |
| One command to start the hub, TV feed or companion with the computer | Works on Linux, tried in WSL, and for the companion on Windows. [Not yet seen](docs/PLAN.md#where-things-stand): Windows starting up, a Windows sign-in, and a Mac |

The full order, and what counts as done for each stage, is in [docs/PLAN.md](docs/PLAN.md).

![The Dashboard page: weather, today's to-dos, agent counts, markets, AI usage, scores and news.](docs/images/dashboard.png)

<p>
<img src="docs/images/phone-today.png" alt="The Today page on a phone, with a prompt from Dot and a suggestion from Claude Duet waiting" width="260">
<img src="docs/images/phone-agents.png" alt="The Agents page on a phone" width="260">
</p>

## Spread it over your devices

One computer is enough. This is the setup it's designed around:

| Device | Its job |
|---|---|
| A spare laptop that stays on | Runs the hub. [vm-it](https://github.com/npyrz/vm-it) is a handy way to look after it from elsewhere |
| Your main computer | Runs your agents in T3 Code |
| A laptop you carry | Runs agents too. A new one starts on whichever computer is on and has the project |
| Phone | See what needs you, answer, press Start |
| Roku TV | Shows today's to-dos, your agents, and what Claude Duet and Dot sent you |
| Echo | Adds to-dos and drafts prompts by voice |

[A whole setup](docs/whole-setup.md) explains how the parts fit, what keeps working when one is off, and how to start them with the computer.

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

Press Ctrl+C in the window to stop it. To keep it running and start it with the computer, stop it and run `npm run autostart -- hub`. [Start things by themselves](docs/whole-setup.md#start-things-by-themselves) says what that sets up on each system.

## Use it from your phone

The hub only listens on its own computer, so nothing else can reach it until you put a private network in front. With [Tailscale](https://tailscale.com) on both devices:

1. On the hub's computer, run `tailscale serve --bg 7400`. It prints an address such as `https://laptop.example.ts.net`.
2. Add that name to `~/.apollo/config.toml`, then restart the hub:

   ```toml
   [hub]
   addresses = ["laptop.example.ts.net"]
   ```
3. Open the address on your phone. Use "Add to Home Screen" to keep it like an app.

Don't use `tailscale funnel` for the hub. That puts it on the public internet. Only the [front door](#connect-alexa) belongs there.

## Connect T3 Code

[T3 Code](https://t3.codes) runs your coding agents. A small program called the companion runs next to it, tells the hub what it sees, and carries out what you approve. It connects out to the hub, so that computer needs no open port.

1. In Apollo, open **System**, type a name for the computer and press **Add a computer**.
2. On that computer, download and build Apollo as above. You don't need `npm start` there.
3. Save the text Apollo shows you as `~/.apollo/companion.toml`, and change the projects to your own.
4. Run `npm run companion -- check`. It lists the agents it can see, without contacting the hub.
5. Run `npm run companion` and leave it running. Or stop it and run `npm run autostart -- companion`, which [starts it whenever you sign in](docs/whole-setup.md#start-things-by-themselves).

Do the same on every computer where you run agents. Each gets its own name and key.

Then, in Apollo:

- **An agent has a question.** It shows under "Needs you", usually within 15 seconds. Type an answer there.
- **You want something done.** Type `ask Recipes: add a print button`. That makes a draft. Choose the kind of work and press **Start**.
- **That computer is asleep.** The job waits and runs once when it's back. You can cancel it until then.

Two limits come from T3 Code's own command. It doesn't pass on a question's exact wording or choices, so Apollo shows the agent's last message and a link. And agents run with whatever access T3 Code gives them, which Apollo can't narrow.

## Open your VMs

[vm-it](https://github.com/npyrz/vm-it) turns a spare laptop or PC into a box you use from anywhere, with files, a shell and restarts in your browser. If you use it, Apollo can list those machines:

1. In Apollo, open **System**. Under **VMs**, type a name and the address vm-it opens at, such as `old-laptop`.
2. The **Agents** page now shows whether it's running, with a button that opens it.

![The Agents page: threads on the left, and on the right the connected computers and two VMs, each with an Open button.](docs/images/agents.png)

The button opens vm-it in a new tab, where you sign in to vm-it itself. Apollo keeps no vm-it password or key. The hub has to be able to reach the address, so use Tailscale on both. With vm-it's home-network mode Apollo can open the machine, but can't check it.

## Connect Alexa

This is optional, and free. It uses an Alexa skill of your own that only your Amazon account can use.

- "Alexa, ask Apollo Desk to add call the dentist."
- "Alexa, ask Apollo Desk what's on my list."
- "Alexa, ask Apollo Desk to draft a prompt for Recipes." It asks what the prompt should say.
- "Alexa, ask Apollo Desk to have an agent fix the menu."
- "Alexa, ask Apollo Desk to turn the lights on" (with [lights connected](#connect-lights)).
- "Alexa, open Apollo Desk", then keep talking.

A prompt waits under "Needs you", where you can fix anything Alexa misheard. Nothing runs until you press **Start**.

Alexa lives in Amazon's cloud, so something has to be reachable from the internet. That's the front door, a separate program. For Alexa it answers only Amazon's signed requests from your account. Its key for the hub can read and add to-dos, list your projects, save a suggestion or a draft, and change the lights. The hub itself stays private.

1. On the hub's computer, run `npm run door-key`. It makes `~/.apollo/front-door.toml`.
2. In the [Alexa developer console](https://developer.amazon.com/alexa/console/ask), create a skill: custom model, your own hosting. Use the same Amazon account as your Echo. Under **JSON Editor**, paste [`en-US.json`](packages/front-door/alexa/en-US.json), then build it. Drafts need [T3 Code connected](#connect-t3-code) first. If Alexa mishears a project's name, add it to the `PROJECT` slot type.
3. Copy the skill ID from the **Endpoint** page into `front-door.toml`, and run `npm run front-door`.
4. Give the front door a public address. Amazon only accepts port 443. The [link](packages/front-door/link/main.go) makes one with Tailscale Funnel and needs [Go](https://go.dev) to build. Turn on HTTPS certificates and Funnel for your Tailscale network first. Its first run writes a Tailscale sign-in address to `funnel.log`. It quits if it isn't connected in 90 seconds, so run it again after signing in:

   ```bash
   cd packages/front-door/link
   go build -o link .        # link.exe on Windows
   ./link -dir ~/apollo-link
   ```

5. Put that address, ending in `/alexa`, on the **Endpoint** page. For the certificate, choose the one from a trusted certificate authority.
6. Turn on testing for **Development**, and say "Alexa, open Apollo Desk". It's refused, and the front door's window shows a 64-character code. Put that in `account` and restart the front door.

**Run both under an account that can't open your files.** Give that account its own folder holding Node, `packages/front-door/dist/front-door.mjs`, the link and `front-door.toml`. It needs nothing else from this repo:

```bash
node front-door.mjs front-door.toml front-door.log
```

To shut the door at once, run `npm run door-key -- off`. If you turn the skill off and on in the Alexa app, Amazon gives you a new ID, so repeat step 6.

## Connect lights

Apollo can switch a light strip on and off, change its colour and dim it, from **System → Lights** and by voice through Apollo Desk. The default way to talk to a strip is Tuya (Smart Life), using the settings [discord-lights](https://github.com/npyrz/discord-lights) already uses — if you run that bot, Apollo can read its `.env` directly:

```toml
[lights]
env_file = "/home/you/discord-lights/.env"
```

Add that to `~/.apollo/config.toml` and restart the hub. A strip that isn't Tuya, or code of your own, plugs in the same way: the [lights guide](docs/lights.md) covers the default setup, a program of your own as a provider, and writing a provider in Apollo itself. The lock on the Lights panel stops Alexa and a Discord bot sharing the same state file; you signed in are never locked out. Questions are in the [FAQ](docs/FAQ.md#lights).

## Connect Claude Duet and Dot

This is optional. Claude Duet and OpenAI's Dot are assistants that run in someone else's cloud. Through the same front door, they can read today's to-dos, suggest new ones, list your projects and draft prompts for your agents.

Nothing they send takes effect by itself. A suggestion waits under "Needs you" until you press **Add to today**, and a draft until you press **Start**. Read a draft first. These assistants also read things like web pages, and words in those can change what they write.

A to-do you accept says who suggested it. If you have a Roku, [each can have a widget on the TV](#show-apollo-on-a-roku) with what it sent you.

Both work with the plans they were tried on, Claude Pro and ChatGPT Plus. OpenAI's help pages list this for its business plans only, so Dot may stop working on a personal plan.

You need a `front-door.toml`. If you don't have one, run `npm run door-key` on the hub's computer. If you don't use Alexa, delete its `[alexa]` section.

### Claude Duet

Duet comes in at a public address, and has to send a key.

1. Run `npm run door-key -- mcp-key`. It puts a key in `front-door.toml`, as `mcp_key`. If you keep that file somewhere else, add its path to the end.
2. Build and run the link, as in step 4 of [Connect Alexa](#connect-alexa). Build it again if yours is older, because it used to know only `/alexa`. If your link's device isn't called `apollo-link`, start it with `-hostname` and that name. Otherwise its address changes, and Alexa can't find it.
3. Put the link's name in `front-door.toml`, such as `mcp_host = "apollo-link.example.ts.net"`. Then restart the front door.
4. On Claude's [Connectors page](https://claude.ai/customize/connectors/yours), press **Add**, then **Add custom connector**. Enter that name as `https://apollo-link.example.ts.net/mcp`. Claude sees that it needs a key and asks for one. Paste `mcp_key`, and call the connector Apollo.
5. Ask Duet "What's on my Apollo list today?"

To shut out only Duet, run `npm run door-key -- mcp-key-off` and restart the front door.

### Dot

ChatGPT has no way to send a key, so Dot doesn't get a public address. OpenAI's [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) calls out from your computer instead.

1. In `front-door.toml`, take the `#` off `tunnel_port = 7412`, or add that line above `[alexa]`. Restart the front door.
2. On the [OpenAI Platform](https://platform.openai.com/settings/organization/tunnels), under **Settings** and **Tunnels**, create a tunnel and connect it to your ChatGPT workspace.
3. Under **API keys**, make a **Restricted** key. Give it **Read** and **Use** for **Tunnels**, and nothing else. Save it in a file called `openai.key`.
4. Download [`tunnel-client` 0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23), and run it next to that file with your tunnel's ID:

   ```bash
   tunnel-client run --control-plane.tunnel-id tunnel_REPLACE --control-plane.api-key file:openai.key --mcp.server-url http://127.0.0.1:7412/mcp --mcp.oauth-discovery disabled --health.listen-addr 127.0.0.1:0
   ```

   Keep `--mcp.oauth-discovery disabled`. Without it, a tunnel that starts before the front door never connects.
5. In ChatGPT, open **Plugins**, press **Add**, then **Add custom MCP server**. Call it Apollo, choose **Tunnel** and your tunnel, and **No authentication**. That's safe here, because the tunnel can only be used from your own OpenAI account. Press **Create as a plugin**, then **Connect**.
6. Ask Dot "What's on my Apollo list today?"

Run the tunnel under an account that can't open your files, like the front door. [A whole setup](docs/whole-setup.md#the-tunnel-for-dot-on-windows) shows how to start it with the computer.

`npm run door-key -- off` shuts out Duet, Dot and Alexa at once.

## Choose who does what

![The Map page: three kinds of work, each with the agent that gets it, above the wiki.](docs/images/map.png)

The Map page decides which agent gets which kind of work. It's the file `routes.toml` in your wiki, so your agents can read the same rules. Following it is ordinary code and costs no tokens.

The starter file has Claude Opus for building, Claude Haiku for small chores and Codex for second opinions. Change them on the page, or add your own in the file.

## Give your agents the wiki

The wiki is a folder of short Markdown pages, based on [Andrej Karpathy's LLM wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f). Agents read a small index, then only the pages they need, so a lookup stays cheap.

Apollo puts a starter wiki in `~/.apollo/wiki`. Replace the example pages with your own, then add one line to the instructions your agents already load, such as `~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`:

```text
Notes about my setup are in ~/.apollo/wiki. Read index.md there first, then only the pages you need.
```

`npm run wiki:check` finds broken links, long pages, old dates and keys. The Map page shows the same list.

## Connect the dashboard

Open **Dashboard** in Apollo for today's to-dos and agent status. To add the
same feeds used on your TV, connect your [CleanYourRoku relay](https://github.com/npyrz/CleanYourRoku/blob/main/docs/live-panel.md)
in Apollo's private `config.toml`. Weather has its own optional settings.

```toml
[dashboard.relay]
origin = "http://127.0.0.1:8769"
key = "REPLACE_WITH_LIVE_PANEL_TOKEN"

[dashboard.location]
city = "Example City"
latitude = 40.0
longitude = -100.0
unit = "F"
```

Use the relay's existing `LIVE_PANEL_TOKEN` as `key` and restart Apollo after
editing the file. The signed-in dashboard shows feeds and images through Apollo
while the key stays on the hub computer. Use the relay's loopback address when
both run on the same computer so the updated relay keeps scores and other
on-demand feeds active while Apollo's Dashboard is open. Apollo's task and agent
cards work with either optional section omitted. Weather is fetched from Open-Meteo and
temperatures are rounded for display. [Open-Meteo data license](https://open-meteo.com/en/license)

The weather icons are from CleanYourRoku. [CleanYourRoku license](packages/web/public/dashboard/LICENSE.txt) · [Artwork credits](https://github.com/npyrz/CleanYourRoku/blob/main/CREDITS.md)

### Show Apollo on a Roku

![The TV dashboard: weather, AI usage, today's to-dos, a card each for Claude Duet and Dot, stocks and agents, over a skyline](docs/images/tv.jpg)

<sub>Sample data, in a Roku simulator. Skyline: [the Dronalist](https://commons.wikimedia.org/wiki/File:Aerial_views_at_sunrise_of_Chicago,_Illinois,_USA.webm), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), darkened.</sub>

Use the Apollo-compatible build of [CleanYourRoku](https://github.com/npyrz/CleanYourRoku).
Its dashboard shows open to-dos for Today, counts of working and waiting agents,
and what Claude Duet and Dot sent you. News takes the place of the to-dos and
agents whenever the feed is unavailable.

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
Run `npm run tv` alongside the hub, or `npm run autostart -- tv` to
[start it with the computer](docs/whole-setup.md#start-things-by-themselves). In CleanYourRoku's private `.env`, set
`DASHBOARD_FEED_URL` to the full feed address
(`http://<hub-lan-address>:8770/dashboard`) and `DASHBOARD_FEED_KEY` to the TV key
without the word Bearer. Build and install the zip following the
[CleanYourRoku dashboard feed guide](https://github.com/npyrz/CleanYourRoku/blob/main/docs/dashboard-feed.md).
Keep the zip private because it contains the TV key.

In Apollo, open **System** and press **Arrange**. It shows the TV in small. Drag
the widgets around, or tap one and then tap where it goes, take some off, add
others, and press **Save**. The dashboard on the TV changes within half a minute.

- **Claude Duet** and **Dot** show what each one sent you: first what waits for
  you, then its to-dos on today's list. A drafted prompt shows only its project.
- **To keep your to-dos off the TV**, take the widgets that show them off. Apollo
  then stops sending them to the TV.

This needs CleanYourRoku 1.1.23 or newer on the TV, and 1.1.24 for Claude Duet and
Dot. A version that doesn't know a widget shows its usual arrangement.

![The Arrange popup: the TV's seven boxes with a widget in each, and the ones left out below](docs/images/tv-arrange.png)

The seven boxes themselves can't move, because their frosted glass is part of the
Roku's background video. An empty box stays a blank pane of glass.

## What stays private

This repo holds the app. Everything of yours is in `~/.apollo`, outside the repo:

| File | Holds |
|---|---|
| `config.toml` | Your settings |
| `apollo.db` | To-dos, devices, jobs, history, and a copy of your agents' status |
| `backups/` | Daily copies of `apollo.db` |
| `wiki/` | Your notes, and the Map |
| `tv.toml` | If you use a Roku: the TV's key, and the two addresses |
| `front-door.toml` | If you use Alexa, Duet or Dot: the front door's key, Claude's key, your skill's ID and your account's code |
| `companion.toml` | On a computer with agents: its key and projects |
| `companion-jobs/` | On a computer with agents: which jobs have run, so none runs twice |
| `hub.log`, `tv.log`, `companion.log` | What a part printed while it ran by itself. The hub's shows its setup code, which works until you choose a password |
| `header.jpg` | Optional. A picture for the top of the Today page |

To restore a copy, stop the hub and put one of the backups in place of `apollo.db`. Delete `apollo.db-wal` and `apollo.db-shm` too, if they're there.

Forgot your password? Stop the hub, run `npm run reset-password`, and start it again for a new setup code. Your to-dos stay.

## How it fits together

```text
   Browser        Phone                           Claude Duet    Alexa    Dot
      \             /                                 \           /       |
       \  your private network                         \ public  /   OpenAI's
        \         /                                     \       /     tunnel
  +------v-------v-----------------------------+    +----v-----v----------v---+
  |  Hub (the computer that's always on)       |<---|  Front door             |
  |  to-dos, needs-you queue, jobs, history    |    |  2 public paths only    |
  +------+----------------------+--------------+    +-------------------------+
         |                      ^
         v                      |  your computers connect out to the hub
     TV dashboard        +------+-------------------+
                         |  Companion, on each      |
                         |  computer with agents.   |
                         |  Talks to T3 Code        |
                         +--------------------------+
```

## Work on it

`npm run check` runs everything CI runs. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest, and [SECURITY.md](SECURITY.md) explains the limits it's built around.

## It used to be Cuesheet

This repo held Cuesheet, a desktop app for managing coding agents. Apollo replaces it. The last Cuesheet version is the tag `cuesheet-final`.

## Licence

[Apache 2.0](LICENSE)
