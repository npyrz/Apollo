# Frequently asked questions

Short answers, with links to the longer guides. If your question is about
the lights, [Lights](#lights) is the long version and
[docs/lights.md](lights.md) is the complete one.

## Apollo in general

### What is Apollo, in one sentence?

One small web app on a computer that stays on, holding your to-dos, your
coding agents, and the notes they share — reached from your phone or
desktop, and (if you connect it) by voice through Alexa.

### Do I need all the devices?

No. One computer is enough: the hub alone is a to-do list and a wiki.
Every connection — T3 Code companions, Alexa, the TV feed, VMs, lights —
is optional and works with nothing else turned on. Spreading it over spare
hardware is in [A whole setup](whole-setup.md).

### Is anything of mine public?

No. The hub listens only on its own computer, you reach it through a
private network such as Tailscale, and everything of yours lives in
`~/.apollo`, outside this repo. The one exception is the front door, which
is on the internet only if you connect Alexa, and even then it answers
only Amazon's signed requests for your own skill and account. The limits
are written down in [SECURITY.md](../SECURITY.md).

### Why won't anything run by itself?

Because agents can change files. Anything an outside assistant sends —
including a prompt you dictate to Alexa — waits under "Needs you" until a
person presses **Start**. To-dos you add by voice go straight on the list,
because saying them is you asking.

### Can I use it with more than one person?

There's one password and no separate accounts; it's built for one person.
People you share the password with share everything, agents included.

### What does it cost?

Nothing to run. Node and Git are free, Alexa's skill hosting is free, and
Tailscale's personal plan covers the private network. Your agents' own
providers are on their own terms.

## Lights

Apollo's lights — set up in [docs/lights.md](lights.md) — talk to a strip
through a provider. The default is [Tuya](https://iot.tuya.com) (Smart
Life), which is what [discord-lights](https://github.com/npyrz/discord-lights)
uses and where this feature's code came from.

### What strips work?

Any strip Tuya shows you in Smart Life and hands you the three ids for:
Access ID, Access Secret and Device ID, from a cloud project on
[iot.tuya.com](https://iot.tuya.com). The Cozylady Wi-Fi strip
discord-lights was built against is the tested shape. Because strips
disagree about the codes that mean "brightness" and "colour" (some use the
`_v2` codes, some the older ones), Apollo asks each strip which codes it
has, the way the Discord bot does, instead of guessing one set.

### Do I have to run the Discord bot too?

No. `/light` in Discord and Apollo's panel and Alexa are three doors onto
the same strip; use whichever you like. If you run both, give them the
same `state_file` (a line in `config.toml`) and they'll share the lock —
see [the lights guide](lights.md#the-discord-bot-and-apollo-at-the-same-time).
They don't share commands: each asks Tuya itself.

### I already have a discord-lights `.env`. What do I change?

One line. In `~/.apollo/config.toml`:

```toml
[lights]
env_file = "/home/you/discord-lights/.env"
```

(path to yours). Apollo reads `TUYA_CLIENT_ID`, `TUYA_CLIENT_SECRET`,
`TUYA_DEVICE_ID` and `TUYA_REGION` from it — the same names, the same
values — and your environment overrides the file if you ever set it. Never
commit that `.env` anywhere; it stays on your own disk.

### Where do Apollo's lights settings live? Is my secret in the database?

They live in the environment, a `.env` file you point at, or the
`[lights]` section of `config.toml`. They are never copied into Apollo's
database, logs, or anything it sends to a browser or to Alexa: the hub
answers with words (on, colour, brightness) and no ids. `config.toml` is
in `~/.apollo` with the rest of your settings, so treat that folder as
private, same as Apollo's backup copies.

### My strip isn't Tuya. Can I still use it?

Yes — that's what the `command` provider is for. Point `[lights]` at any
program you trust (`provider = "command"`, `command = "python"`,
`args = ["/path/to/program.py"]`) and Apollo speaks JSON to it on stdin
and stdout. The full shape, including a Python program that reuses
discord-lights' own functions, is in
[docs/lights.md#your-own-lights-code-or-provider](lights.md#a-program-of-your-own-the-command-provider).

### Can I write a provider in TypeScript instead?

Yes, and that's the cleaner long-term home for one: implement the
`LightProvider` interface beside `TuyaProvider` in
`packages/hub/src/lights.ts` and choose it in `lightsFromConfig`. The
routes, panel, lock and Alexa side don't change. See
[CONTRIBUTING.md](../CONTRIBUTING.md) about landing it.

### What can I say to Alexa?

"Alexa, ask Apollo Desk to turn the lights on" — then colour and
brightness in the same breath if you like: "set the lights to purple at
fifty percent", "dim the lights to twenty-five". "Are the lights on?" asks
back. Colours are red, orange, yellow, green, cyan, blue, purple, magenta,
pink and white; violet/lilac, aqua/teal and gold are understood as purple,
cyan and yellow. After updating Apollo, paste the new
`packages/front-door/alexa/en-US.json` into the Alexa console and build
the skill again, or the phrases won't exist there yet.

### It says "IoT Core service subscription has expired."

Tuya's free IoT Core trial for the project has run out (error `28841002`),
and until you extend it every cloud call is refused — the Discord bot
included. The Project Management list never shows an expiry and Tuya
sends no warning, which is why it looks fine there. The fix is at
iot.tuya.com: **Upgrade IoT Core Plan** at the top of that page (or
**Cloud → Cloud Services → IoT Core → My Subscriptions → Extend Trial
Period**), free, usually approved within minutes. Your signing and keys
are fine; Tuya is telling you exactly what it said.

### The panel says Tuya refused, and lists codes. What now?

Apollo asked the strip for a code it doesn't take. Compare the codes in
the message with what discord-lights' `/lightinfo` reports for the same
strip; the provider asks the strip which codes it supports, so a mismatch
usually means the region is wrong (data centre and Smart Life account must
agree) or the strip is a model with different codes than any Apollo knows
yet — which is a fine thing to report.

### What does the lock actually lock?

**Anyone by voice or Discord** off means Alexa can't change the lights,
and a Discord bot sharing the state file refuses everyone but its admin.
You, signed in to Apollo, are never locked out: you can always change the
lights and unlock them again. It's one person's house, so the lock is
about keeping casual hands (and guests at the Echo) off, not about
accounts.

### The strip doesn't respond at all. Where do I start?

In order: Smart Life app controls it? (If not, Apollo can't either — Tuya
is a cloud, there's no local path.) Hub computer online? `TUYA_REGION`
right? Keys copied without a stray space? The panel's message names the
first thing that's wrong; [Troubleshooting](lights.md#troubleshooting)
walks the rest.
