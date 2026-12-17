# A whole setup

Apollo works on one computer. This page shows it spread over a house: an old laptop that stays on, the computers you work at, a TV and an Echo. Start with the first two rows and add the rest if you want them.

| Device | Its job | Runs |
|---|---|---|
| A spare laptop or PC that stays on | Holds your to-dos, drafts, history and wiki | The hub. The front door and the TV feed too, if you use them |
| Your main computer | Where your agents work | T3 Code and the companion |
| A laptop you carry | Agents work here too, when it's awake | T3 Code and the companion |
| Phone | See what needs you, answer, press Start | Only a browser |
| Roku TV | Shows today's to-dos and your agents | [CleanYourRoku](https://github.com/npyrz/CleanYourRoku) |
| Echo | Hears to-dos and drafts prompts, and changes the lights | Nothing of yours. The skill runs on the spare laptop |

Everything talks to the hub, and your computers connect out to it. The only part on the public internet is the [front door](../README.md#connect-alexa), and only if you use Alexa. Lights are the same shape: the hub talks to Tuya's cloud (or a program you name) when asked, and the strip needs no new door — see [the lights guide](lights.md).

## When something is off

| Off or asleep | What still works |
|---|---|
| Your main computer | Everything else. An agent starts on another computer that has the same project |
| Every computer with agents | To-dos, the wiki, the TV and Alexa. A prompt you start waits, then runs once when its computer is back |
| The spare laptop | Agents you've already started, in T3 Code itself. Apollo, Alexa and the TV's to-dos wait for it |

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

Run `git pull`, `npm install` and `npm run build`, then restart each part. Update the hub first. It keeps a daily copy of your data in `~/.apollo/backups`.
