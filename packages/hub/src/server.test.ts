import { request as httpRequest } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, testHub, until, type TestHub } from "./testing.js";

let t: TestHub;
beforeEach(async () => {
  t = await testHub((c) => c.addresses.push("laptop.example.ts.net"));
});
afterEach(() => t.remove());

/** `fetch` won't set a Host header or send an odd path, so this goes lower. */
function raw(path: string, headers: Record<string, string> = {}) {
  return new Promise<number>((resolve, reject) => {
    const { port } = new URL(t.hub.url);
    httpRequest({ host: "127.0.0.1", port, path, headers }, (r) => {
      r.resume();
      resolve(r.statusCode ?? 0);
    })
      .on("error", reject)
      .end();
  });
}

describe("setting up", () => {
  it("needs the code from the hub's own window", async () => {
    const wrong = await t.call("POST", "/api/setup", {
      code: "AAAA-AAAA",
      password: PASSWORD,
    });
    expect(wrong.status).toBe(401);
    expect((await t.call("GET", "/api/session")).body).toEqual({
      setUp: false,
      signedIn: false,
    });

    await t.signIn();
    expect((await t.call("GET", "/api/session")).body).toEqual({
      setUp: true,
      signedIn: true,
    });
  });

  it("accepts the code however it's typed, but only once", async () => {
    const code = t.hub.auth.setupCode ?? "";
    const typed = code.toLowerCase().replace("-", " ");
    const body = { code: typed, password: PASSWORD };
    const both = await Promise.all([
      t.call("POST", "/api/setup", body),
      t.call("POST", "/api/setup", body),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("refuses a short password", async () => {
    const r = await t.call("POST", "/api/setup", {
      code: t.hub.auth.setupCode,
      password: "short",
    });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/at least 10/);
    expect(t.hub.auth.setupCode).not.toBeNull();
  });
});

describe("staying out", () => {
  const closed = [
    ["GET", "/api/state"],
    ["GET", "/api/events"],
    ["GET", "/api/system"],
    ["GET", "/api/wiki"],
    ["GET", "/api/wiki/pages/machines"],
    ["GET", "/api/lights"],
    ["POST", "/api/lights/control"],
    ["POST", "/api/lights/access"],
    ["GET", "/api/header.jpg"],
    ["POST", "/api/command"],
    ["PATCH", "/api/todos/x"],
    ["DELETE", "/api/devices/x"],
  ] as const;

  it.each(closed)("%s %s needs a sign-in", async (method, path) => {
    const body = method === "POST" || method === "PATCH" ? {} : undefined;
    expect((await t.call(method, path, body)).status).toBe(401);
  });

  it("can't be fooled by spelling the address differently", async () => {
    expect(await raw("/%61pi/state")).toBe(401);
    for (const path of ["//api/state", "/API/state", "/./api/state"])
      expect(await raw(path)).not.toBe(200);
  });

  it("limits guesses, even when they arrive together", async () => {
    await t.signIn();
    const guess = () =>
      t.call("POST", "/api/sign-in", { password: "not the password" });
    const codes = (await Promise.all(Array.from({ length: 14 }, guess))).map(
      (r) => r.status,
    );
    expect(codes.filter((c) => c === 401)).toHaveLength(10);
    expect(codes.filter((c) => c === 429)).toHaveLength(4);

    // Someone already signed in isn't locked out by it.
    expect((await t.call("GET", "/api/state")).status).toBe(200);
    t.clock.time = new Date(t.clock.time.getTime() + 5 * 60_000);
    await t.signIn();
  });

  it("forgets a device after 90 idle days, or when you sign it out", async () => {
    await t.signIn();
    const day = 86_400_000;
    for (let i = 0; i < 3; i++) {
      t.clock.time = new Date(t.clock.time.getTime() + 89 * day);
      expect((await t.call("GET", "/api/state")).status).toBe(200);
    }
    t.clock.time = new Date(t.clock.time.getTime() + 91 * day);
    expect((await t.call("GET", "/api/state")).status).toBe(401);

    await t.signIn();
    await t.call("DELETE", "/api/devices/current");
    expect((await t.call("GET", "/api/state")).status).toBe(401);
  });

  it("answers only to names it knows", async () => {
    expect(await raw("/api/health", { host: "evil.example.com" })).toBe(421);
    expect(await raw("/api/health", { host: "laptop.example.ts.net" })).toBe(
      200,
    );
    expect(await raw("/api/health", { host: "localhost:7400" })).toBe(200);
  });

  it("refuses changes sent by another website", async () => {
    await t.signIn();
    const send = (origin: string) =>
      t.call("POST", "/api/command", { text: "hi" }, { origin });
    expect((await send("https://evil.example.com")).status).toBe(403);
    expect((await send("null")).status).toBe(403);
    expect(
      (await send(t.hub.url.replace("localhost", "127.0.0.1"))).status,
    ).toBe(200);
  });

  it("marks the cookie safe, and secure when it came over https", async () => {
    const code = t.hub.auth.setupCode;
    const r = await t.call(
      "POST",
      "/api/setup",
      { code, password: PASSWORD },
      { "x-forwarded-proto": "https" },
    );
    const cookie = r.headers.get("set-cookie") ?? "";
    for (const part of ["HttpOnly", "SameSite=Strict", "Secure"])
      expect(cookie).toContain(part);
  });
});

describe("to-dos", () => {
  beforeEach(() => t.signIn());
  const todos = async () => (await t.call("GET", "/api/state")).body.todos;
  const add = async (text: string) =>
    (await t.call("POST", "/api/command", { text })).body.todo;

  it("adds, edits, moves, ticks and deletes", async () => {
    const milk = await add("buy milk");
    await add("later: buy a lamp");
    expect(
      (await todos()).map((x: { text: string; list: string }) => [
        x.text,
        x.list,
      ]),
    ).toEqual([
      ["buy milk", "today"],
      ["buy a lamp", "later"],
    ]);

    const path = `/api/todos/${milk.id}`;
    await t.call("PATCH", path, { text: "buy oat milk", list: "later" });
    expect((await todos())[0]).toMatchObject({
      text: "buy oat milk",
      list: "later",
    });

    const done = await t.call("PATCH", path, { done: true });
    expect(done.body.todo.doneAt).toBe("2026-03-10T15:00:00.000Z");
    expect(
      (await t.call("PATCH", path, { done: false })).body.todo.doneAt,
    ).toBe(null);

    await t.call("PATCH", path, { deleted: true });
    expect(await todos()).toHaveLength(1);
    await t.call("PATCH", path, { deleted: false });
    expect((await todos())[0].text).toBe("buy oat milk");
  });

  it("clears finished ones the next day and keeps the rest", async () => {
    const milk = await add("buy milk");
    await add("call home");
    await t.call("PATCH", `/api/todos/${milk.id}`, { done: true });
    expect(await todos()).toHaveLength(2);
    t.clock.time = new Date(t.clock.time.getTime() + 36 * 3_600_000);
    expect((await todos()).map((x: { text: string }) => x.text)).toEqual([
      "call home",
    ]);
  });

  it("survives a restart, and so does the sign-in", async () => {
    await add("buy milk");
    await t.restart();
    expect((await todos())[0].text).toBe("buy milk");
  });

  it("explains what's wrong with a bad request", async () => {
    expect(
      (await t.call("POST", "/api/command", { text: " " })).body.error,
    ).toBe("Type something first.");
    expect(
      (await t.call("POST", "/api/command", { text: "x".repeat(501) })).status,
    ).toBe(400);
    expect(
      (await t.call("PATCH", "/api/todos/nope", { done: true })).status,
    ).toBe(404);
    const milk = await add("buy milk");
    const path = `/api/todos/${milk.id}`;
    expect((await t.call("PATCH", path, { text: "" })).status).toBe(400);
    expect((await t.call("PATCH", path, { id: "x" })).status).toBe(400);
  });
});

describe("live updates", () => {
  beforeEach(() => t.signIn());

  async function listen() {
    const stop = new AbortController();
    const response = await fetch(
      t.hub.url.replace("localhost", "127.0.0.1") + "/api/events",
      { headers: { cookie: t.cookie() }, signal: stop.signal },
    );
    const heard = { text: "", ended: false, stop: () => stop.abort() };
    void (async () => {
      try {
        for await (const chunk of response.body ?? [])
          heard.text += Buffer.from(chunk).toString();
      } catch {
        // Stopped by the test.
      }
      heard.ended = true;
    })();
    return heard;
  }

  it("tells every open screen", async () => {
    const [desk, phone] = [await listen(), await listen()];
    await t.call("POST", "/api/command", { text: "buy milk" });
    for (const screen of [desk, phone]) {
      await until(() => screen.text.includes('data: {"changed":"state"}'));
      screen.stop();
    }
  });

  it("stops when that device is signed out", async () => {
    const screen = await listen();
    await t.call("DELETE", "/api/devices/current");
    await until(() => screen.ended);
  });
});
