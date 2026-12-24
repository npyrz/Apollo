import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vitest";
import { HubClient } from "./hub.js";

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

async function client(answer: RequestListener, ms?: number) {
  server = createServer(answer);
  await new Promise<void>((ok) => server?.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as AddressInfo;
  return new HubClient(`http://127.0.0.1:${port}`, "apollo_example", ms);
}

it("sends its key and reads the list", async () => {
  let key: string | undefined;
  const hub = await client((request, response) => {
    key = request.headers.authorization;
    response.end('{"today":["buy milk"]}');
  });
  expect(await hub.today()).toEqual(["buy milk"]);
  expect(key).toBe("Bearer apollo_example");
});

it("sends a draft with its project, and a suggestion with its source", async () => {
  let got = "";
  const hub = await client(async (request, response) => {
    got = `${request.method} ${request.url} `;
    for await (const chunk of request) got += chunk;
    response.end("{}");
  });
  await hub.draft("1", "Recipes", "fix the menu");
  expect(got).toBe(
    'POST /api/door/drafts {"id":"1","project":"Recipes","text":"fix the menu"}',
  );
  await hub.draft("1", "Recipes", "fix the menu", "Dot");
  expect(got).toBe(
    'POST /api/door/drafts {"id":"1","project":"Recipes","text":"fix the menu","source":"Dot"}',
  );
  await hub.suggest("buy milk", "Claude Duet");
  expect(got).toBe(
    'POST /api/door/suggestions {"text":"buy milk","source":"Claude Duet"}',
  );
});

it("reads and changes the lights with no ids in the reply", async () => {
  const seen: string[] = [];
  const body = JSON.stringify({
    configured: true,
    provider: "tuya",
    on: true,
    color: "blue",
    brightness: 60,
    mode: "colour",
    publicAccess: true,
    problem: null,
  });
  const hub = await client(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    seen.push(`${request.method} ${request.url} ${text}`);
    response.end(body);
  });
  expect((await hub.lights()).color).toBe("blue");
  expect((await hub.controlLights({ color: "blue" })).brightness).toBe(60);
  expect(seen).toEqual([
    "GET /api/door/lights ",
    'POST /api/door/lights/control {"color":"blue"}',
  ]);
});

it("gives up well before Alexa does", async () => {
  const hub = await client(() => {}, 50);
  await expect(hub.today()).rejects.toThrow();
});

it("doesn't take its key to another address", async () => {
  const hub = await client((_request, response) => {
    response.writeHead(302, { location: "http://127.0.0.1:1/" }).end();
  });
  await expect(hub.add("1", "milk")).rejects.toThrow();
});

it("fails when the hub refuses", async () => {
  const hub = await client((_request, response) => {
    response.writeHead(401).end("{}");
  });
  await expect(hub.today()).rejects.toThrow("the hub answered 401");
});
