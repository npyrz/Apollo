# Lights

Apollo can turn a light strip on and off, change its colour and dim it — from
the **System** page's **Lights** panel, and by voice through Alexa ("Alexa,
ask Apollo Desk to turn the lights on"). It's optional: with nothing set up,
the panel just says so and everything else works as before.

The default way to talk to a strip is **Tuya**, the cloud behind Smart Life
strips such as the Cozylady one this was built against. That code came from
[discord-lights](https://github.com/npyrz/discord-lights): the same
settings, the same colour names, and the same trick of asking the strip which
codes it understands, because different strips use different ones
(`bright_value_v2` or `bright_value`, `colour_data_v2` or `colour_data`). If
you already run that bot, you already have everything below except one line
to add.

## Set it up with Tuya (the default)

You need a Tuya cloud project, exactly as for discord-lights: an Access ID,
an Access Secret and a Device ID from
[iot.tuya.com](https://iot.tuya.com), for a data centre that matches your
Smart Life account (US = Western America). Apollo reads those values, in
this order — the first place that has a value wins:

1. **Your environment** — `TUYA_CLIENT_ID`, `TUYA_CLIENT_SECRET`,
   `TUYA_DEVICE_ID`, `TUYA_REGION` (plus `LIGHTS_PROVIDER`,
   `LIGHTS_ENV_FILE`, `LIGHTS_STATE_FILE`, `LIGHTS_COMMAND` below).
2. **A `.env` file** — point `env_file` at one, most simply the
   discord-lights `.env` you already filled in.
3. **`config.toml`** — a `[lights]` section in `~/.apollo`.

For example, in `~/.apollo/config.toml`, reusing the Discord bot's own
`.env` (change the path to yours):

```toml
[lights]
env_file = "/home/you/discord-lights/.env"
```

Or with the values typed in (the file is private to your account, but prefer
the environment or a `.env` if the hub runs somewhere you'll share):

```toml
[lights]
provider = "tuya"          # the default
region = "us"              # us, eu, cn, in, sg …
client_id = ""
client_secret = ""
device_id = ""
```

Restart the hub, open **System → Lights**, and try the switch. If it says
Tuya refused, or the strip doesn't respond, see
[Troubleshooting](#troubleshooting) and the [FAQ](FAQ.md#lights).

Nothing secret is written to Apollo's database or logs: Apollo holds these
only in the environment, your `.env`, or `config.toml`, and the state it
shows (on/off, colour, brightness) carries no ids or keys.

### The Discord bot and Apollo at the same time

They can run side by side; both talk to Tuya when asked, so whichever spoke
last wins. The lock is the one thing worth sharing. discord-lights keeps
`{"public_access": true}` in a `state.json`; Apollo can read and write that
same file:

```toml
[lights]
env_file = "/home/you/discord-lights/.env"
state_file = "/home/you/discord-lights/state.json"
```

With that, locking the lights on Apollo's System page also locks
`/light` for everyone but the Discord admin, and the Discord bot's
`/lightaccess` lock stops Alexa too. Without a `state_file`, Apollo keeps
its own lock and the two don't affect each other.

## Using your own lights, code or provider

Apollo doesn't need Tuya, and it doesn't need this repo's provider. There
are two ways to bring your own:

### A program of your own (the `command` provider)

Set `provider = "command"` and name a program Apollo runs for you — a
Python script using its own library, a Home Assistant call, anything:

```toml
[lights]
provider = "command"
command = "python"
args = ["/home/you/my-lights.py"]
```

Apollo runs it **without a shell**, with `args` exactly as written in
`config.toml` (never anything from a request), and speaks JSON:

- It writes one line of JSON to the program's stdin and waits (10 seconds):
  `{"action":"status"}`, or
  `{"action":"control","power":true,"color":"blue","brightness":50}` — any
  subset of the three fields, using the colour names Apollo uses: red,
  orange, yellow, green, cyan, blue, purple, magenta, pink, white.
- For `status`, the program prints one JSON object to stdout:
  `{"on":true,"color":"blue","brightness":50,"mode":"colour"}`. Fields it
  doesn't know can be `null` or left out.
- For `control`, printing `{"ok":true}` is enough. Printing
  `{"ok":false,"problem":"words for a person"}` reports that problem.
  Printing nothing and exiting 0 also counts as success.
- Exiting non-zero fails the request; the first line of stderr is shown.
  **Don't print secrets** there — it can end up on screen.

A Python program that reuses discord-lights' own functions is about this
much (it reads its settings from the same `.env` as the bot):

```python
import json, sys
sys.path.insert(0, "/home/you/discord-lights")
import bot          # set_power, set_color, set_brightness, _status_map, _get_caps

request = json.load(sys.stdin)
if request["action"] == "status":
    status, caps = bot._status_map(), bot._get_caps()
    # Colour and brightness live in the colour value in colour mode;
    # bot._current_hsv(status) reads it. Fill in what your strip reports.
    print(json.dumps({"on": status.get(caps["power_code"])}))
else:
    if "power" in request: bot.set_power(request["power"])
    if "color" in request: bot.set_color(request["color"])
    if "brightness" in request: bot.set_brightness(request["brightness"])
    print('{"ok": true}')
```

### Code of your own inside Apollo

If you'd rather the hub speak a new cloud directly, the lights service is
one small seam: in `packages/hub/src/lights.ts`, implement the
`LightProvider` interface (`status()` and `apply(control)`, both returning
the plain words above) beside `TuyaProvider`, and pick it in
`lightsFromConfig`. Apollo's routes, panel, lock and Alexa phrases then work
unchanged. That's the shape any contributed provider should take; small
pull requests are easiest to accept, as [CONTRIBUTING.md](../CONTRIBUTING.md)
says. Until then, the `command` provider needs no fork at all.

## What you can say

With Alexa connected as usual (the skill must be rebuilt with the new
model, below):

- "Alexa, ask Apollo Desk to turn the lights on."
- "…set the lights to blue." / "…make the lights purple at fifty percent."
- "…dim the lights to twenty-five."
- "…are the lights on?"

Colours are the ten names above, plus a few words people actually say:
violet and lilac mean purple, aqua and teal mean cyan, gold means yellow.
One breath can carry power, colour and brightness together; there's no
multi-step asking, so a second change is a second sentence.

After pulling a version of Apollo with lights, paste the updated
`packages/front-door/alexa/en-US.json` into the Alexa developer console's
JSON Editor and build the skill again — that's how the new phrases get
there, same as always.

## The lock

**Anyone by voice or Discord** (on by default) decides who may change the
lights besides you in the web app. Turn it off and:

- Alexa is refused, politely, and told where to unlock.
- A Discord bot sharing the `state_file` refuses everyone but its admin.
- **You signed in to Apollo are never locked out** — you can always change
  the lights and unlock them again. Apollo is for one person, so there's
  only ever your one voice to protect, and that switch is the protection.

## Troubleshooting

- **"Lights aren't set up yet."** One of the four Tuya values is missing
  (the panel names it) or the `env_file` path is wrong. Check the spelling
  of the names: `TUYA_CLIENT_ID`, `TUYA_CLIENT_SECRET`, `TUYA_DEVICE_ID`,
  `TUYA_REGION`.
- **"Couldn't sign in to Tuya."** The Access ID/Secret pair doesn't match
  the project. Copy them again from iot.tuya.com; a secret with a trailing
  space fails this way.
- **"IoT Core service subscription has expired."** (error `28841002`)
  Tuya's free IoT Core trial for the project has run out — the project
  list page shows no expiry or warning, and Tuya sends no email. Extend
  it at iot.tuya.com: **Upgrade IoT Core Plan** (top of Project
  Management) → Trial edition, or **Cloud → Cloud Services → IoT Core →
  My Subscriptions → Subscribed Resources → Extend Trial Period**. It's
  free, in chunks of a few months, and usually approved within minutes
  (officially up to 1–2 workdays). Every cloud call is refused until
  then — the Discord bot included — but your keys and signing are fine.
  If the form asks your developer identity, an individual
  developer/contributor account is the normal choice for a personal
  project; Tuya imposes no restriction on individuals using cloud
  development, and extensions are routinely granted that way.
- **"Tuya refused… codes tried: …"** Your strip rejected a code. Apollo
  asks each strip which codes it supports, like discord-lights does; if
  yours uses others, the codes in the message are the ones to compare
  against `bot.py`'s `/lightinfo` output.
- **Region errors.** `TUYA_REGION` must name the data centre your cloud
  project lives in, which must match your Smart Life account's region.
- **The panel is a few seconds behind the strip.** Tuya's cloud reports a
  change with a lag, and Apollo reads status straight after sending one,
  so the old colour or brightness can show briefly. Refresh and it
  settles; the strip itself changed on time.
- **Apollo answers but the strip doesn't change.** The hub computer must be
  able to reach the internet (Tuya is a cloud, there is no local path), and
  the strip must be online in Smart Life. Try the Smart Life app first.
- **Alexa says she can't do that, or doesn't know "lights".** The skill
  model hasn't been rebuilt with the new phrases (above), or Apollo's
  lights aren't set up — she says which.
