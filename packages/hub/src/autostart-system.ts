/** Sets up, removes and reports Apollo's parts with the computer's own service manager. */
import { posix } from "node:path";
import {
  atBoot,
  launchAgent,
  MARK,
  names,
  NEEDS,
  pathFor,
  systemdUnit,
  winArg,
  windowsTask,
  type Part,
  type Place,
} from "./autostart.js";

/** Everything that touches the computer, so tests can stand in for it. */
export interface Sys {
  run(
    cmd: string,
    args: string[],
    input?: string,
  ): Promise<{ ok: boolean; out: string }>;
  read(file: string): string | undefined;
  write(file: string, text: string, utf16?: boolean): void;
  remove(file: string): void;
  kill(pid: number): void;
  wait(ms: number): Promise<void>;
  say(line: string): void;
  /** The user's home folder, and a folder for a file that's gone a moment later. */
  userHome: string;
  temp: string;
  uid: number;
}

export class Refused extends Error {}

type Found = "none" | "ours" | "other";

interface Manager {
  /** How a person would find it: a task's name, or a file. */
  where(part: Part): string;
  found(part: Part): Promise<Found>;
  /** Refuses, before anything is stopped, if this terminal can't change the part. */
  ready(part: Part): Promise<void>;
  stop(part: Part): Promise<void>;
  /** Sets it up and starts it. Returns anything the person still has to do. */
  put(part: Part): Promise<string | undefined>;
  drop(part: Part): Promise<void>;
  state(part: Part): Promise<string>;
}

export function manager(place: Place, sys: Sys): Manager {
  if (place.platform === "win32") return new TaskScheduler(place, sys);
  if (place.platform === "linux") return new Systemd(place, sys);
  return new Launchd(place, sys);
}

/** Starts the part with the computer, and now. Again after an update, it restarts it. */
export async function install(part: Part, place: Place, sys: Sys) {
  const need = NEEDS[part];
  if (need && sys.read(pathFor(place).join(place.home, need)) === undefined)
    throw new Refused(
      `There's no ${need} in ${place.home}. Set up the ${part === "tv" ? "TV feed" : part} and run it once by hand first.`,
    );
  const m = manager(place, sys);
  const found = await m.found(part);
  if (found === "other")
    throw new Refused(
      `${m.where(part)} is already there, and autostart didn't make it. ` +
        `Remove it yourself if you want autostart to take over.`,
    );
  await m.ready(part);
  if (found === "ours") await m.stop(part);
  const log = names(part, place).log;
  const before = sys.read(log) ?? "";
  const todo = await m.put(part);
  sys.say(`${part}: starts with the computer, from ${place.repo}`);
  if (todo) sys.say(todo);
  if (
    place.platform === "darwin" &&
    /\/(Desktop|Documents|Downloads)(\/|$)/.test(place.repo)
  )
    sys.say(
      "macOS may not let a background program read that folder. If it can't, move Apollo to your home folder.",
    );
  if (place.platform === "darwin" && atBoot(part))
    sys.say("On a Mac it starts when you sign in, not before.");
  await follow(log, before, sys);
}

/** Stops the part, and stops starting it with the computer. */
export async function remove(part: Part, place: Place, sys: Sys) {
  const m = manager(place, sys);
  const found = await m.found(part);
  if (found === "none") return sys.say(`${part}: wasn't set up to start.`);
  if (found === "other")
    throw new Refused(
      `${m.where(part)} wasn't made by autostart, so it's left as it is.`,
    );
  await m.ready(part);
  await m.drop(part);
  sys.say(`${part}: stopped, and won't start with the computer.`);
}

export async function status(place: Place, sys: Sys) {
  const m = manager(place, sys);
  sys.say(`Data folder: ${place.home}`);
  for (const part of ["hub", "tv", "companion"] as const) {
    const found = await m.found(part);
    const line =
      found === "none"
        ? "doesn't start with the computer"
        : found === "other"
          ? `${m.where(part)} is there, made by hand`
          : `starts with the computer, ${await m.state(part)}`;
    sys.say(`  ${part.padEnd(10)} ${line}`);
  }
}

/** Shows what the part printed as it started. The hub's first setup code is in there. */
async function follow(log: string, before: string, sys: Sys) {
  let fresh: string[] = [];
  for (let i = 0; i < 40; i++) {
    await sys.wait(500);
    fresh = (sys.read(log) ?? "")
      .slice(before.length)
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/^--- .* ---$/.test(l));
    if (fresh.length) break;
  }
  if (fresh.length) {
    await sys.wait(1000);
    fresh = (sys.read(log) ?? "")
      .slice(before.length)
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/^--- .* ---$/.test(l));
  }
  for (const line of fresh.slice(0, 12)) sys.say(`  ${line}`);
  sys.say(
    fresh.length
      ? `Its log: ${log}`
      : `It hasn't written anything yet. Look in ${log} in a minute.`,
  );
}

const mine = (text: string | undefined): Found =>
  text === undefined ? "none" : text.includes(MARK) ? "ours" : "other";

class TaskScheduler implements Manager {
  constructor(
    private place: Place,
    private sys: Sys,
  ) {}
  where = (part: Part) => `The task "${names(part, this.place).task}"`;
  private schtasks = (...args: string[]) => this.sys.run("schtasks.exe", args);

  async found(part: Part) {
    const r = await this.schtasks(
      "/Query",
      "/TN",
      names(part, this.place).task,
      "/XML",
      "ONE",
    );
    return mine(r.ok ? r.out : undefined);
  }

  async ready(part: Part) {
    if (!atBoot(part)) return;
    const r = await this.powershell(
      "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
    );
    if (r.out.trim() !== "True")
      throw new Refused(
        "This part starts before anyone signs in, so changing it needs an administrator. " +
          "Open the terminal with Run as administrator, and run this again.",
      );
  }

  private powershell = (script: string) =>
    this.sys.run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "-"],
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}\n`,
    );

  /** The part's own Node processes, found by the launcher's arguments. */
  private async running(part: Part) {
    const r = await this.powershell(
      `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object { "$($_.ProcessId)\`t$($_.CommandLine)" }`,
    );
    // Not by the launcher's folder: the last copy may have run from another one.
    const tail = ` ${[part, this.place.home].map(winArg).join(" ")} `;
    return (
      r.out
        .split(/\r?\n/)
        // The space after keeps C:\data from matching C:\data2.
        .filter((line) =>
          [`run.js${tail}`, `run.js"${tail}`].some((s) =>
            `${line} `.includes(s),
          ),
        )
        .map((line) => Number(line.split("\t")[0]))
        .filter((pid) => pid > 0)
    );
  }

  async stop(part: Part) {
    await this.schtasks("/End", "/TN", names(part, this.place).task);
    // The companion notices its conhost is gone within 2 seconds, and stops.
    for (let i = 0; i < 10; i++) {
      if ((await this.running(part)).length === 0) return;
      await this.sys.wait(1000);
    }
    for (const pid of await this.running(part)) this.sys.kill(pid);
  }

  async put(part: Part) {
    const name = names(part, this.place).task;
    const file = `${this.sys.temp}\\apollo-${part}-task.xml`;
    this.sys.write(file, windowsTask(part, this.place), true);
    const made = await this.schtasks(
      "/Create",
      "/TN",
      name,
      "/XML",
      file,
      "/F",
    );
    this.sys.remove(file);
    if (!made.ok)
      throw new Refused(`Windows didn't make the task: ${made.out.trim()}`);
    await this.schtasks("/Run", "/TN", name);
    return undefined;
  }

  async drop(part: Part) {
    await this.stop(part);
    const r = await this.schtasks(
      "/Delete",
      "/TN",
      names(part, this.place).task,
      "/F",
    );
    if (!r.ok)
      throw new Refused(`Windows didn't remove the task: ${r.out.trim()}`);
  }

  async state(part: Part) {
    // Not by its processes: without an administrator, the hub's run before
    // sign-in and hide their command lines. Task Scheduler still knows.
    const r = await this.powershell(
      `(Get-ScheduledTask -TaskName '${names(part, this.place).task}').State`,
    );
    return r.out.trim() === "Running" ? "running" : "not running now";
  }
}

class Systemd implements Manager {
  constructor(
    private place: Place,
    private sys: Sys,
  ) {}
  private file = (part: Part) =>
    posix.join(
      this.sys.userHome,
      ".config/systemd/user",
      names(part, this.place).unit,
    );
  where = (part: Part) => this.file(part);
  private systemctl = (...args: string[]) =>
    this.sys.run("systemctl", ["--user", ...args]);

  async found(part: Part) {
    if (!(await this.systemctl("show-environment")).ok)
      throw new Refused(
        "This needs systemd's user services, and they aren't running here. Start the part another way.",
      );
    return mine(this.sys.read(this.file(part)));
  }
  async ready() {}
  async stop(part: Part) {
    await this.systemctl("stop", names(part, this.place).unit);
  }
  async put(part: Part) {
    const unit = names(part, this.place).unit;
    this.sys.write(this.file(part), systemdUnit(part, this.place));
    await this.systemctl("daemon-reload");
    const on = await this.systemctl("enable", unit);
    if (!on.ok) throw new Refused(`systemd didn't take it: ${on.out.trim()}`);
    await this.systemctl("restart", unit);
    // Without lingering, user services wait for you to sign in.
    if (!atBoot(part)) return undefined;
    const who = this.place.user;
    const linger = await this.sys.run("loginctl", [
      "show-user",
      who,
      "-p",
      "Linger",
      "--value",
    ]);
    if (linger.out.trim() === "yes") return undefined;
    if ((await this.sys.run("loginctl", ["enable-linger", who])).ok)
      return undefined;
    return `To start it before you sign in, run: sudo loginctl enable-linger ${who}`;
  }
  async drop(part: Part) {
    await this.systemctl("disable", "--now", names(part, this.place).unit);
    this.sys.remove(this.file(part));
    await this.systemctl("daemon-reload");
  }
  async state(part: Part) {
    const r = await this.systemctl("is-active", names(part, this.place).unit);
    return r.out.trim() === "active" ? "running" : "not running now";
  }
}

class Launchd implements Manager {
  constructor(
    private place: Place,
    private sys: Sys,
  ) {}
  private file = (part: Part) =>
    posix.join(
      this.sys.userHome,
      "Library/LaunchAgents",
      `${names(part, this.place).label}.plist`,
    );
  private target = (part: Part) =>
    `gui/${this.sys.uid}/${names(part, this.place).label}`;
  where = (part: Part) => this.file(part);

  async found(part: Part) {
    return mine(this.sys.read(this.file(part)));
  }
  async ready() {}
  async stop(part: Part) {
    await this.sys.run("launchctl", ["bootout", this.target(part)]);
  }
  async put(part: Part) {
    this.sys.write(this.file(part), launchAgent(part, this.place));
    const r = await this.sys.run("launchctl", [
      "bootstrap",
      `gui/${this.sys.uid}`,
      this.file(part),
    ]);
    if (!r.ok) throw new Refused(`launchd didn't take it: ${r.out.trim()}`);
    return undefined;
  }
  async drop(part: Part) {
    await this.stop(part);
    this.sys.remove(this.file(part));
  }
  async state(part: Part) {
    const r = await this.sys.run("launchctl", ["print", this.target(part)]);
    return /state = running/.test(r.out) ? "running" : "not running now";
  }
}
