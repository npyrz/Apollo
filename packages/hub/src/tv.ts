import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CloudAssistant, TvWidget } from "@apollo-hub/shared";
import Fastify from "fastify";
import { OFFLINE_AFTER_MS } from "./agents.js";
import { hashToken } from "./auth.js";
import { Suggestions } from "./suggestions.js";
import { Todos } from "./todos.js";
import { tvLayout } from "./tv-settings.js";

/** More than the tallest box has room for. The TV asks every 20 seconds. */
const MAX_SENT = 8;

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
  const suggestions = new Suggestions(db, now, todos);

  /** What waits for you from one assistant, then its to-dos on today's list. */
  const sentBy = (who: CloudAssistant) => {
    const drafts = db
      .prepare("SELECT project FROM drafts WHERE source = ? ORDER BY seq")
      .all(who);
    const waiting = [
      ...suggestions
        .list()
        .filter((s) => s.from === who)
        .map((s) => ({ text: s.text, note: "Waiting for you", waiting: true })),
      // Only which project it's for. The prompt itself stays off the TV.
      ...drafts.map((d) => ({
        text: `A prompt for ${String(d["project"])}`,
        note: "Waiting for Start",
        waiting: true,
      })),
    ];
    const onList = todos
      .list()
      .filter((todo) => todo.from === who && todo.list === "today")
      .sort((a, b) => Number(a.doneAt !== null) - Number(b.doneAt !== null))
      .map((todo) => ({
        text: todo.text,
        note: todo.doneAt === null ? "On today's list" : "Done",
        waiting: false,
      }));
    return {
      waiting: waiting.length,
      items: [...waiting, ...onList].slice(0, MAX_SENT),
    };
  };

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
      const shows = (widget: TvWidget) => layout.includes(widget);
      // What you took off the TV isn't sent, as this crosses the home network in
      // the clear.
      const assistants = {
        ...(shows("duet") && { duet: sentBy("Claude Duet") }),
        ...(shows("dot") && { dot: sentBy("Dot") }),
      };
      // The Roku wants both of these or neither.
      if (!shows("today") && !shows("agents")) return { layout, ...assistants };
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
          // With only the agents on the TV, the words have no business leaving.
          items: shows("today")
            ? open.slice(0, 5).map((todo) => todo.text)
            : [],
        },
        agents,
        ...assistants,
        layout,
      };
    } catch {
      return reply.code(503).send({ error: "Apollo data is unavailable." });
    }
  });
  return app;
}
