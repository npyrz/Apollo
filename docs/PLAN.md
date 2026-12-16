# The plan

Apollo is built in stages. Each stage gets its own branch, works by itself, and is finished only when its "Done when" line has been seen to happen.

## Rules that don't change

1. **Every feature is an HTTP call to the hub.** The browser, phone, TV and voice are all clients of the same API.
2. **Assistants suggest, you approve.** Anything an outside assistant sends waits in "Needs you". It never becomes an agent prompt by itself.
3. **Starting an agent takes one press.** Agents can change files, so nothing starts one without you.
4. **The hub listens only on its own machine.** You reach it through a private network such as Tailscale, and you always sign in.
5. **Each connection is optional.** With none turned on, Apollo is a to-do list and a wiki.
6. **If another tool already does it, link to it.** Agents, conversations and code stay in T3 Code.

## Stages

| | Stage | Branch | Done when |
|---|---|---|---|
| 1 | **Clean slate.** Cuesheet's code is gone and the name is Apollo. Checks run on Windows and Linux. | `apollo/1-clean-slate` | A fresh copy installs and passes every check. |
| 2 | **Hub, to-dos and wiki.** Setup, sign-in, live updates, a nightly copy of your data, and a starter wiki. | `apollo/2-hub` | A to-do added on a phone shows in an open browser within 2 seconds and survives a restart. A newcomer gets from download to a first to-do using only the README. |
| 3 | **T3 Code.** A companion on your desktop, the Agents page, "Needs you", and the Map that decides which model gets which work. | `apollo/3-t3-code` | A waiting agent shows up within 30 seconds and your answer reaches it. A job sent while the desktop sleeps runs exactly once. Changing a route changes the model the next thread uses. |
| 4 | **TV.** To-dos and agents on the dashboard, and buttons that control it. | | Ticking a to-do on your phone updates the TV within a minute. Stopping the hub leaves the rest of the dashboard working. |
| 5 | **Cloud assistants.** The front door, with two tools: read today's list, and suggest a to-do. | | A suggestion lands in "Needs you". A scan from outside finds only the two paths. |
| 6 | **Alexa.** Fixed phrases such as "add milk to my list". | | Every reply arrives within Alexa's 8-second limit. An unsigned request is refused. |
| 7 | **Extras.** Lights, calendar, and a wiki job that suggests updates each week. | | |

## Not planned

Installers, an updater, a plug-in store, accounts for several people, or running agents itself. Cuesheet built most of those before anyone was using it.
