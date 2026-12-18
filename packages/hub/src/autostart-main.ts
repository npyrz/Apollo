/** npm run autostart: start Apollo's parts with the computer. */
import { execFile } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname, tmpdir, userInfo } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { isPart, type Place } from "./autostart.js";
import {
  install,
  Refused,
  remove,
  status,
  type Sys,
} from "./autostart-system.js";

const HELP = `Usage:
  npm run autostart                     Show which parts start with this computer
  npm run autostart -- hub              Start the hub with the computer, and now
  npm run autostart -- tv               The same for the TV feed
  npm run autostart -- companion        The same for the companion
  npm run autostart -- off <part>       Stop it, and stop starting it

It runs the copy of Apollo you run it from. After an update, run it again for
each part to restart it on the new code. On Windows the hub and TV feed need a
terminal opened with Run as administrator.
`;

const sys: Sys = {
  run: (cmd, args, input) =>
    new Promise((done) => {
      const child = execFile(
        cmd,
        args,
        { windowsHide: true, encoding: "utf8", maxBuffer: 16 << 20 },
        (error, stdout, stderr) =>
          done({ ok: !error, out: `${stdout}${stderr}` }),
      );
      // A program that exits without reading its input breaks the pipe. That's fine.
      child.stdin?.on("error", () => {});
      if (input === undefined) child.stdin?.end();
      else child.stdin?.end(input);
    }),
  read: (file) => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return undefined;
    }
  },
  write: (file, text, utf16) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      utf16
        ? Buffer.concat([
            Buffer.from([0xff, 0xfe]),
            Buffer.from(text, "utf16le"),
          ])
        : text,
    );
  },
  remove: (file) => rmSync(file, { force: true }),
  kill: (pid) => {
    try {
      process.kill(pid);
    } catch {
      // Already gone.
    }
  },
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  say: (line) => console.log(line),
  userHome: homedir(),
  temp: tmpdir(),
  uid: process.getuid?.() ?? 0,
};

/** Where Git and T3 Code are now, since a task's PATH is often shorter. */
async function toolFolders(node: string) {
  const folders = [dirname(node)];
  for (const tool of ["git", "t3"]) {
    const found = await sys.run(
      process.platform === "win32" ? "where.exe" : "which",
      [tool],
    );
    const first = found.ok ? found.out.split(/\r?\n/)[0]?.trim() : "";
    if (first) folders.push(dirname(first));
  }
  return [...new Set(folders)].join(delimiter);
}

async function place(): Promise<Place> {
  const platform = process.platform;
  if (platform !== "win32" && platform !== "linux" && platform !== "darwin")
    throw new Refused(
      `autostart doesn't know ${platform}. Start Apollo another way.`,
    );
  const usual = join(homedir(), ".apollo");
  const home = process.env["APOLLO_HOME"]
    ? resolve(process.env["APOLLO_HOME"])
    : usual;
  const node = realpathSync(process.execPath);
  const same = (a: string, b: string) =>
    platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  return {
    platform,
    node,
    repo: resolve(import.meta.dirname, "../../.."),
    home,
    usualHome: same(home, usual),
    user:
      platform === "win32"
        ? `${process.env["USERDOMAIN"] ?? hostname()}\\${process.env["USERNAME"] ?? userInfo().username}`
        : userInfo().username,
    path: await toolFolders(node),
    now: new Date(),
  };
}

async function main(args: string[]): Promise<number> {
  const [first, second] = args;
  if (first === undefined) {
    await status(await place(), sys);
    return 0;
  }
  if (isPart(first)) {
    await install(first, await place(), sys);
    return 0;
  }
  if (first === "off" && isPart(second)) {
    await remove(second, await place(), sys);
    return 0;
  }
  console.log(HELP);
  return first === "help" ? 0 : 2;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof Refused)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
