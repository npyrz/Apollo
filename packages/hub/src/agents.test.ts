import type { CompanionReport, Order, ThreadReport } from "@apollo-hub/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testHub, until, type TestHub } from "./testing.js";

const THREAD = "import:claudeAgent:11111111-1111-4111-8111-111111111111";
let t: TestHub;
let key: string;

beforeEach(async () => {
  t = await testHub();
  await t.signIn();
  key = await addComputer("Desktop");
});
afterEach(() => t.remove());

const state = async () => (await t.call("GET", "/api/state")).body;

async function addComputer(name: string): Promise<string> {
  return (await t.call("POST", "/api/computers", { name })).body.key;
}

/** Calls as the companion does: with a key, and without the browser's cookie. */
const asCompanion = (
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  k = key,
) =>
  t.call(method, `/api/companion/${path}`, body, {
    cookie: "",
    authorization: `Bearer ${k}`,
  });

const report = (more: Partial<CompanionReport> = {}, k = key) =>
  asCompanion(
    "POST",
    "report",
    { problem: null, projects: ["Recipes"], threads: [], results: [], ...more },
    k,
  );
const orders = async (wait = 0, k = key): Promise<Order[]> =>
  (await asCompanion("GET", `orders?wait=${wait}`, undefined, k)).body;

const waiting: ThreadReport = {
  id: THREAD,
  project: "Recipes",
  title: "Fix the menu",
  link: "https://app.example.com/threads/1",
  agent: "Claude",
  status: "waiting",
  lastMessage: "Which colour should the button be?",
  canReply: true,
  updatedAt: "2026-03-10T14:59:00.000Z",
};

async function draft(text = "fix the menu"): Promise<string> {
  const r = await t.call("POST", "/api/command", {
    text: `ask recipes: ${text}`,
  });
  return r.body.draft.id;
}
const start = (id: string, work = "build", text = "fix the menu") =>
  t.call("POST", `/api/drafts/${id}/start`, { work, text });

describe("keys", () => {
  it("open the companion's routes and nothing else", async () => {
    expect((await report()).status).toBe(200);
    expect((await report({}, "apollo_wrong")).status).toBe(401);
    const bearer = { cookie: "", authorization: `Bearer ${key}` };
    for (const path of ["/api/state", "/api/system", "/api/events"])
      expect((await t.call("GET", path, undefined, bearer)).status).toBe(401);
    // And a signed-in browser isn't a companion.
    expect((await t.call("GET", "/api/companion/orders")).status).toBe(401);
  });

  it("stop working when the computer is removed", async () => {
    await report({ threads: [waiting] });
    const [computer] = (await state()).computers;
    await t.call("DELETE", `/api/computers/${computer.id}`);
    expect((await report()).status).toBe(401);
    expect(await state()).toMatchObject({ computers: [], threads: [] });
  });

  it("are shown once, and one name means one computer", async () => {
    expect(key).toMatch(/^apollo_[\w-]{43}$/);
    expect(JSON.stringify(await state())).not.toContain(key);
    const again = await t.call("POST", "/api/computers", { name: "desktop" });
    expect(again.status).toBe(409);
  });
});

describe("starting an agent", () => {
  beforeEach(() => report());

  it("takes a press, then follows the Map", async () => {
    const id = await draft();
    expect((await state()).drafts).toMatchObject([
      { project: "Recipes", text: "fix the menu", from: "you" },
    ]);
    // Asking isn't starting.
    expect(await orders()).toEqual([]);

    expect((await start(id)).status).toBe(200);
    expect(await orders()).toMatchObject([
      {
        kind: "start",
        project: "Recipes",
        text: "fix the menu",
        provider: "claudeAgent",
        model: "claude-opus-5-5",
        options: { effort: "high" },
      },
    ]);
  });

  it("uses the new agent after the Map changes", async () => {
    await t.call("PUT", "/api/map/build", { agent: "haiku-low" });
    await start(await draft());
    expect(await orders()).toMatchObject([
      { model: "claude-haiku-5-5", options: { effort: "low" } },
    ]);
  });

  it("happens once, however many times it's pressed", async () => {
    const id = await draft();
    const codes = (await Promise.all([start(id), start(id), start(id)])).map(
      (r) => r.status,
    );
    expect(codes.sort()).toEqual([200, 409, 409]);
    expect(await orders()).toHaveLength(1);
  });

  it("hands the job over again until it hears a result", async () => {
    await start(await draft());
    const [first] = await orders();
    expect(await orders()).toEqual([first]);
    expect((await state()).jobs[0].state).toBe("sent");

    const result = { id: first?.id ?? "", ok: true, problem: null };
    await report({ results: [result] });
    expect(await orders()).toEqual([]);
    expect((await state()).jobs).toEqual([]);
    // A late repeat of the same result changes nothing.
    await report({ results: [{ ...result, ok: false, problem: "late" }] });
    expect((await state()).jobs).toEqual([]);
  });

  it("waits for a sleeping computer, through a restart, and can be cancelled", async () => {
    await start(await draft());
    await start(await draft("second"), "small", "second");
    await t.restart();
    t.clock.time = new Date(t.clock.time.getTime() + 8 * 3_600_000);
    const s = await state();
    expect(s.computers[0].online).toBe(false);
    expect(s.jobs.map((j: { state: string }) => j.state)).toEqual([
      "queued",
      "queued",
    ]);
    await t.call("DELETE", `/api/jobs/${s.jobs[0].id}`);
    expect(await orders()).toMatchObject([{ text: "second" }]);
    // Handed over now, so it's too late.
    const late = await t.call("DELETE", `/api/jobs/${s.jobs[1].id}`);
    expect(late.status).toBe(409);
  });

  it("shows why it failed, until you clear it", async () => {
    await start(await draft());
    const [order] = await orders();
    await report({
      results: [{ id: order?.id ?? "", ok: false, problem: "No such model." }],
    });
    const [job] = (await state()).jobs;
    expect(job).toMatchObject({ state: "failed", problem: "No such model." });
    expect(await orders()).toEqual([]);
    // Nothing typed is lost: it can go back to being a draft, or be cleared.
    await t.call("POST", `/api/jobs/${job.id}/redraft`);
    const after = await state();
    expect(after.jobs).toEqual([]);
    expect(after.drafts).toMatchObject([{ text: "fix the menu" }]);
    const twice = await t.call("POST", `/api/jobs/${job.id}/redraft`);
    expect(twice.status).toBe(409);
  });

  it("won't take another computer's job or its result", async () => {
    const other = await addComputer("Laptop");
    await report({ projects: ["Notes"] }, other);
    await start(await draft());
    expect(await orders(0, other)).toEqual([]);
    const [order] = await orders();
    const lie = { id: order?.id ?? "", ok: true, problem: null };
    await report({ projects: ["Notes"], results: [lie] }, other);
    expect(await orders()).toHaveLength(1);
  });

  it("names the projects it knows when you mistype one", async () => {
    const r = await t.call("POST", "/api/command", { text: "ask garden: hi" });
    expect(r.body.error).toBe(
      'There\'s no project called "garden". Try Recipes.',
    );
  });
});

describe("answering an agent", () => {
  beforeEach(() => report({ threads: [waiting] }));
  const answer = (text = "Blue") =>
    t.call("POST", `/api/threads/${THREAD}/answer`, { text });

  it("sends the reply to the right thread, once", async () => {
    expect((await state()).threads).toMatchObject([
      { title: "Fix the menu", status: "waiting", computer: "Desktop" },
    ]);
    const codes = (await Promise.all([answer(), answer("Red")])).map(
      (r) => r.status,
    );
    expect(codes.sort()).toEqual([200, 409]);
    const sent = await orders();
    expect(sent).toMatchObject([{ kind: "answer", threadId: THREAD }]);
    expect(sent).toHaveLength(1);
  });

  it("refuses once the agent has moved on", async () => {
    await report({
      threads: [{ ...waiting, status: "working", canReply: false }],
    });
    expect((await answer()).status).toBe(409);
  });

  it("keeps the last known threads while T3 Code is closed", async () => {
    await report({ problem: "T3 Code isn't running.", threads: null });
    const s = await state();
    expect(s.threads).toHaveLength(1);
    expect(s.computers[0].problem).toBe("T3 Code isn't running.");
  });

  it("drops a link that isn't a web address", async () => {
    const bad = { ...waiting, link: "javascript:alert(1)" };
    expect((await report({ threads: [bad] })).status).toBe(400);
  });
});

describe("waiting for a job", () => {
  beforeEach(() => report());

  it("answers as soon as Start is pressed", async () => {
    const id = await draft();
    const began = Date.now();
    const held = orders(20);
    await start(id);
    expect(await held).toHaveLength(1);
    expect(Date.now() - began).toBeLessThan(3000);
  });

  it("doesn't hold up shutting down", async () => {
    const held = orders(20);
    // Until the hub is holding it, closing would prove nothing.
    await new Promise((r) => setTimeout(r, 50));
    const began = Date.now();
    await t.restart();
    await held.catch(() => {});
    expect(Date.now() - began).toBeLessThan(3000);
  });
});

it("tells screens when a computer comes and goes, but not on every report", async () => {
  const stop = new AbortController();
  const response = await fetch(
    t.hub.url.replace("localhost", "127.0.0.1") + "/api/events",
    { headers: { cookie: t.cookie() }, signal: stop.signal },
  );
  let heard = 0;
  void (async () => {
    for await (const chunk of response.body ?? [])
      heard += Buffer.from(chunk).toString().split("data:").length - 1;
  })().catch(() => {});

  await report();
  await until(() => heard > 0);
  const after = heard;
  await report();
  await report();
  await t.call("POST", "/api/command", { text: "a marker" });
  await until(() => heard > after);
  expect(heard).toBe(after + 1);
  stop.abort();
});
