import { runCompanion } from "./companion.js";
import { loadConfig, SetupError } from "./config.js";
import { HubClient, RefusedError } from "./hub.js";
import { Journal } from "./journal.js";
import { findT3, runner, T3 } from "./t3.js";

const HELP = `Usage:
  npm run companion             Connect this computer to the hub
  npm run companion -- check    Show what it can see, without contacting the hub
  npm run autostart -- companion
                                Start it whenever you sign in
`;

async function main(command: string): Promise<number> {
  if (command !== "run" && command !== "check") {
    console.log(HELP);
    return command === "help" ? 0 : 2;
  }
  const config = loadConfig();
  const t3 = new T3(config.projects, runner(config.t3 ?? findT3()));

  if (command === "check") {
    const { threads, problem } = await t3.look();
    for (const t of threads ?? [])
      console.log(
        `${t.status.padEnd(9)} ${t.project}: ${t.title} (${t.agent})`,
      );
    if (problem) console.log(`\nProblem: ${problem}`);
    else console.log(`\n${threads?.length ?? 0} thread(s). Everything works.`);
    return problem ? 1 : 0;
  }

  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());
  const journal = new Journal(config.journalFolder);
  await journal.prune();
  console.log(`Connecting to ${config.hub}`);
  await runCompanion(
    {
      hub: new HubClient(config.hub, config.key, stop.signal),
      t3,
      journal,
      projects: config.projects.map((p) => p.name),
      every: config.every,
      log: (line) => console.log(line),
    },
    stop.signal,
  );
  return 0;
}

try {
  process.exitCode = await main(process.argv[2] ?? "run");
} catch (e) {
  if (!(e instanceof SetupError) && !(e instanceof RefusedError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
