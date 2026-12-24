import type { FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Agents } from "./agents.js";
import { Auth } from "./auth.js";
import { Backups } from "./backup.js";
import { SetupError, type Config } from "./config.js";
import { openDb } from "./db.js";
import type { Lights } from "./lights.js";
import type { DatabaseSync } from "node:sqlite";
import { History } from "./history.js";
import { buildServer } from "./server.js";
import { Todos } from "./todos.js";
import { Wiki } from "./wiki.js";

const WEB = fileURLToPath(new URL("../../web/dist", import.meta.url));

export interface Hub {
  app: FastifyInstance;
  auth: Auth;
  url: string;
  close: () => Promise<void>;
}

/** Opens the data, starts listening on this machine only, and keeps house. */
export async function startHub(
  config: Config,
  now: () => Date = () => new Date(),
  lights?: (db: DatabaseSync) => Lights,
): Promise<Hub> {
  const db = openDb(join(config.home, "apollo.db"));
  const auth = new Auth(db, now);
  const wiki = new Wiki(config.wikiFolder, now);
  const backups = new Backups(db, join(config.home, "backups"), now);
  await wiki.createIfMissing();

  const app = buildServer({
    config,
    db,
    auth,
    wiki,
    backups,
    now,
    lights: lights?.(db),
    webFolder: existsSync(join(WEB, "index.html")) ? WEB : undefined,
  });

  const housekeeping = () => {
    try {
      new Todos(db, now).prune();
      const history = new History(db, now);
      history.prune();
      new Agents(db, now, history, () => {}).prune();
      backups.runIfDue();
    } catch (e) {
      // A full disk shouldn't take the to-do list down. System shows the date
      // of the last good copy.
      console.error("Couldn't make today's backup:", (e as Error).message);
    }
  };

  try {
    await app.listen({ host: "127.0.0.1", port: config.port });
  } catch (e) {
    await app.close();
    db.close();
    if ((e as NodeJS.ErrnoException).code === "EADDRINUSE")
      throw new SetupError(
        `Port ${config.port} is already in use. Apollo may already be running. If not, choose another port in ${join(config.home, "config.toml")}.`,
      );
    throw e;
  }
  // After listening, so a second copy started by mistake changes nothing.
  housekeeping();
  const timer = setInterval(housekeeping, 3_600_000);
  timer.unref();

  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    app,
    auth,
    url: `http://localhost:${port}`,
    close: async () => {
      clearInterval(timer);
      await app.close();
      db.close();
    },
  };
}
