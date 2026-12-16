# Apollo

One place to run your AI workflow: your to-dos, your coding agents, and the notes they all share.

Apollo is a small web app you host on a computer that stays on, such as an old laptop. You open it from your desktop or phone. It's for one person, and it connects tools you already use instead of replacing them.

> **Early days.** Apollo is being built in stages, one branch at a time. The table below says what works today.

## What works

| Part | State |
|---|---|
| A check that keeps keys and personal details out of this repo | Works |
| Hub, sign-in and to-do list | Next |
| Wiki: the notes your agents read | Next |
| T3 Code: see your agents, answer them, start new ones | Planned |
| TV dashboard on a Roku | Planned |
| Cloud assistants, through one small public door | Planned |
| Alexa | Planned |

The full order, and what counts as done for each stage, is in [docs/PLAN.md](docs/PLAN.md).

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

## What stays private

This repo holds the app. Your settings, keys, to-dos and wiki live in `~/.apollo` on your own machines, outside the repo. A check runs on every change and fails if it finds a key, a private address or a home folder.

## Work on it

You need Node 22.13 or newer.

```bash
npm install
npm run check
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## It used to be Cuesheet

This repo held Cuesheet, a desktop app for managing coding agents. Apollo replaces it. The last Cuesheet version is the tag `cuesheet-final`.

## Licence

[Apache 2.0](LICENSE)
