/**
 * Starts Apollo's parts with the computer: a scheduled task on Windows, a
 * systemd user service on Linux, a launch agent on a Mac. The definitions are
 * built here as text, so they can be read and tested without touching the
 * computer, and the few commands that do get their arguments as a list.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, renameSync, statSync } from "node:fs";
import { posix, win32 } from "node:path";

export const PARTS = ["hub", "tv", "companion"] as const;
export type Part = (typeof PARTS)[number];
export const isPart = (value: unknown): value is Part =>
  PARTS.includes(value as Part);

/** Marks what autostart made, so it never replaces or removes anything else. */
export const MARK = "Made by npm run autostart";

const TITLE: Record<Part, string> = {
  hub: "Hub",
  tv: "TV Feed",
  companion: "Companion",
};
const WHAT: Record<Part, string> = {
  hub: "the Apollo hub",
  tv: "Apollo's TV feed",
  companion: "Apollo's companion, which connects T3 Code to the hub",
};
/** What the part needs in the data folder before it can start. */
export const NEEDS: Record<Part, string | null> = {
  hub: null,
  tv: "tv.toml",
  companion: "companion.toml",
};

/** The hub and TV feed serve other devices, so they start before anyone signs in. */
export const atBoot = (part: Part) => part !== "companion";

export interface Place {
  platform: "win32" | "linux" | "darwin";
  /** The Node that ran autostart. Its real path, not a version manager's. */
  node: string;
  /** The copy of Apollo to run. */
  repo: string;
  /** The data folder, resolved. */
  home: string;
  /** Whether that's the usual ~/.apollo, which gets the plain names. */
  usualHome: boolean;
  /** Windows: DOMAIN\name. Elsewhere: the user name. */
  user: string;
  /** Folders to put first on the part's PATH. */
  path: string;
  now: Date;
}

export const pathFor = (place: Place) =>
  place.platform === "win32" ? win32 : posix;

/** Eight hex digits for a data folder, so a scratch one never takes the real one's name. */
export function partId(home: string): string {
  return createHash("sha256").update(home).digest("hex").slice(0, 8);
}

export function names(part: Part, place: Place) {
  const id = place.usualHome ? "" : partId(place.home);
  return {
    task: `Apollo ${TITLE[part]}${id && ` (${id})`}`,
    unit: `apollo-${part}${id && `-${id}`}.service`,
    label: `apollo.${part}${id && `.${id}`}`,
    log: pathFor(place).join(place.home, `${part}.log`),
  };
}

/** The launcher, what it runs, and with what. */
export function command(part: Part, place: Place, withParent = false) {
  const run = pathFor(place).join(place.repo, "packages/hub/dist/run.js");
  return [
    place.node,
    "--disable-warning=ExperimentalWarning",
    run,
    part,
    place.home,
    ...(place.path ? ["--path", place.path] : []),
    ...(withParent ? ["--with-parent"] : []),
  ];
}

/** Quotes one argument the way Windows programs split their command line. */
export function winArg(arg: string): string {
  if (arg && !/[\s"]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
}

const xml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c] ?? c,
  );

const local = (d: Date) => {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

/**
 * A Task Scheduler task. The hub and TV feed run Node itself, without a
 * window, so ending the task ends them. The companion needs your sign-in for
 * T3 Code, and conhost keeps its window from opening, so it watches conhost.
 */
export function windowsTask(part: Part, place: Place): string {
  const boot = atBoot(part);
  const args = command(part, place, !boot);
  const [exe, ...rest] = boot
    ? args
    : ["conhost.exe", "--headless", ...args.map(winArg)];
  const line = boot ? rest.map(winArg).join(" ") : rest.join(" ");
  const user = xml(place.user);
  const first = boot
    ? `<BootTrigger><Enabled>true</Enabled></BootTrigger>`
    : `<LogonTrigger><Enabled>true</Enabled><UserId>${user}</UserId></LogonTrigger>`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${xml(`${MARK}. Starts ${WHAT[part]}. Its log is ${names(part, place).log}`)}</Description>
  </RegistrationInfo>
  <Triggers>
    ${first}
    <TimeTrigger>
      <Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
      <StartBoundary>${local(place.now)}</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${user}</UserId>
      <LogonType>${boot ? "S4U" : "InteractiveToken"}</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xml(exe ?? "")}</Command>
      <Arguments>${xml(line)}</Arguments>
      <WorkingDirectory>${xml(place.repo)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

/** A systemd user service. It tries again 10 seconds after any stop it didn't ask for. */
export function systemdUnit(part: Part, place: Place): string {
  const arg = (a: string) =>
    `"${a.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`;
  return `# ${MARK}. To remove it: npm run autostart -- off ${part}
[Unit]
Description=${WHAT[part].replace(/%/g, "%%")}

[Service]
WorkingDirectory=${place.repo.replace(/%/g, "%%")}
ExecStart=${command(part, place).map(arg).join(" ")}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`;
}

/** A launch agent. A Mac starts these when you sign in, not before. */
export function launchAgent(part: Part, place: Place): string {
  const n = names(part, place);
  const s = (text: string) => `<string>${xml(text)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- ${MARK}. To remove it: npm run autostart -- off ${part} -->
<plist version="1.0"><dict>
  <key>Label</key>${s(n.label)}
  <key>ProgramArguments</key><array>
    ${command(part, place).map(s).join("\n    ")}
  </array>
  <key>WorkingDirectory</key>${s(place.repo)}
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardErrorPath</key>${s(n.log)}
</dict></plist>
`;
}

/**
 * Appends what a part prints to its log, and starts a new one past 1 MB.
 * Returns a stand-in for process.stdout.write.
 */
export function keepLog(file: string) {
  if (existsSync(file) && statSync(file).size > 1_000_000)
    renameSync(file, file.replace(/\.log$/, ".old.log"));
  return ((chunk: string | Uint8Array, encoding?: unknown, done?: unknown) => {
    // The hub's log can hold its setup code, so only you can read it.
    appendFileSync(file, chunk, { mode: 0o600 });
    const callback = typeof encoding === "function" ? encoding : done;
    if (typeof callback === "function") (callback as () => void)();
    return true;
  }) as typeof process.stdout.write;
}
