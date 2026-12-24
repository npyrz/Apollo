# The plan

Apollo is built in stages. Each stage gets its own branch, starting from the one before, and is useful by itself.

A stage is finished only when its "Done when" has been seen to happen on real devices. "Built" means the code and its tests are there, and something on the list hasn't been seen yet.

## Where things stand

| | Stage | Branch | State |
|---|---|---|---|
| 1 | Clean slate | `apollo/1-clean-slate` | Built. Checked on Windows and Linux |
| 2 | Hub, to-dos and wiki | `apollo/2-hub` | Built. Still to see: a real phone, over Tailscale |
| 3 | T3 Code | `apollo/3-t3-code` | Built. Reading and starting have run against the real T3 Code. A Windows PC and a Mac have been connected at once. Still to see: a real answer, and an agent started on the Mac |
| 4 | Dashboard and TV | `apollo/4-tv` | Built. Today and Agents have been seen on a Roku, which now runs the TV app with the new widgets. Still to see there: arranging them, the two for Claude Duet and Dot, and a to-do ticked on the phone |
| 5 | Cloud assistants: Dot and Duet | `apollo/5-cloud-assistants` | Built. On a real hub, Duet has read the list through the real link, and Dot through the tunnel. Each has suggested a to-do and drafted a prompt on a scratch hub. Still to see: those two on a real hub |
| 6 | Alexa | `apollo/6-alexa` | Built: today's list, adding to-dos, drafting prompts, and lights. A real Echo has read the list. Still to see there: adding a to-do, drafting a prompt, and changing a light by voice. Asking about agents isn't built |
| 7 | Extras | | Partly built: VMs, lights, and `npm run autostart`. On Linux, in WSL, the hub came back by itself after Linux restarted, before anyone signed in. On Windows the companion has been started, replaced and removed. Still to see: the hub and TV feed starting with Windows, the companion at a Windows sign-in, and anything on a Mac |

## What runs where

| Device | Job | Runs agents |
|---|---|---|
| A spare computer that stays on | The hub, the front door and the TV feed | No. It could, with T3 Code and a companion |
| Main computer, and a laptop you carry | T3 Code and a companion each | Yes |
| Phone, TV, Echo | Clients of the hub | No |

Apollo starts an agent on a computer that's on and has the project. [A whole setup](whole-setup.md) is the guide for people.

## Rules that don't change

1. **Every feature is an HTTP call to the hub.** The browser, phone, TV and voice are all clients of the same API.
2. **Assistants suggest, you approve.** Anything an outside assistant sends waits in "Needs you". It never becomes an agent prompt by itself. Your own voice counts as you, so a to-do you say goes straight on the list.
3. **Starting an agent takes one press.** Agents can change files, so nothing starts one without you.
4. **The hub listens only on its own machine.** You reach it through a private network such as Tailscale, and you always sign in.
5. **Each connection is optional.** With none turned on, Apollo is a to-do list and a wiki.
6. **If another tool already does it, link to it.** Agents, conversations and code stay in T3 Code.

## Stages

### 1. Clean slate

Cuesheet's code is gone and the name is Apollo. Checks run on Windows and Linux, including one that keeps personal details out of this repo.

**Done when:** a fresh copy installs and passes every check.

### 2. Hub, to-dos and wiki

One process with one database. Setup, sign-in, live updates, a daily copy of your data, and a starter wiki.

**Done when:** a to-do added on a phone shows in an open browser within 2 seconds and survives a restart. A newcomer gets from download to a first to-do using only the README.

### 3. T3 Code

A companion on your desktop, the Agents page, "Needs you", and the Map.

**Done when:**

- A waiting agent shows up within 30 seconds, and your answer reaches it.
- A job sent while the desktop sleeps runs exactly once when it wakes.
- Changing a route changes the model the next thread uses.

**Later, if it's worth it:** T3 Code also has an MCP server, which knows a question's exact wording and choices. Using it would let you answer with a button. It needs its own sign-in, so it waits until typed replies prove too clumsy.

### 4. Dashboard and TV

Apollo recreates the CleanYourRoku dashboard in a signed-in browser view. Its
optional relay connection supplies existing feeds, alongside live to-dos and
agent status from Apollo. The Roku keeps its native dashboard as the default.
A separate read-only listener can supply Apollo's own cards over HTTP. If that
connection goes away, the Roku displays its original cards.

The System page arranges the TV: seven boxes, and eleven widgets to choose from.
There's no switch for Apollo's own. Taking a widget off does the same, and what
it shows is then no longer sent. Claude Duet and Dot have one each, for what
waits for you from that assistant and its to-dos on today's list.

**Done when:** ticking a to-do on your phone updates the TV within a minute. Stopping the hub leaves the rest of the dashboard working.

### 5. Cloud assistants

For assistants that live in someone else's cloud: Anthropic's Claude Duet and OpenAI's Dot. Neither has a way to be sent a message, so they come and fetch. The front door gives them an MCP server, which is how both use outside tools.

They can read today's list, suggest a to-do, list your projects and draft a prompt. By rules 2 and 3, a suggestion waits for you to accept it, and a draft waits for **Start**.

| | Duet | Dot |
|---|---|---|
| How it gets in | The public address, at `/mcp` | [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), which calls out from your computer. Nothing is public |
| How it's let in | A key in the `Authorization` header | Your OpenAI account holds the tunnel |

Dot can't use the public address. ChatGPT offers OAuth or no sign-in for a server like this, with no way to send a key, and Apollo won't have a public address without a sign-in.

**Tried first with a throwaway server, on 17 December 2026.** It held made-up text and two tools, one that reads and one that writes. The plan asked for only the first. The second was added to see whether either assistant stops to ask before it writes. Neither did, so Apollo's own buttons are what stands between a suggestion and your list.

| Check | Result |
|---|---|
| Claude accepts a server that keeps no session and answers in plain JSON | Pass |
| Claude sends the key as `Authorization: Bearer` | Pass. It finds out by itself that a key is needed |
| Duet, in its own app, calls both tools | Pass, on Claude Pro |
| A request with no key or a wrong one is refused | Pass |
| Dot calls both tools at a public address with no sign-in | Pass, on ChatGPT Plus. Only to learn how it behaves, and taken down straight after |
| Dot calls both tools through a tunnel | Pass, on ChatGPT Plus, with `tunnel-client` 0.0.23 |

**Then with the real thing, the same day.** A scratch hub and the real front door, again with made-up data. A stand-in took the link's place at the public address.

| Check | Result |
|---|---|
| Duet and Dot each read today's list and list the projects | Pass |
| A suggestion from each lands in "Needs you", with its name on it. **Add to today** put Dot's on the list, marked as from Dot. **Dismiss** removed Duet's | Pass |
| A prompt drafted by each waits for **Start**, and no job begins | Pass |
| From outside, `/mcp` refuses a missing key, a wrong one and the front door's own. Every other path gets a 404 | Pass |
| Claude's key opens nothing on the hub. The front door's key opens only `/api/door/` | Pass |

**Then on a real hub, the same day.** The real link served both paths under its old address. From outside, `/mcp` refused a missing key and a wrong one, and every path but the two gave a 404. Duet and Dot each read the real list.

Four things this taught:

- Both first ask for a newer version of MCP, then settle for `2025-11-25`. Duet can also call a tool without introducing itself again, so the server can't count on remembering anyone.
- Strangers' scanners found the public address within minutes. They asked for things like `/.env`, and got a 404.
- A tunnel that starts before the front door gives up for good, but keeps running, so nothing restarts it. Turning off its OAuth discovery fixes that.
- Windows refused to set up a task for another account without its password, even for an administrator. The tunnel runs as LOCAL SERVICE, which has none.

OpenAI's help pages list these servers for its business plans only, so Dot may stop working on a personal plan.

**Done when:**

- A suggestion from Duet and one from Dot land in "Needs you". Accepting one adds the to-do, marked with who suggested it.
- Both can read today's list, and a prompt either of them drafts waits for **Start**.
- A scan from outside finds only the paths it's meant to have.

### 6. Alexa

The front door: a separate process with its own limited key, and the only part on the public internet. It came before stage 5 because Alexa was ready first. Fixed phrases such as "add milk to my list" and "what's on my list", and "draft a prompt for Recipes", then "what are my agents doing".

**Done when:** every reply arrives within Alexa's 8-second limit. An unsigned request is refused.

### 7. Extras

- A weekly draft that asks an agent to suggest wiki updates from finished threads. You accept or refuse each change.
- `npm run autostart`, one command that starts the hub, the TV feed or the companion with the computer. Built. It makes a task on Windows, a systemd user service on Linux and a launch agent on a Mac, and never replaces one it didn't make. [The guide](whole-setup.md#start-things-by-themselves) says what it sets up.
- [vm-it](https://github.com/npyrz/vm-it) machines, listed as VMs with whether they're up and a button to open them. Built. vm-it already does files, a shell, vitals and restarts, so by rule 6 Apollo links to it and doesn't copy it. Showing vitals in Apollo would need a vm-it key that can only read, so it waits until someone wants it.
- A choice of computer next to **Start**. Today Apollo picks the first one by name that's on and has the project.
- Lights. Built: a Tuya strip (the default provider, ported from [discord-lights](https://github.com/npyrz/discord-lights)) controlled from the System page and by voice, with a lock shared with the Discord bot through its state file. Any other strip or program plugs in through a `command` provider that speaks JSON — see [the lights guide](lights.md). Status and colour/brightness changes verified against a real strip through Apollo (Tuya's reporting lags a few seconds behind a change); saying so to a real Echo still needs seeing. Calendar is still to do.

## Not planned

Installers, an updater, a plug-in store, accounts for several people, or running agents itself. Cuesheet built most of those before anyone was using it.
