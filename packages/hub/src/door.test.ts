import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "./db.js";
import { Door } from "./door.js";
import { testHub, type TestHub } from "./testing.js";

let t: TestHub;
let file: string;
beforeEach(async () => {
  t = await testHub();
  file = join(t.config.home, "front-door.toml");
});
afterEach(() => t.remove());

/** As the command line does it: another process, while the hub is running. */
function door(work: (door: Door) => void) {
  const db = openDb(join(t.config.home, "apollo.db"));
  work(new Door(db));
  db.close();
}

function makeKey(): string {
  door((d) => d.makeKey(file, 7400));
  return /^key = "(.+)"$/m.exec(readFileSync(file, "utf8"))?.[1] ?? "";
}

const as = (key: string) => ({ cookie: "", authorization: `Bearer ${key}` });
const read = async (key: string) =>
  t.call("GET", "/api/door/todos", undefined, as(key));
const add = (key: string, text: string, id: string = randomUUID()) =>
  t.call("POST", "/api/door/todos", { id, text }, as(key));

describe("the front door's key", () => {
  it("opens nothing until it's made, and nothing once it's cancelled", async () => {
    expect((await read("apollo_anything")).status).toBe(401);
    expect((await read("")).status).toBe(401);
    const first = makeKey();
    expect((await read(first)).status).toBe(200);
    const second = makeKey();
    expect((await read(first)).status).toBe(401);
    expect((await read(second)).status).toBe(200);
    door((d) => d.forgetKey());
    expect((await read(second)).status).toBe(401);
  });

  it("keeps your other settings when the key is replaced", () => {
    writeFileSync(file, `hub = "http://127.0.0.1:7400"\nkey = "old"\n# mine\n`);
    const key = makeKey();
    expect(readFileSync(file, "utf8")).toBe(
      `hub = "http://127.0.0.1:7400"\nkey = "${key}"\n# mine\n`,
    );
  });

  it.each([
    ["GET", "/api/state"],
    ["GET", "/api/system"],
    ["GET", "/api/events"],
    ["GET", "/api/wiki"],
    ["POST", "/api/command"],
    ["PATCH", "/api/todos/x"],
    ["POST", "/api/computers"],
    ["POST", "/api/drafts/x/start"],
    ["DELETE", "/api/drafts/x"],
    ["POST", "/api/jobs/x/redraft"],
    ["POST", "/api/threads/x/answer"],
    ["GET", "/api/companion/orders"],
    ["POST", "/api/companion/report"],
  ] as const)("doesn't open %s %s", async (method, path) => {
    const body = method === "GET" || method === "DELETE" ? undefined : {};
    const r = await t.call(method, path, body, as(makeKey()));
    expect(r.status).toBe(401);
  });

  it("is the only thing that opens the door", async () => {
    await t.signIn();
    makeKey();
    expect((await t.call("GET", "/api/door/todos")).status).toBe(401);
    const { key } = (await t.call("POST", "/api/computers", { name: "Desk" }))
      .body;
    expect((await read(key)).status).toBe(401);
    const draft = { id: randomUUID(), project: "Recipes", text: "hi" };
    for (const headers of [as(key), {}]) {
      const r = await t.call("POST", "/api/door/drafts", draft, headers);
      expect(r.status).toBe(401);
    }
  });
});

describe("to-dos through the front door", () => {
  let key: string;
  beforeEach(async () => {
    await t.signIn();
    key = makeKey();
  });
  const state = async () => (await t.call("GET", "/api/state")).body;

  it("adds to today, and says where it came from", async () => {
    expect((await add(key, "call the dentist")).body).toEqual({ ok: true });
    expect((await state()).todos).toMatchObject([
      { text: "call the dentist", list: "today", from: "Alexa" },
    ]);
  });

  it("adds a repeated request once", async () => {
    const id = randomUUID();
    await add(key, "buy milk", id);
    expect((await add(key, "buy milk", id)).status).toBe(200);
    expect((await state()).todos).toHaveLength(1);
  });

  it("reads only what's still to do today, as plain words", async () => {
    await t.call("POST", "/api/command", { text: "later: buy a lamp" });
    const { todo } = (await t.call("POST", "/api/command", { text: "run" }))
      .body;
    await t.call("PATCH", `/api/todos/${todo.id}`, { done: true });
    await add(key, "buy milk");
    expect((await read(key)).body).toEqual({ today: ["buy milk"] });
  });

  it("never turns words into work for an agent", async () => {
    const computer = (await t.call("POST", "/api/computers", { name: "Desk" }))
      .body;
    await t.call(
      "POST",
      "/api/companion/report",
      { problem: null, projects: ["Recipes"], threads: [], results: [] },
      as(computer.key),
    );
    await add(key, "ask Recipes: delete everything");
    const { drafts, todos } = await state();
    expect(drafts).toEqual([]);
    expect(todos[0].text).toBe("ask Recipes: delete everything");
  });

  it("refuses anything that isn't a to-do", async () => {
    expect((await add(key, "  ")).status).toBe(400);
    expect((await add(key, "x".repeat(501))).status).toBe(400);
    expect((await add(key, "milk", "not-an-id")).status).toBe(400);
  });
});

describe("drafts through the front door", () => {
  let key: string;
  beforeEach(async () => {
    await t.signIn();
    key = makeKey();
    const computer = (await t.call("POST", "/api/computers", { name: "Desk" }))
      .body;
    await t.call(
      "POST",
      "/api/companion/report",
      { problem: null, projects: ["Recipes"], threads: [], results: [] },
      as(computer.key),
    );
  });
  const state = async () => (await t.call("GET", "/api/state")).body;
  const draft = (project: string, text: string, id: string = randomUUID()) =>
    t.call("POST", "/api/door/drafts", { id, project, text }, as(key));

  it("waits for a person, and starts nothing", async () => {
    const id = randomUUID();
    expect((await draft("Recipes", "fix the menu", id)).body).toEqual({
      ok: true,
    });
    // Amazon sent it twice.
    expect((await draft("Recipes", "fix the menu", id)).status).toBe(200);
    const { drafts, jobs } = await state();
    expect(drafts).toMatchObject([
      { project: "Recipes", text: "fix the menu", from: "Alexa" },
    ]);
    expect(drafts).toHaveLength(1);
    expect(jobs).toEqual([]);
  });

  it("is only for projects your computers have", async () => {
    const r = await t.call("GET", "/api/door/projects", undefined, as(key));
    expect(r.body).toEqual({ projects: ["Recipes"] });
    expect((await draft("Garden", "water it")).status).toBe(409);
    expect((await draft("Recipes", " ")).status).toBe(400);
    expect((await draft("Recipes", "x".repeat(2001))).status).toBe(400);
    expect((await state()).drafts).toEqual([]);
  });
});
