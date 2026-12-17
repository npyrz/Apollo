import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { testHub } from "./testing.js";
import { checkVm, vmAddress } from "./vms.js";

/** What vm-it v0.2.0 answers at /api/hello, with the name replaced. */
const HELLO = {
  name: "old-laptop",
  needsSetup: false,
  signedIn: false,
  time: "2026-03-10T07:00:00-08:00",
  vmit: 1,
};

async function listen(answer: RequestListener) {
  const server = createServer(answer);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    address: `http://127.0.0.1:${port}`,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

const json = (body: unknown): RequestListener => {
  return (_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(body));
  };
};

it("fills in vm-it's port, and refuses anything that isn't a bare address", () => {
  expect(vmAddress(" old-laptop ")).toBe("http://old-laptop:8420");
  expect(vmAddress("192.0.2.7:9000")).toBe("http://192.0.2.7:9000");
  expect(vmAddress("https://laptop.example.ts.net/")).toBe(
    "https://laptop.example.ts.net",
  );
  for (const bad of [
    "",
    "javascript:alert(1)",
    "javascript://x/%0aalert(1)",
    "file:///etc/passwd",
    "http://sam:secret@old-laptop",
    "http://old-laptop/admin",
    "http://old-laptop/?x=1",
  ])
    expect(vmAddress(bad), bad).toBeNull();
});

it("tells a running vm-it from a new one, another program and nothing", async () => {
  const servers = {
    up: await listen(json(HELLO)),
    setup: await listen(json({ ...HELLO, needsSetup: true })),
    other: await listen(json({ app: "something else" })),
    page: await listen((_request, response) => response.end("<h1>Hi</h1>")),
    moved: await listen((_request, response) =>
      response.writeHead(302, { location: "http://192.0.2.1/" }).end(),
    ),
  };
  const gone = await listen(json(HELLO));
  await gone.close();
  try {
    expect(await checkVm(servers.up.address)).toBe("up");
    expect(await checkVm(servers.setup.address)).toBe("setup");
    expect(await checkVm(servers.other.address)).toBe("other");
    expect(await checkVm(servers.page.address)).toBe("other");
    expect(await checkVm(servers.moved.address)).toBe("other");
    expect(await checkVm(gone.address)).toBe("off");
  } finally {
    for (const server of Object.values(servers)) await server.close();
  }
});

it("adds, lists, keeps and removes a VM, for a signed-in person only", async () => {
  const asked: (string | undefined)[] = [];
  const vmit = await listen((request, response) => {
    asked.push(
      request.url,
      request.headers.cookie,
      request.headers["authorization"],
    );
    json(HELLO)(request, response);
  });
  const t = await testHub();
  const vm = { name: "Old laptop", address: vmit.address };
  try {
    expect((await t.call("GET", "/api/vms")).status).toBe(401);
    expect((await t.call("POST", "/api/vms", vm)).status).toBe(401);
    await t.signIn();
    expect((await t.call("GET", "/api/vms")).body).toEqual([]);
    expect((await t.call("POST", "/api/vms", vm)).status).toBe(200);
    expect(
      (await t.call("POST", "/api/vms", { ...vm, name: "old LAPTOP" })).status,
    ).toBe(409);
    expect(
      (await t.call("POST", "/api/vms", { name: "x", address: "file:///x" }))
        .status,
    ).toBe(400);
    await t.restart();
    const { body } = await t.call("GET", "/api/vms");
    expect(body).toMatchObject([{ ...vm, state: "up" }]);
    await t.call("GET", "/api/vms");
    // One shared check, with none of Apollo's own sign-in in it.
    expect(asked).toEqual(["/api/hello", undefined, undefined]);
    const path = `/api/vms/${body[0].id}`;
    expect((await t.call("DELETE", path)).status).toBe(200);
    expect((await t.call("DELETE", path)).status).toBe(404);
    expect((await t.call("GET", "/api/vms")).body).toEqual([]);
  } finally {
    await t.remove();
    await vmit.close();
  }
});
