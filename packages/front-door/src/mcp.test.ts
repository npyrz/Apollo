import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { FastifyInstance } from "fastify";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { DoorConfig } from "./config.js";
import type { AssistantHub } from "./hub.js";
import { listeners } from "./listeners.js";
import { buildMcp, type McpParts } from "./mcp.js";

const KEY = "apollo_the-key-claude-sends";
const PUBLIC = "apollo-link.example.ts.net";

const toClose: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of toClose.splice(0).reverse()) await close();
});

function fakeHub() {
  const saved: string[][] = [];
  const hub: AssistantHub = {
    today: async () => ["buy milk", "call the dentist"],
    suggest: async (text, source) => void saved.push([source, text]),
    projects: async () => ["Recipes"],
    draft: async (_id, project, text, source) =>
      void saved.push([source, project, text]),
  };
  return { hub, saved };
}

async function open(app: FastifyInstance): Promise<number> {
  toClose.push(() => app.close());
  await app.listen({ host: "127.0.0.1", port: 0 });
  return (app.server.address() as AddressInfo).port;
}

async function start(change: Partial<McpParts> = {}) {
  const log: string[] = [];
  const { hub, saved } = fakeHub();
  const app = buildMcp({
    source: "Claude Duet",
    guard: { key: KEY, publicHost: PUBLIC },
    hub,
    log: (line) => log.push(line),
    ...change,
  });
  return { port: await open(app), log, saved };
}

const startForDot = (change: Partial<McpParts> = {}) =>
  start({ source: "Dot", guard: "loopback", ...change });

/** The SDK's own client, as an assistant would use. */
async function connect(port: number, key?: string): Promise<Client> {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${port}/mcp`),
    key === undefined
      ? {}
      : { requestInit: { headers: { authorization: `Bearer ${key}` } } },
  );
  await client.connect(transport as Transport);
  toClose.push(() => client.close());
  return client;
}

async function use(client: Client, name: string, args = {}) {
  const r = (await client.callTool({
    name,
    arguments: args,
  })) as CallToolResult;
  const [first] = r.content;
  return {
    failed: r.isError === true,
    text: first?.type === "text" ? first.text : "",
  };
}

const CALL = { name: "read_today", arguments: {} };
const rpc = (method: string, params: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });

/** By hand, as `fetch` won't send a made-up Host. */
function raw(
  port: number,
  {
    method = "POST",
    path = "/mcp",
    body = rpc("tools/call", CALL),
    headers = {} as Record<string, string>,
  } = {},
) {
  return new Promise<{
    status: number;
    text: string;
    headers: IncomingHttpHeaders;
  }>((resolve, reject) => {
    const r = httpRequest(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
      },
      (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            text,
            headers: response.headers,
          }),
        );
      },
    );
    r.on("error", reject);
    r.end(method === "POST" ? body : undefined);
  });
}

const withKey = { authorization: `Bearer ${KEY}` };

describe("what an assistant can do", () => {
  it("is four things, and it's told that a person decides", async () => {
    const { port } = await start();
    const client = await connect(port, KEY);
    const { tools } = await client.listTools();
    expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
      ["read_today", true],
      ["suggest_todo", false],
      ["list_projects", true],
      ["draft_agent_prompt", false],
    ]);
    expect(client.getInstructions()).toMatch(/does not add it/);
    expect(client.getInstructions()).toMatch(/press Start/);
  });

  it("is read what's left today and the projects", async () => {
    const client = await connect((await start()).port, KEY);
    expect(await use(client, "read_today")).toEqual({
      failed: false,
      text: "Still to do today:\n- buy milk\n- call the dentist",
    });
    expect((await use(client, "list_projects")).text).toBe(
      "Projects:\n- Recipes",
    );
  });

  it("is hear that there's nothing there", async () => {
    const { hub } = fakeHub();
    const { port, saved } = await start({
      hub: { ...hub, today: async () => [], projects: async () => [] },
    });
    const client = await connect(port, KEY);
    expect((await use(client, "read_today")).text).toMatch(/Nothing is left/);
    expect((await use(client, "list_projects")).text).toMatch(/no projects/);
    expect(
      await use(client, "draft_agent_prompt", { project: "x", text: "y" }),
    ).toMatchObject({ failed: true });
    expect(saved).toEqual([]);
  });

  it("is suggest a to-do, and it isn't told that it was added", async () => {
    const { port, saved } = await start();
    const r = await use(await connect(port, KEY), "suggest_todo", {
      text: " buy oat milk ",
    });
    expect(r.failed).toBe(false);
    expect(r.text).toMatch(/waiting .* to accept it/);
    expect(saved).toEqual([["Claude Duet", "buy oat milk"]]);
  });

  it("is draft a prompt for a project that exists", async () => {
    const { port, saved } = await startForDot();
    const client = await connect(port);
    const args = { project: "recipes", text: "Fix the menu." };
    const drafted = await use(client, "draft_agent_prompt", args);
    expect(drafted.failed).toBe(false);
    expect(drafted.text).toMatch(/no agent has started/);
    expect(saved).toEqual([["Dot", "Recipes", "Fix the menu."]]);

    const wrong = { project: "Garden", text: "Water it." };
    const refused = await use(client, "draft_agent_prompt", wrong);
    expect(refused.failed).toBe(true);
    expect(refused.text).toMatch(/- Recipes/);
    expect(saved).toHaveLength(1);
  });

  it("isn't send something too long, or have it cut short", async () => {
    const { port, saved } = await start();
    const client = await connect(port, KEY);
    const todo = await use(client, "suggest_todo", { text: "x".repeat(501) });
    const prompt = await use(client, "draft_agent_prompt", {
      project: "Recipes",
      text: "x".repeat(2001),
    });
    for (const r of [todo, prompt]) {
      expect(r.failed).toBe(true);
      expect(r.text).toMatch(/too long/);
    }
    expect((await use(client, "suggest_todo", { text: "  " })).failed).toBe(
      true,
    );
    expect(saved).toEqual([]);
  });

  it("isn't pass itself off as another one", async () => {
    const { port, saved } = await start();
    const client = await connect(port, KEY);
    await use(client, "suggest_todo", { text: "buy milk", source: "Dot" });
    expect(saved).toEqual([["Claude Duet", "buy milk"]]);
  });

  it("doesn't need an introduction first", async () => {
    const { port } = await start();
    const r = await raw(port, { headers: withKey });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/json");
    expect(r.headers["mcp-session-id"]).toBeUndefined();
    expect(r.text).toContain("buy milk");
  });

  it("keeps apart two that ask at once", async () => {
    const { port } = await start();
    const ask = (name: string) =>
      raw(port, { headers: withKey, body: rpc("tools/call", { name }) });
    const [today, projects] = await Promise.all([
      ask("read_today"),
      ask("list_projects"),
    ]);
    expect(today.text).toContain("buy milk");
    expect(projects.text).toContain("Recipes");
  });

  it("is told when the hub is off", async () => {
    const { hub } = fakeHub();
    const off = () => Promise.reject(new Error("fetch failed"));
    const { port, log } = await start({
      hub: { ...hub, today: off, suggest: off },
    });
    const client = await connect(port, KEY);
    for (const r of [
      await use(client, "read_today"),
      await use(client, "suggest_todo", { text: "buy milk" }),
    ]) {
      expect(r.failed).toBe(true);
      expect(r.text).toMatch(/didn't answer/);
    }
    expect(log).toEqual([
      "Claude Duet: read_today, the hub didn't answer: fetch failed",
      "Claude Duet: suggest_todo, the hub didn't answer: fetch failed",
    ]);
  });
});

describe("who gets in", () => {
  it("is whoever has the key, at the public name", async () => {
    const { port } = await start();
    const headers = { ...withKey, host: PUBLIC };
    expect((await raw(port, { headers })).status).toBe(200);
  });

  it.each([
    ["no key", {}],
    ["a wrong key", { authorization: "Bearer apollo_wrong" }],
    ["the key with more after it", { authorization: `Bearer ${KEY}x` }],
    ["the key sent another way", { authorization: `Basic ${KEY}` }],
    ["only the key", { authorization: KEY }],
  ])("isn't someone with %s", async (_what, headers) => {
    const { port, log } = await start();
    const r = await raw(port, { headers });
    expect(r.status).toBe(401);
    expect(r.text).toBe("");
    // That header would send Claude looking for an OAuth server.
    expect(r.headers["www-authenticate"]).toBeUndefined();
    expect(log).toEqual(["Claude Duet: refused, no key, or the wrong one"]);
  });

  it("is nobody until a key is set", async () => {
    const { port } = await start({ guard: { key: "", publicHost: PUBLIC } });
    for (const authorization of ["", "Bearer", "Bearer ", `Bearer ${KEY}`])
      expect((await raw(port, { headers: { authorization } })).status).toBe(
        401,
      );
  });

  it("isn't a web page, or anyone using another name", async () => {
    const { port } = await start();
    for (const headers of [
      { host: "evil.example.com" },
      { host: `${PUBLIC}.evil.example.com` },
      { host: "[" },
      { origin: "https://evil.example.com" },
      { origin: "null" },
    ])
      expect(
        (await raw(port, { headers: { ...withKey, ...headers } })).status,
      ).toBe(403);
  });

  it("without a key, is only this computer", async () => {
    const { port, log, saved } = await startForDot();
    expect((await raw(port)).status).toBe(200);
    expect(
      (await raw(port, { headers: { host: `localhost:${port}` } })).status,
    ).toBe(200);
    // Even if the link, or another tunnel, were pointed here by mistake.
    const body = rpc("tools/call", {
      name: "suggest_todo",
      arguments: { text: "buy milk" },
    });
    for (const headers of [
      { host: PUBLIC },
      { host: PUBLIC, ...withKey },
      { origin: "http://127.0.0.1" },
    ])
      expect((await raw(port, { headers, body })).status).toBe(403);
    expect(saved).toEqual([]);
    expect(log).toContain("Dot: refused, not a name it answers to");
  });

  it("finds one path, for sending", async () => {
    const { port } = await start();
    for (const ask of [
      { path: "/" },
      { path: "/alexa" },
      { path: "/mcp/" },
      { path: "/MCP" },
      { path: "/api/door/todos" },
      { path: "/.well-known/oauth-protected-resource", method: "GET" },
      { method: "GET" },
      { method: "DELETE" },
      { method: "PUT" },
    ]) {
      const r = await raw(port, { ...ask, headers: withKey });
      expect([ask, r.status, r.text]).toEqual([ask, 404, ""]);
    }
  });

  it("isn't junk", async () => {
    const { port } = await start();
    const send = async (body: string, headers = {}) =>
      (await raw(port, { body, headers: { ...withKey, ...headers } })).status;
    expect(await send("not json")).toBe(400);
    expect(await send("{}")).toBe(400);
    expect(await send(" ".repeat(70_000))).toBe(413);
    expect(await send("{}", { "content-type": "text/plain" })).toBe(415);
    // Nobody without the key gets as far as having it read.
    const stranger = await raw(port, { body: " ".repeat(70_000) });
    expect(stranger.status).toBe(401);
  });
});

it("keeps what's said, and keys, out of the log", async () => {
  const { port, log } = await start();
  const client = await connect(port, KEY);
  await use(client, "read_today");
  await use(client, "suggest_todo", { text: "a private errand" });
  await use(client, "list_projects");
  const prompt = { project: "Recipes", text: "a private plan" };
  await use(client, "draft_agent_prompt", prompt);
  await use(client, "draft_agent_prompt", { ...prompt, project: "Secret" });
  await use(client, "private_tool_name");
  await raw(port, {
    headers: { authorization: "Bearer apollo_guess", host: "private.example" },
  });
  await raw(port, { headers: { authorization: "Bearer apollo_guess" } });
  await raw(port, { headers: withKey, body: "private junk" });
  expect(log).toEqual([
    "Claude Duet: read_today, done",
    "Claude Duet: suggest_todo, done",
    "Claude Duet: list_projects, done",
    "Claude Duet: draft_agent_prompt, done",
    "Claude Duet: draft_agent_prompt, refused",
    "Claude Duet: refused, not a name it answers to",
    "Claude Duet: refused, no key, or the wrong one",
    "Claude Duet: refused, 400",
  ]);
});

describe("what the front door listens on", () => {
  const config: DoorConfig = {
    hub: "http://127.0.0.1:1",
    key: "apollo_door",
    port: 0,
    skillId: "amzn1.ask.skill.example",
    account: "",
    mcp: { key: "", host: "", port: 0, tunnelPort: null },
  };
  const listen = (change: Partial<DoorConfig> = {}) => {
    const { hub } = fakeHub();
    return listeners(
      { ...config, ...change },
      {
        ...hub,
        add: async () => {},
        draft: async () => {},
        lights: () => Promise.reject(new Error("not asked here")),
        controlLights: () => Promise.reject(new Error("not asked here")),
      },
      async () => {},
      () => {},
    );
  };

  it("leaves Dot's out until you set its port, as it has no key", () => {
    expect(listen().map((l) => l.name)).toEqual(["Alexa", "Claude Duet"]);
    const mcp = { ...config.mcp, tunnelPort: 7412 };
    expect(listen({ mcp }).map((l) => [l.name, l.port])).toEqual([
      ["Alexa", 0],
      ["Claude Duet", 0],
      ["Dot", 7412],
    ]);
  });

  it("leaves Alexa's out if you don't use it", () => {
    expect(listen({ skillId: null }).map((l) => l.name)).toEqual([
      "Claude Duet",
    ]);
  });

  it("gives each one only its own path", async () => {
    const mcp = { ...config.mcp, key: KEY, tunnelPort: 0 };
    const status: Record<string, number[]> = {};
    for (const { name, app } of listen({ mcp })) {
      const port = await open(app);
      status[name] = [
        (await raw(port, { path: "/alexa" })).status,
        (await raw(port, { path: "/mcp" })).status,
      ];
    }
    expect(status).toEqual({
      Alexa: [403, 404],
      "Claude Duet": [404, 401],
      Dot: [404, 200],
    });
  });
});
