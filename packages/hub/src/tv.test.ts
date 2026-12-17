import { join } from "node:path";
import { expect, it } from "vitest";
import { testHub } from "./testing.js";
import { buildTvServer } from "./tv.js";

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
    });

    await t.call("PATCH", `/api/todos/${item.body.todo.id}`, { done: true });
    t.clock.time = new Date(t.clock.time.getTime() + 60_001);
    expect((await read()).json()).toEqual({
      todos: { open: 0, done: 1, items: [] },
      agents: { connected: 0, working: 0, waiting: 0 },
    });
  } finally {
    await app.close();
    await t.remove();
  }
});

it("lets signed-in users restore the news and remembers the choice after restart", async () => {
  const t = await testHub();
  const file = join(t.config.home, "apollo.db");
  let app = buildTvServer(file, "127.0.0.1", key);
  const read = () => app.inject({ url: "/dashboard", headers });
  const change = (enabled: boolean, cookie = t.cookie()) =>
    t.call("PUT", "/api/system/tv", { enabled }, { cookie });
  try {
    expect((await read()).statusCode).toBe(200);
    expect((await change(false, "")).status).toBe(401);
    await t.signIn();
    expect((await t.call("GET", "/api/system")).body.tvCardsEnabled).toBe(true);
    expect(
      (await t.call("PUT", "/api/system/tv", { enabled: "false" })).status,
    ).toBe(400);
    expect((await change(false)).body).toEqual({ enabled: false });
    expect((await read()).statusCode).toBe(503);
    expect((await app.inject("/dashboard")).statusCode).toBe(401);
    expect((await t.call("GET", "/api/state")).status).toBe(200);

    await app.close();
    await t.restart();
    app = buildTvServer(file, "127.0.0.1", key);
    expect((await t.call("GET", "/api/system")).body.tvCardsEnabled).toBe(
      false,
    );
    expect((await read()).statusCode).toBe(503);
    expect((await change(true)).body).toEqual({ enabled: true });
    expect((await read()).statusCode).toBe(200);
  } finally {
    await app.close();
    await t.remove();
  }
});
