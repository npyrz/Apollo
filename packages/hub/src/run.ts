/**
 * What `npm run autostart` sets the computer to run:
 *
 *   node run.js <hub|tv|companion> <data folder> [--path <folders>] [--with-parent]
 *
 * A task has no window to print to, so everything goes to a log in the data
 * folder. The part runs in this same process, so stopping the task stops it.
 */
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPart, keepLog, partId, type Part } from "./autostart.js";

const ENTRY: Record<Part, { file: string; args: string[] }> = {
  hub: { file: "./main.js", args: ["start"] },
  tv: { file: "./tv-main.js", args: [] },
  companion: { file: "../../companion/dist/main.js", args: ["run"] },
};

const [part, home, ...rest] = process.argv.slice(2);
if (!isPart(part) || !home) {
  console.error("Usage: run.js <hub|tv|companion> <data folder>");
  process.exit(2);
}

// The log comes first, before the part makes its folder. Same rights as the hub gives it.
mkdirSync(home, { recursive: true, mode: 0o700 });
const log = keepLog(join(home, `${part}.log`));
process.stdout.write = log;
process.stderr.write = log;
process.on("uncaughtExceptionMonitor", (e) => log(`${e.stack ?? e}\n`));
console.log(`\n--- ${new Date().toLocaleString()} ---`);

process.env["APOLLO_HOME"] = home;
const path = rest.indexOf("--path");
// The folders of Git and T3 Code where autostart found them. A task gets a
// shorter PATH than your terminal does.
if (path >= 0 && rest[path + 1])
  process.env["PATH"] =
    `${rest[path + 1]}${delimiter}${process.env["PATH"] ?? ""}`;

if (process.platform === "win32") {
  // Windows has no service manager here to stop a second copy.
  const pipe = `\\\\.\\pipe\\apollo-${part}-${partId(home)}`;
  const taken = await new Promise<boolean>((resolve) => {
    const guard = createServer();
    guard.once("error", () => resolve(true));
    guard.listen(pipe, () => {
      guard.unref();
      resolve(false);
    });
  });
  if (taken) {
    console.log(`The ${part} is already running.`);
    process.exit(0);
  }
}

if (rest.includes("--with-parent")) {
  // Under conhost, ending the task ends conhost and leaves Node running. So
  // when conhost goes, stop the way Ctrl+C would.
  const watch = setInterval(() => {
    try {
      process.kill(process.ppid, 0);
    } catch {
      clearInterval(watch);
      console.log("The task ended, so this stops too.");
      process.emit("SIGTERM", "SIGTERM");
      setTimeout(() => process.exit(0), 5000).unref();
    }
  }, 2000);
  watch.unref();
}

const { file, args } = ENTRY[part];
const entry = new URL(file, import.meta.url);
process.argv = [process.argv[0] ?? "node", fileURLToPath(entry), ...args];
await import(entry.href);
