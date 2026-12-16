import type { CompanionReport, ThreadReport } from "@apollo-hub/shared";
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
