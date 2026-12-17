/** A hub on a throwaway folder and a free port, for tests. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, type Config } from "./config.js";
import { startHub, type Hub } from "./hub.js";
import type { DatabaseSync } from "node:sqlite";
import type { Lights } from "./lights.js";

export const PASSWORD = "a long enough password";

export interface TestHub {
  hub: Hub;
  config: Config;
  clock: { time: Date };
  // `any`, so a test can read an answer without describing all of it first.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  /** Sends a signed-in request. Pass `cookie: ""` to send one that isn't. */
  call: (
    method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; body: any; headers: Headers }>;
  /* eslint-enable @typescript-eslint/no-explicit-any */
  cookie: () => string;
  signIn: () => Promise<void>;
  restart: () => Promise<void>;
  remove: () => Promise<void>;
}

export async function testHub(
  change: (config: Config) => void = () => {},
  lights?: (db: DatabaseSync) => Lights,
): Promise<TestHub> {
  const home = mkdtempSync(join(tmpdir(), "apollo-hub-"));
  const config = { ...loadConfig(home), port: 0 };
  change(config);
  const clock = { time: new Date("2026-03-10T15:00:00Z") };
  let hub = await startHub(config, () => new Date(clock.time), lights);
  let cookie = "";

  const call: TestHub["call"] = async (method, path, body, headers = {}) => {
    const response = await fetch(
      hub.url.replace("localhost", "127.0.0.1") + path,
      {
        method,
        headers: {
          cookie,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    const text = await response.text();
    const isJson = response.headers.get("content-type")?.includes("json");
    return {
      status: response.status,
      body: isJson ? JSON.parse(text) : text,
      headers: response.headers,
    };
  };

  const keepCookie = (headers: Headers) => {
    cookie = headers.get("set-cookie")?.split(";", 1)[0] ?? cookie;
  };

  return {
    get hub() {
      return hub;
    },
    config,
    clock,
    call,
    cookie: () => cookie,
    signIn: async () => {
      const code = hub.auth.setupCode;
      const r = code
        ? await call("POST", "/api/setup", { code, password: PASSWORD })
        : await call("POST", "/api/sign-in", { password: PASSWORD });
      if (r.status !== 200) throw new Error(JSON.stringify(r.body));
      keepCookie(r.headers);
    },
    restart: async () => {
      await hub.close();
      hub = await startHub(config, () => new Date(clock.time), lights);
    },
    remove: async () => {
      await hub.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
}

/** Waits for something to become true, rather than guessing how long it takes. */
export async function until(
  check: () => boolean | Promise<boolean>,
  ms = 5000,
): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("Gave up waiting.");
    await new Promise((r) => setTimeout(r, 10));
  }
}
