import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  command,
  keepLog,
  launchAgent,
  MARK,
  names,
  partId,
  systemdUnit,
  winArg,
  windowsTask,
  type Place,
} from "./autostart.js";
import {
  install,
  Refused,
  remove,
  status,
  type Sys,
} from "./autostart-system.js";

const windows: Place = {
  platform: "win32",
  node: "C:\\Program Files\\nodejs\\node.exe",
  repo: "C:\\Users\\you\\Tom & Jerry's Apollo",
  home: "C:\\Users\\you\\.apollo",
  usualHome: true,
  user: "LAPTOP\\you",
  path: "C:\\Program Files\\nodejs;C:\\Program Files\\Git\\cmd",
  now: new Date(2026, 11, 17, 9, 5, 0),
};
const linux: Place = {
  ...windows,
  platform: "linux",
  node: "/usr/bin/node",
  repo: '/home/you/50% of $HOME/a "b" \\c',
  home: "/home/you/.apollo",
  user: "you",
  path: "/usr/bin",
};

/** How a Windows program splits its command line. */
function splitWin(line: string) {
  const args: string[] = [];
  let arg: string | undefined;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\") {
      let n = 0;
      while (line[i + n] === "\\") n++;
      const quote = line[i + n] === '"';
      arg = (arg ?? "") + "\\".repeat(quote ? n >> 1 : n);
      if (quote && n % 2) arg += '"';
      else if (quote) quoted = !quoted;
      i += quote ? n : n - 1;
    } else if (c === '"') {
      quoted = !quoted;
      arg ??= "";
    } else if ((c === " " || c === "\t") && !quoted) {
      if (arg !== undefined) args.push(arg);
      arg = undefined;
    } else arg = (arg ?? "") + c;
  }
  if (arg !== undefined) args.push(arg);
  return args;
}

const unxml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
const element = (doc: string, name: string) =>
  unxml(new RegExp(`<${name}>(.*?)</${name}>`).exec(doc)?.[1] ?? "");

const tricky = [
  "C:\\Program Files\\x",
  'a "b" c',
  "ends with\\",
  "two\\\\",
  'back\\"quote',
  "",
  "tab\there",
  "&|^%!'",
];

describe("winArg", () => {
  it("quotes so Windows splits the line back into the same arguments", () => {
    expect(splitWin(tricky.map(winArg).join(" "))).toEqual(tricky);
  });

  it.runIf(process.platform === "win32")(
    "survives a real Windows program's split",
    () => {
      const print = "console.log(JSON.stringify(process.argv.slice(1)))";
      // Verbatim means Node adds no quotes of its own, not even around itself.
      const r = spawnSync(
        process.execPath,
        ["-e", print, ...tricky].map(winArg),
        {
          windowsVerbatimArguments: true,
          argv0: winArg(process.execPath),
          encoding: "utf8",
        },
      );
      expect(JSON.parse(r.stdout)).toEqual(tricky);
    },
  );
});

describe("names", () => {
  it("gives the usual data folder plain names, and any other its own", () => {
    expect(names("tv", windows).task).toBe("Apollo TV Feed");
    expect(names("hub", linux).unit).toBe("apollo-hub.service");
    const scratch = { ...linux, home: "/tmp/try", usualHome: false };
    const id = partId("/tmp/try");
    expect(id).toMatch(/^[0-9a-f]{8}$/);
    expect(names("hub", scratch)).toEqual({
      task: `Apollo Hub (${id})`,
      unit: `apollo-hub-${id}.service`,
      label: `apollo.hub.${id}`,
      log: "/tmp/try/hub.log",
    });
    expect(names("hub", windows).log).toBe("C:\\Users\\you\\.apollo\\hub.log");
  });
});

describe("windowsTask", () => {
  it("starts the hub at boot, without a sign-in, running Node itself", () => {
    const task = windowsTask("hub", windows);
    expect(task).toContain(MARK);
    expect(task).toContain("<BootTrigger>");
    expect(task).toContain("<LogonType>S4U</LogonType>");
    expect(task).toContain("<UserId>LAPTOP\\you</UserId>");
    expect(task).toContain("<MultipleInstancesPolicy>IgnoreNew<");
    expect(task).toContain("<StartBoundary>2026-12-17T09:05:00<");
    expect(element(task, "Command")).toBe(windows.node);
    expect(splitWin(element(task, "Arguments"))).toEqual(
      command("hub", windows).slice(1),
    );
    expect(element(task, "WorkingDirectory")).toBe(windows.repo);
    expect(task).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
  });

  it("starts the companion at sign-in, without a window, watching its conhost", () => {
    const task = windowsTask("companion", windows);
    expect(task).toContain("<LogonTrigger>");
    expect(task).toContain("<LogonType>InteractiveToken</LogonType>");
    expect(element(task, "Command")).toBe("conhost.exe");
    const args = splitWin(element(task, "Arguments"));
    expect(args).toEqual([
      "--headless",
      ...command("companion", windows, true),
    ]);
    expect(args.at(-1)).toBe("--with-parent");
  });
});

describe("systemdUnit", () => {
  it("quotes every argument so systemd reads back the same ones", () => {
    const unit = systemdUnit("hub", linux);
    expect(unit.split("\n")[0]).toContain(MARK);
    const exec = /^ExecStart=(.*)$/m.exec(unit)?.[1] ?? "";
    const words = [...exec.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) =>
      (m[1] ?? "")
        .replace(/\\(.)/g, "$1")
        .replace(/%%/g, "%")
        .replace(/\$\$/g, "$"),
    );
    expect(words).toEqual(command("hub", linux));
    expect(unit).toContain("WorkingDirectory=/home/you/50%% of $HOME");
    expect(unit).toContain("Restart=always");
  });
});

describe("launchAgent", () => {
  it("escapes the paths and keeps it alive", () => {
    const plist = launchAgent("tv", {
      ...linux,
      platform: "darwin",
      repo: "/Users/you/R&D <apollo>",
    });
    expect(plist).toContain(MARK);
    expect(plist).toContain(
      "<string>/Users/you/R&amp;D &lt;apollo&gt;</string>",
    );
    expect(plist).toContain("<key>KeepAlive</key><true/>");
    expect(plist).toContain("<string>apollo.tv</string>");
  });
});

it("starts a new log past 1 MB, keeping the last one", () => {
  const dir = mkdtempSync(join(tmpdir(), "apollo-log-"));
  try {
    const file = join(dir, "hub.log");
    writeFileSync(file, "x".repeat(1_000_001));
    const write = keepLog(file);
    write("fresh\n");
    expect(readFileSync(file, "utf8")).toBe("fresh\n");
    expect(readFileSync(join(dir, "hub.old.log"), "utf8")).toHaveLength(
      1_000_001,
    );
    write("more\n");
    expect(readFileSync(file, "utf8")).toBe("fresh\nmore\n");
    // The hub's log can hold its setup code.
    if (process.platform !== "win32")
      expect(statSync(file).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A computer that answers from a script, and remembers what was asked of it. */
function computer(
  files: Record<string, string>,
  answer: (
    cmd: string,
    args: string[],
    input?: string,
  ) => { ok: boolean; out: string } = () => ({
    ok: true,
    out: "",
  }),
) {
  const calls: string[] = [];
  const said: string[] = [];
  const utf16: string[] = [];
  const sys: Sys = {
    run: async (cmd, args, input) => {
      calls.push([cmd, ...args].join(" "));
      return answer(cmd, args, input);
    },
    read: (file) => files[file],
    write: (file, text, wide) => {
      files[file] = text;
      if (wide) utf16.push(file);
    },
    remove: (file) => {
      delete files[file];
    },
    kill: (pid) => calls.push(`kill ${pid}`),
    wait: async () => {},
    say: (line) => said.push(line),
    userHome: "/home/you",
    temp: "C:\\Temp",
    uid: 501,
  };
  return { sys, calls, said, utf16, files };
}

const winSetUp = {
  "C:\\Users\\you\\.apollo\\companion.toml": "",
  "C:\\Users\\you\\.apollo\\tv.toml": "",
};

describe("on Windows", () => {
  it("asks Task Scheduler whether a part runs", async () => {
    const pc = computer({}, (cmd, args, input) =>
      args[0] === "/Query"
        ? { ok: true, out: windowsTask("hub", windows) }
        : input?.includes("Get-ScheduledTask -TaskName 'Apollo Hub'")
          ? { ok: true, out: "Running\r\n" }
          : { ok: false, out: "" },
    );
    await status(windows, pc.sys);
    expect(pc.said).toContain("  hub        starts with the computer, running");
    expect(pc.said).toContain(
      "  tv         starts with the computer, not running now",
    );
  });

  it("never replaces or removes a task it didn't make", async () => {
    const pc = computer({ ...winSetUp }, (cmd, args) =>
      args[0] === "/Query"
        ? { ok: true, out: "<Task><Description>By hand</Description></Task>" }
        : { ok: true, out: "" },
    );
    await expect(install("companion", windows, pc.sys)).rejects.toThrow(
      /"Apollo Companion" is already there, and autostart didn't make it/,
    );
    await expect(remove("companion", windows, pc.sys)).rejects.toThrow(Refused);
    expect(pc.calls.filter((c) => !c.includes("/Query"))).toEqual([]);

    await status(windows, pc.sys);
    expect(pc.said).toContain(
      `  companion  The task "Apollo Companion" is there, made by hand`,
    );
  });

  it("replaces its own task, after stopping what's left of the old one", async () => {
    const log = "C:\\Users\\you\\.apollo\\companion.log";
    const runJs = `"C:\\Users\\you\\Tom & Jerry's Apollo\\packages\\hub\\dist\\run.js"`;
    const left = `123\t"C:\\Program Files\\nodejs\\node.exe" --disable-warning=ExperimentalWarning ${runJs} companion C:\\Users\\you\\.apollo --with-parent`;
    // The last setup may have run from another copy of Apollo.
    const moved = `789\tnode.exe C:\\old\\packages\\hub\\dist\\run.js companion C:\\Users\\you\\.apollo --with-parent`;
    const other = `456\tnode.exe ${runJs} companion C:\\Users\\you\\.apollo2 --with-parent`;
    const pc = computer({ ...winSetUp, [log]: "old\n" }, (cmd, args) => {
      if (args[0] === "/Query")
        return { ok: true, out: windowsTask("companion", windows) };
      if (args[0] === "/Run")
        pc.files[log] +=
          "--- today ---\nConnecting to https://laptop.example.ts.net\n";
      if (cmd === "powershell.exe")
        return { ok: true, out: `${left}\r\n${moved}\r\n${other}\r\n` };
      return { ok: true, out: "" };
    });
    await install("companion", windows, pc.sys);

    const steps = pc.calls.map((c) => c.split(" ").slice(0, 2).join(" "));
    expect(steps.filter((s) => s.startsWith("schtasks"))).toEqual([
      "schtasks.exe /Query",
      "schtasks.exe /End",
      "schtasks.exe /Create",
      "schtasks.exe /Run",
    ]);
    expect(pc.calls).toContain("kill 123");
    expect(pc.calls).toContain("kill 789");
    expect(pc.calls).not.toContain("kill 456");
    expect(pc.utf16).toEqual(["C:\\Temp\\apollo-companion-task.xml"]);
    expect(pc.files["C:\\Temp\\apollo-companion-task.xml"]).toBeUndefined();
    expect(pc.said).toContain("  Connecting to https://laptop.example.ts.net");
    expect(pc.said.join("\n")).not.toContain("old");
  });

  it("leaves the hub running when this terminal couldn't set it up again", async () => {
    const pc = computer({}, (cmd, args, input) =>
      args[0] === "/Query"
        ? { ok: true, out: windowsTask("hub", windows) }
        : input?.includes("IsInRole")
          ? { ok: true, out: "False\r\n" }
          : {
              ok: true,
              out: "123\tnode.exe C:\\a\\run.js hub C:\\Users\\you\\.apollo",
            },
    );
    await expect(install("hub", windows, pc.sys)).rejects.toThrow(
      /needs an administrator/,
    );
    await expect(remove("hub", windows, pc.sys)).rejects.toThrow(
      /needs an administrator/,
    );
    expect(
      pc.calls.filter((c) => /\/End|\/Create|\/Delete|kill/.test(c)),
    ).toEqual([]);
  });

  it("says why when Windows won't make the task", async () => {
    const pc = computer({}, (cmd, args, input) =>
      args[0] === "/Create"
        ? { ok: false, out: "ERROR: The task XML is malformed.\r\n" }
        : {
            ok: args[0] !== "/Query",
            out: input?.includes("IsInRole") ? "True" : "",
          },
    );
    await expect(install("hub", windows, pc.sys)).rejects.toThrow(
      "Windows didn't make the task: ERROR: The task XML is malformed.",
    );
    expect(pc.calls.some((c) => c.includes("/Run"))).toBe(false);
  });

  it("won't start a part that hasn't been set up", async () => {
    const pc = computer({});
    await expect(install("tv", windows, pc.sys)).rejects.toThrow(
      /There's no tv\.toml in C:\\Users\\you\\\.apollo/,
    );
    expect(pc.calls).toEqual([]);
  });
});

describe("on Linux", () => {
  const file = "/home/you/.config/systemd/user/apollo-hub.service";

  it("leaves a unit it didn't make alone", async () => {
    const pc = computer({ [file]: "[Service]\nExecStart=/usr/bin/node\n" });
    await expect(install("hub", linux, pc.sys)).rejects.toThrow(
      /apollo-hub\.service is already there/,
    );
    expect(pc.files[file]).toBe("[Service]\nExecStart=/usr/bin/node\n");
    expect(pc.calls).toEqual(["systemctl --user show-environment"]);
  });

  it("writes the unit, starts it, and lets it start before sign-in", async () => {
    const pc = computer({});
    await install("hub", linux, pc.sys);
    expect(pc.files[file]).toBe(systemdUnit("hub", linux));
    expect(pc.calls).toEqual([
      "systemctl --user show-environment",
      "systemctl --user daemon-reload",
      "systemctl --user enable apollo-hub.service",
      "systemctl --user restart apollo-hub.service",
      "loginctl show-user you -p Linger --value",
      "loginctl enable-linger you",
    ]);

    await remove("hub", linux, pc.sys);
    expect(pc.files[file]).toBeUndefined();
    expect(pc.calls).toContain(
      "systemctl --user disable --now apollo-hub.service",
    );
  });

  it("says what's left to do when it can't start before sign-in", async () => {
    const pc = computer({}, (cmd) => ({ ok: cmd !== "loginctl", out: "no" }));
    await install("hub", linux, pc.sys);
    expect(pc.said.slice(0, 2)).toEqual([
      `hub: starts with the computer, from ${linux.repo}`,
      "To start it before you sign in, run: sudo loginctl enable-linger you",
    ]);

    const on = computer({}, (cmd) => ({
      ok: true,
      out: cmd === "loginctl" ? "yes\n" : "",
    }));
    await install("hub", linux, on.sys);
    expect(on.calls).not.toContain("loginctl enable-linger you");
    expect(on.said.join("\n")).not.toContain("sudo");
  });
});

describe("the launcher", () => {
  // It runs the built copy, the way a task would.
  const run = fileURLToPath(new URL("../dist/run.js", import.meta.url));
  const WARN = "--disable-warning=ExperimentalWarning";

  it("keeps the part's output in its log, with the data folder it was given", () => {
    const scratch = mkdtempSync(join(tmpdir(), "apollo-run-"));
    // Not there yet, as before a part's first start.
    const home = join(scratch, "data");
    try {
      const r = spawnSync(process.execPath, [WARN, run, "tv", home], {
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).toBe("");
      const log = readFileSync(join(home, "tv.log"), "utf8");
      expect(log).toMatch(/^\n--- .* ---\n/);
      expect(log).toContain(join(home, "tv.toml"));
      if (process.platform !== "win32") {
        expect(statSync(home).mode & 0o777).toBe(0o700);
        expect(statSync(join(home, "tv.log")).mode & 0o777).toBe(0o600);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it.runIf(process.platform === "win32")(
    "won't start a second copy",
    async () => {
      const home = mkdtempSync(join(tmpdir(), "apollo-run-"));
      const first = createServer();
      await new Promise<void>((done) =>
        first.listen(`\\\\.\\pipe\\apollo-tv-${partId(home)}`, done),
      );
      try {
        const r = spawnSync(process.execPath, [WARN, run, "tv", home], {
          encoding: "utf8",
          timeout: 30_000,
        });
        expect(r.status).toBe(0);
        const log = readFileSync(join(home, "tv.log"), "utf8");
        expect(log).toContain("The tv is already running.");
        expect(log).not.toContain("tv.toml");
      } finally {
        await new Promise((done) => first.close(done));
        rmSync(home, { recursive: true, force: true });
      }
    },
  );
});
