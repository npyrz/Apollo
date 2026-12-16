/** The command line: start the hub, check the wiki, reset the password. */
import { join } from "node:path";
import { Auth } from "./auth.js";
import { loadConfig, SetupError } from "./config.js";
import { openDb } from "./db.js";
import { startHub } from "./hub.js";
import { Wiki } from "./wiki.js";

const HELP = `Usage:
  npm start                     Start the hub
  npm run wiki:check            Check the wiki for broken links, long pages and keys
  npm run reset-password        Forget the password and sign every device out
`;

async function main(command: string): Promise<number> {
  const config = loadConfig();
  switch (command) {
    case "start": {
      const hub = await startHub(config);
      console.log(`Apollo is running at ${hub.url}`);
      for (const a of config.addresses) console.log(`Also answers to ${a}`);
      if (hub.auth.setupCode)
        console.log(
          `\nOpen that page and enter this code to choose a password:\n\n    ${hub.auth.setupCode}\n`,
        );
      await new Promise<void>((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
      await hub.close();
      return 0;
    }
    case "wiki-check": {
      const { problems, pages } = await new Wiki(config.wikiFolder).info();
      for (const p of problems) console.log(`${p.file}: ${p.text}`);
      console.log(
        problems.length === 0
          ? `${pages.length} pages checked. No problems.`
          : `\n${problems.length} to fix in ${config.wikiFolder}`,
      );
      return problems.length === 0 ? 0 : 1;
    }
    case "reset-password": {
      const db = openDb(join(config.home, "apollo.db"));
      new Auth(db, () => new Date()).forget();
      db.close();
      console.log(
        "Password forgotten and every device signed out. Restart the hub to get a new setup code.",
      );
      return 0;
    }
    default:
      console.log(HELP);
      return command === "help" ? 0 : 2;
  }
}

try {
  process.exitCode = await main(process.argv[2] ?? "start");
} catch (e) {
  if (!(e instanceof SetupError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
