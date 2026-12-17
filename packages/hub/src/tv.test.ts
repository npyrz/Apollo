import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { usualTvLayout } from "@apollo-hub/shared";
import { expect, it } from "vitest";
import { openDb } from "./db.js";
import { testHub } from "./testing.js";
import { buildTvServer } from "./tv.js";
import { tvLayout } from "./tv-settings.js";

const key = "apollo_tv_" + "a".repeat(43);
const headers = { authorization: `Bearer ${key}` };

it("limits the TV key to the read-only feed and requires the Roku address", async () => {
  const t = await testHub();
  const file = join(t.config.home, "apollo.db");
  const app = buildTvServer(file, "127.0.0.1", key);
  const restricted = buildTvServer(file, "192.0.2.10", key);
  try {
    expect((await app.inject("/dashboard")).statusCode).toBe(401);
    expect(
      (
        await restricted.inject({
          url: "/dashboard",
          headers: { ...headers, "x-forwarded-for": "192.0.2.10" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: "/dashboard", headers }))
        .statusCode,
    ).toBe(404);
    expect((await t.call("GET", "/api/state", undefined, headers)).status).toBe(
      401,
    );
  } finally {
    await app.close();
    await restricted.close();
    await t.remove();
  }
});

it("reads current to-dos and connected agent counts without private thread details", async () => {
  const t = await testHub();
  const app = buildTvServer(
    join(t.config.home, "apollo.db"),
    "127.0.0.1",
    key,
    () => new Date(t.clock.time),
  );
  const read = () => app.inject({ url: "/dashboard", headers });
  try {
    await t.signIn();
    const item = await t.call("POST", "/api/command", { text: "buy milk" });
    await t.call("POST", "/api/command", { text: "later: buy a lamp" });
    const computer = await t.call("POST", "/api/computers", { name: "Laptop" });
    const report = await t.call(
      "POST",
      "/api/companion/report",
      {
        problem: null,
        projects: ["Project"],
        threads: [
          {
            id: "sample-1",
            project: "Project",
            title: "Private thread title",
            link: null,
            agent: "Codex",
            status: "waiting",
            lastMessage: "Private message",
            canReply: true,
            updatedAt: t.clock.time.toISOString(),
          },
        ],
        results: [],
      },
      { authorization: `Bearer ${computer.body.key}` },
    );
    expect(report.status).toBe(200);
    const first = await read();
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.json()).toEqual({
      todos: { open: 1, done: 0, items: ["buy milk"] },
      agents: { connected: 1, working: 0, waiting: 1 },
      layout: usualTvLayout,
    });

    await t.call("PATCH", `/api/todos/${item.body.todo.id}`, { done: true });
    t.clock.time = new Date(t.clock.time.getTime() + 60_001);
    expect((await read()).json()).toEqual({
      todos: { open: 0, done: 1, items: [] },
      agents: { connected: 0, working: 0, waiting: 0 },
      layout: usualTvLayout,
    });
  } finally {
    await app.close();
    await t.remove();
  }
});

it("shows the TV what each assistant sent, and keeps its prompts off it", async () => {
  const t = await testHub();
  const file = join(t.config.home, "apollo.db");
  const app = buildTvServer(
    file,
    "127.0.0.1",
    key,
    () => new Date(t.clock.time),
  );
  const read = async () =>
    (await app.inject({ url: "/dashboard", headers })).json();
  const arrange = (layout: string[]) =>
    t.call("PUT", "/api/system/tv/layout", { layout });
  try {
    await t.signIn();
    const db = new DatabaseSync(file);
    const suggest = db.prepare(
      "INSERT INTO suggestions (id, text, source, created_at) VALUES (?, ?, ?, '')",
    );
    suggest.run("1", "water the plants", "Claude Duet");
    suggest.run("2", "book a table", "Claude Duet");
    suggest.run("3", "call the bank", "Dot");
    const draft = db.prepare(
      "INSERT INTO drafts (id, project, text, source, created_at) VALUES (?, ?, ?, ?, '')",
    );
    draft.run("4", "Recipes", "Private prompt", "Claude Duet");
    draft.run("5", "Recipes", "Private prompt", "Alexa");
    db.close();
    expect(await read()).not.toHaveProperty("duet");

    expect((await t.call("POST", "/api/suggestions/1/accept")).status).toBe(
      200,
    );
    await arrange(["duet", "", "today", "dot", "agents", "", ""]);
    const shown = await read();
    expect(shown).toHaveProperty("todos.open", 1);
    expect(shown.duet).toEqual({
      waiting: 2,
      items: [
        { text: "book a table", note: "Waiting for you", waiting: true },
        {
          text: "A prompt for Recipes",
          note: "Waiting for Start",
          waiting: true,
        },
        { text: "water the plants", note: "On today's list", waiting: false },
      ],
    });
    expect(shown.dot).toEqual({
      waiting: 1,
      items: [
        { text: "call the bank", note: "Waiting for you", waiting: true },
      ],
    });
    expect(JSON.stringify(shown)).not.toContain("Private prompt");

    const [todo] = (await t.call("GET", "/api/state")).body.todos;
    await t.call("PATCH", `/api/todos/${todo.id}`, { done: true });
    expect((await read()).duet.items[2]).toMatchObject({ note: "Done" });
  } finally {
    await app.close();
    await t.remove();
  }
});

it("sends nothing that isn't on the TV", async () => {
  const t = await testHub();
  const app = buildTvServer(join(t.config.home, "apollo.db"), "127.0.0.1", key);
  const sent = async (layout: string[]) => {
    await t.call("PUT", "/api/system/tv/layout", { layout });
    const reply = (await app.inject({ url: "/dashboard", headers })).json();
    return Object.keys(reply).sort();
  };
  try {
    await t.signIn();
    const rest = ["weather", "ai", "scores", "stocks", "bets"];
    expect(await sent([...rest, "news", "tech"])).toEqual(["layout"]);
    expect(await sent([...rest, "dot", ""])).toEqual(["dot", "layout"]);
    // The Roku turns down a reply with only one of these two.
    for (const one of ["today", "agents"])
      expect(await sent([...rest, one, ""])).toEqual([
        "agents",
        "layout",
        "todos",
      ]);
  } finally {
    await app.close();
    await t.remove();
  }
});

it("keeps the to-dos' words back when only the agents are on the TV", async () => {
  const t = await testHub();
  const app = buildTvServer(
    join(t.config.home, "apollo.db"),
    "127.0.0.1",
    key,
    () => new Date(t.clock.time),
  );
  const items = async (one: string) => {
    await t.call("PUT", "/api/system/tv/layout", {
      layout: [one, "", "", "", "", "", ""],
    });
    const reply = await app.inject({ url: "/dashboard", headers });
    return reply.json().todos.items;
  };
  try {
    await t.signIn();
    await t.call("POST", "/api/command", { text: "water the plants" });
    expect(await items("today")).toEqual(["water the plants"]);
    expect(await items("agents")).toEqual([]);
  } finally {
    await app.close();
    await t.remove();
  }
});

it("keeps to-dos off a TV whose old switch was off", async () => {
  const t = await testHub();
  const file = join(t.config.home, "old.db");
  const after = (cards: string, layout?: string[]) => {
    let db = openDb(file);
    db.exec("DELETE FROM settings; PRAGMA user_version = 4");
    const set = db.prepare("INSERT INTO settings (name, value) VALUES (?, ?)");
    set.run("tv_cards_enabled", cards);
    if (layout) set.run("tv_layout", JSON.stringify(layout));
    db.close();
    db = openDb(file);
    const left = db.prepare("SELECT name FROM settings").all();
    const now = tvLayout(db);
    db.close();
    expect(left).not.toContainEqual({ name: "tv_cards_enabled" });
    return now;
  };
  const mine = ["news", "today", "", "agents", "ai", "bets", "dot"];
  try {
    expect(after("on")).toEqual(usualTvLayout);
    expect(after("on", mine)).toEqual(mine);
    expect(after("off")).toEqual([
      "weather",
      "ai",
      "scores",
      "news",
      "tech",
      "stocks",
      "bets",
    ]);
    // News is on it already, and can't be there twice.
    expect(after("off", mine)).toEqual([
      "news",
      "",
      "",
      "tech",
      "ai",
      "bets",
      "dot",
    ]);
  } finally {
    await t.remove();
  }
});

it("sends the TV the arrangement a signed-in user saved", async () => {
  const t = await testHub();
  const file = join(t.config.home, "apollo.db");
  const app = buildTvServer(file, "127.0.0.1", key);
  const onTv = async () =>
    (await app.inject({ url: "/dashboard", headers })).json().layout;
  const save = (body: unknown, cookie = t.cookie()) =>
    t.call("PUT", "/api/system/tv/layout", body, { cookie });
  const layout = ["news", "bets", "ai", "stocks", "", "agents", "today"];
  try {
    expect((await save({ layout }, "")).status).toBe(401);
    await t.signIn();
    for (const bad of [
      {},
      { layout: layout.slice(1) },
      { layout: ["bets", ...layout.slice(1)] },
      { layout: ["clock", ...layout.slice(1)] },
      { layout, enabled: true },
    ])
      expect((await save(bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await onTv()).toEqual(usualTvLayout);

    expect((await save({ layout })).body).toEqual({ layout });
    expect(await onTv()).toEqual(layout);
    expect((await t.call("GET", "/api/system")).body.tvLayout).toEqual(layout);

    // A row this version can't read is as good as none.
    const db = new DatabaseSync(file);
    db.exec(
      "UPDATE settings SET value = '[\"clock\"]' WHERE name = 'tv_layout'",
    );
    db.close();
    expect(await onTv()).toEqual(usualTvLayout);
  } finally {
    await app.close();
    await t.remove();
  }
});
