# A whole setup

Apollo works on one computer. This page shows it spread over a house: an old laptop that stays on, the computers you work at, a TV and an Echo. Start with the first two rows and add the rest if you want them.

| Device | Its job | Runs |
|---|---|---|
| A spare laptop or PC that stays on | Holds your to-dos, drafts, history and wiki | The hub. The front door and the TV feed too, if you use them |
| Your main computer | Where your agents work | T3 Code and the companion |
| A laptop you carry | Agents work here too, when it's awake | T3 Code and the companion |
| Phone | See what needs you, answer, press Start | Only a browser |
| Roku TV | Shows today's to-dos, your agents, and what Duet and Dot sent | [CleanYourRoku](https://github.com/npyrz/CleanYourRoku) |
| Echo | Hears to-dos and drafts prompts, and changes the lights | Nothing of yours. The skill runs on the spare laptop |

[Claude Duet and OpenAI's Dot](../README.md#connect-claude-duet-and-dot) can read today's list and suggest things too. They run in the cloud, so they need nothing from you but the front door.

Everything talks to the hub, and your computers connect out to it. The only part on the public internet is the front door, and only if you use Alexa or Duet. Dot comes in through a tunnel that OpenAI runs.

Lights need no new door. The hub talks to Tuya's cloud, or a program you name, when asked: see [the lights guide](lights.md).

## When something is off

| Off or asleep | What still works |
|---|---|
| Your main computer | Everything else. An agent starts on another computer that has the same project |
| Every computer with agents | To-dos, the wiki, the TV and Alexa. A prompt you start waits, then runs once when its computer is back |
| The spare laptop | Agents you've already started, in T3 Code itself. Apollo, Alexa, Duet, Dot and the TV's to-dos can't do anything until it's back |

A job is given to one computer when you press Start. If that computer falls asleep first, the job waits for it and doesn't move to another. You can cancel it and ask again.

The spare laptop doesn't need T3 Code. If you ever want agents to work while your other computers are off, set up T3 Code and the companion there too, like on any other computer.

## The same project on two computers

List it in `companion.toml` on both, with the same `name`. Apollo then shows one project, and starts work on a computer that's online. Each computer needs its own copy of the code, so push finished work and pull it on the other one.

Give every computer its own name and key on the **System** page. Don't copy one computer's `companion.toml` to another.

## Look after the spare laptop

Any computer that stays on will do. [vm-it](https://github.com/npyrz/vm-it) is a separate program that suits an old laptop on a shelf: it gives you that laptop's files, shell, temperature and restart button in a browser, over the same private network.

Add it under **VMs** on Apollo's System page to see whether it's up and [open it from Apollo](../README.md#open-your-vms). Apart from that, the two run side by side and need nothing from each other. In vm-it's settings, mark Node and the folders Apollo uses as off limits, so nothing stops the hub by accident.

## Start things by themselves

Build Apollo first, and run each part once by hand so you know it works. Then use these from the folder that holds Apollo.

Put Apollo's folder in your home folder on a Mac, not on the Desktop or in Documents. macOS can stop background programs from reading those.

### The companion, on Windows

In PowerShell. It has no window, and writes to `~\.apollo\companion.log`.

```powershell
$node = (Get-Command node).Source
$log = "$HOME\.apollo\companion.log"
$run = "--headless powershell -NoProfile -Command `"& '$node' packages\companion\dist\main.js *>> '$log'`""
Register-ScheduledTask 'Apollo Companion' `
  -Action (New-ScheduledTaskAction conhost.exe $run -WorkingDirectory $PWD) `
  -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)) `
  -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries)
```

The 5-minute trigger restarts it if it stopped, and does nothing while it runs. To remove it: `Unregister-ScheduledTask 'Apollo Companion'`.

### The hub, on Windows

The same idea in a PowerShell opened with **Run as administrator**, so that the hub starts with the computer, before anyone signs in.

```powershell
$node = (Get-Command node).Source
$log = "$HOME\.apollo\hub.log"
$run = "/c `"`"$node`" --disable-warning=ExperimentalWarning packages\hub\dist\main.js start >> `"$log`" 2>&1`""
Register-ScheduledTask 'Apollo Hub' `
  -Action (New-ScheduledTaskAction cmd.exe $run -WorkingDirectory $PWD) `
  -Principal (New-ScheduledTaskPrincipal "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U) `
  -Trigger (New-ScheduledTaskTrigger -AtStartup),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)) `
  -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries)
```

### The TV feed

Only if you [show Apollo on a Roku](../README.md#show-apollo-on-a-roku). On Windows, use the hub's commands above with three changes:

| Instead of | Write |
|---|---|
| `'Apollo Hub'` | `'Apollo TV Feed'` |
| `hub.log` | `tv.log` |
| `main.js start` | `tv-main.js` |

Keep the 5-minute trigger. The feed listens on your home network's address, so it can't start before the Wi-Fi is up, and after a restart its first try often fails. Until the next one, the TV shows news instead of your to-dos.

On a Mac or Linux, copy the hub's file the same way, with another label or name. It runs `packages/hub/dist/tv-main.js` without `start`. Both already try again when a start fails.

### The tunnel for Dot, on Windows

Only if you [connected Dot](../README.md#dot). The tunnel runs on the front door's computer, in a folder of its own. It uses LOCAL SERVICE, an account built into Windows that can't open your files.

Download [`tunnel-client-v0.0.23-windows-amd64.zip`](https://github.com/openai/tunnel-client/releases/download/v0.0.23/tunnel-client-v0.0.23-windows-amd64.zip). Check that it's the copy Apollo was tried with:

```powershell
(Get-FileHash tunnel-client-v0.0.23-windows-amd64.zip).Hash -eq '9a6916c05318ec1eca4caeb2b1706e6f888560476633784aa93b887519bc5e36'
```

If that says `True`, make the folder in a PowerShell opened with **Run as administrator**. Only administrators and the tunnel can open it:

```powershell
$dir = 'C:\ProgramData\ApolloTunnel'
New-Item -ItemType Directory -Force "$dir\log"
icacls $dir /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX'
icacls "$dir\log" /grant '*S-1-5-19:(OI)(CI)M'
```

Copy `tunnel-client.exe` and `openai.key` into it. Copy them, because a moved file keeps its old permissions. Then, in the same window, with your tunnel's ID:

```powershell
$tunnel = 'tunnel_REPLACE'
$run = "run --control-plane.tunnel-id $tunnel --control-plane.api-key `"file:$dir\openai.key`"" +
  ' --mcp.server-url http://127.0.0.1:7412/mcp --mcp.oauth-discovery disabled' +
  " --health.listen-addr 127.0.0.1:0 --log.file `"$dir\log\tunnel.log`" --log.level warn"
Register-ScheduledTask 'Apollo Tunnel' `
  -Action (New-ScheduledTaskAction "$dir\tunnel-client.exe" $run -WorkingDirectory $dir) `
  -Principal (New-ScheduledTaskPrincipal 'LOCAL SERVICE' -LogonType ServiceAccount) `
  -Trigger (New-ScheduledTaskTrigger -AtStartup),
    (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)) `
  -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries)
Start-ScheduledTask 'Apollo Tunnel'
```

It can start before or after the front door. To see that it works, ask Dot for your list: the front door's log then says `Dot: read_today, done`.

Stay on this version until you've tried a newer one by hand. To remove the tunnel, run `Unregister-ScheduledTask 'Apollo Tunnel'`, and delete the key on the OpenAI Platform.

### On a Mac

Save this as `~/Library/LaunchAgents/apollo.companion.plist`. Replace `/Users/you`, and put the result of `which node` in both places that name it.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>apollo.companion</string>
  <key>ProgramArguments</key><array>
    <string>/opt/homebrew/bin/node</string>
    <string>/Users/you/Apollo/packages/companion/dist/main.js</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>/Users/you/.apollo/companion.log</string>
  <key>StandardErrorPath</key><string>/Users/you/.apollo/companion.log</string>
</dict></plist>
```

Then start it, now and at every sign-in:

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/apollo.companion.plist
```

To remove it, run `launchctl bootout gui/$(id -u)/apollo.companion` and delete the file. For the hub, use another label and log, and `packages/hub/dist/main.js` followed by a `start` argument.

### On Linux

Save this as `~/.config/systemd/user/apollo-hub.service`. Change the folder if yours differs, and the path to Node if `which node` says something else.

```ini
[Unit]
Description=Apollo hub

[Service]
WorkingDirectory=%h/Apollo
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning packages/hub/dist/main.js start
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
```

```bash
systemctl --user enable --now apollo-hub
loginctl enable-linger      # start it with the computer, before you sign in
journalctl --user -u apollo-hub
```

For the companion, use `packages/companion/dist/main.js` without `start`.

### After an update

Run `git pull`, `npm install` and `npm run build`, then restart each part. Update the hub first. It keeps a daily copy of your data in `~/.apollo/backups`. If you use the TV feed, restart it right after the hub, because the two share that data.

**On Windows, stopping a task can leave its `node.exe` running,** and the new version then can't start. Restarting the computer clears that up.

The TV app updates separately. Before you put a new kind of widget on the TV, [install the version that knows it](../README.md#show-apollo-on-a-roku). An older one goes back to its usual arrangement.

If you use the front door, copy the new `front-door.mjs` to its folder. The link isn't part of `npm run build`, so build that again too when `packages/front-door/link` has changed.
