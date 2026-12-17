import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import Fastify from "fastify";
import { OFFLINE_AFTER_MS } from "./agents.js";
import { hashToken } from "./auth.js";
import { Todos } from "./todos.js";
import { tvCardsEnabled, tvLayout } from "./tv-settings.js";

/** The LAN listener has one route and no ability to write to Apollo's database. */
export function buildTvServer(
  file: string,
  roku: string,
  key: string,
  now: () => Date = () => new Date(),
) {
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 250");
  const app = Fastify();
  const expected = Buffer.from(hashToken(`Bearer ${key}`), "hex");
  const todos = new Todos(db, now);
  app.addHook("onClose", () => db.close());
  app.get("/dashboard", (request, reply) => {
    reply.header("cache-control", "no-store");
    // Use the socket address. There is no trusted proxy in front of this port.
    const auth = request.headers.authorization ?? "";
    const received = Buffer.from(hashToken(auth), "hex");
    if (request.ip !== roku || !timingSafeEqual(expected, received))
      return reply.code(401).send({ error: "Roku access required." });

    try {
      const layout = tvLayout(db);
      // With nothing but the arrangement, the Roku shows news in place of the two cards.
      if (!tvCardsEnabled(db)) return { layout };
      const current = todos.list().filter((todo) => todo.list === "today");
      const open = current.filter((todo) => todo.doneAt === null);
      const cutoff = new Date(now().getTime() - OFFLINE_AFTER_MS).toISOString();
      const agents = db
        .prepare(
          `SELECT
             (SELECT count(*) FROM computers WHERE last_seen_at > ? AND problem IS NULL) AS connected,
             count(*) FILTER (WHERE t.status = 'working') AS working,
             count(*) FILTER (WHERE t.status = 'waiting') AS waiting
           FROM threads t JOIN computers c ON c.id = t.computer_id
           WHERE c.last_seen_at > ? AND c.problem IS NULL`,
        )
        .get(cutoff, cutoff);
      return {
        todos: {
          open: open.length,
          done: current.length - open.length,
          items: open.slice(0, 5).map((todo) => todo.text),
        },
        agents,
        layout,
      };
    } catch {
      return reply.code(503).send({ error: "Apollo data is unavailable." });
    }
  });
  return app;
}
