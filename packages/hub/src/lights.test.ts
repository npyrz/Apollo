import { createHash, createHmac } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LightControl } from "@apollo-hub/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { Door } from "./door.js";
import {
  CommandProvider,
  Lights,
  LightsProblem,
  parseEnvFile,
  resolveLightsSettings,
  TuyaProvider,
  type LightProvider,
  type ProviderStatus,
} from "./lights.js";
import { testHub, type TestHub } from "./testing.js";

const SECRET = "test-secret-that-must-not-leak";
const DEVICE = "test-device-id-that-must-not-leak";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeTuya(caps: "v2" | "legacy" | "none") {
  const calls: Call[] = [];
  const legacy = caps === "legacy";
  const statusResult = legacy
    ? [
        { code: "switch", value: true },
        { code: "work_mode", value: "white" },
        { code: "bright_value", value: 132 },
      ]
    : [
        { code: "switch_led", value: true },
        { code: "work_mode", value: "colour" },
        {
          code: "colour_data_v2",
          value: JSON.stringify({ h: 238, s: 999, v: 500 }),
        },
        { code: "bright_value_v2", value: 505 },
      ];
  const functions = legacy
    ? {
        switch: {},
        bright_value: { values: { min: 10, max: 255 } },
        colour_data: {
          values: { h: { max: 360 }, s: { max: 255 }, v: { max: 255 } },
        },
        work_mode: {},
      }
    : {
        switch_led: {},
        bright_value_v2: { values: { min: 10, max: 1000 } },
        colour_data_v2: {
          values: { h: { max: 360 }, s: { max: 1000 }, v: { max: 1000 } },
        },
        work_mode: {},
      };
  const fetchFn = (async (url: unknown, init?: RequestInit) => {
    const text = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      url: text,
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body,
    });
    const reply = (data: unknown) =>
      new Response(JSON.stringify(data), {
        headers: { "content-type": "application/json" },
      });
    if (text.includes("/v1.0/token"))
      return reply({
        success: true,
        result: { access_token: "tok123", expire_time: 7200 },
      });
    if (text.endsWith("/functions"))
      return reply({
        success: true,
        result: {
          functions:
            caps === "none"
              ? []
              : Object.entries(functions).map(([code, extra]) => ({
                  code,
                  ...extra,
                })),
        },
      });
    if (text.endsWith("/status"))
      return reply({ success: true, result: statusResult });
    if (text.endsWith("/commands")) return reply({ success: true, result: {} });
    throw new Error(`unexpected ${text}`);
  }) as typeof fetch;
  return { calls, fetchFn };
}

function tuya(caps: "v2" | "legacy" | "none" = "v2") {
  const fake = fakeTuya(caps);
  const provider = new TuyaProvider(
    {
      clientId: "test-client",
      clientSecret: SECRET,
      deviceId: DEVICE,
      region: "us",
    },
    fake.fetchFn,
    () => 1_700_000_000_000,
  );
  return { ...fake, provider };
}

const commandsOf = (calls: Call[]) =>
  calls.filter((c) => c.url.endsWith("/commands")).map((c) => c.body);

describe("settings", () => {
  it("reads a .env file the way discord-lights writes one", () => {
    expect(
      parseEnvFile(
        [
          "# a comment",
          "TUYA_REGION=eu",
          'export TUYA_CLIENT_SECRET="with quotes"',
          "EMPTY=",
          "SPACED = value # trailing note",
        ].join("\n"),
      ),
    ).toEqual({
      TUYA_REGION: "eu",
      TUYA_CLIENT_SECRET: "with quotes",
      EMPTY: "",
      SPACED: "value",
    });
  });

  it("prefers the environment, then the .env file, then config.toml", () => {
    const home = mkdtempSync(join(tmpdir(), "apollo-lights-"));
    try {
      const envFile = join(home, "discord-lights.env");
      writeFileSync(
        envFile,
        "TUYA_CLIENT_ID=file-id\nTUYA_REGION=eu\nTUYA_DEVICE_ID=file-device\n",
      );
      const config = loadConfig(home);
      config.lights = {
        ...config.lights,
        client_id: "config-id",
        region: "cn",
        envFile,
      };
      const fromFile = resolveLightsSettings(config, {});
      expect(fromFile.clientId).toBe("file-id");
      expect(fromFile.region).toBe("eu");
      const fromEnv = resolveLightsSettings(config, {
        TUYA_CLIENT_ID: "env-id",
      });
      expect(fromEnv.clientId).toBe("env-id");
      expect(fromEnv.deviceId).toBe("file-device");
      const fromConfig = resolveLightsSettings(
        { ...config, lights: { ...config.lights, envFile: undefined } },
        {},
      );
      expect(fromConfig.clientId).toBe("config-id");
      expect(fromConfig.region).toBe("cn");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe("the Tuya provider", () => {
  it("reads status in words, working out the nearest colour", async () => {
    const { provider } = tuya();
    await expect(provider.status()).resolves.toEqual({
      on: true,
      color: "blue",
      brightness: 50,
      mode: "colour",
    });
  });

  it("signs the way tinytuya does, token first and commands after", async () => {
    const { provider, calls } = tuya();
    await provider.apply({ power: false });
    const t = 1_700_000_000_000;
    const sha = (s: string) => createHash("sha256").update(s).digest("hex");
    const tokenCall = calls.find((c) => c.url.includes("/token")) as Call;
    const expectedToken = createHmac("sha256", SECRET)
      .update(`test-client${t}GET\n${sha("")}\n\n/v1.0/token?grant_type=1`)
      .digest("hex")
      .toUpperCase();
    expect(tokenCall.headers["sign"]).toBe(expectedToken);
    expect(tokenCall.headers["client_id"]).toBe("test-client");

    const sent = calls.find((c) => c.url.endsWith("/commands")) as Call;
    const body = JSON.stringify(sent.body);
    const expectedPost = createHmac("sha256", SECRET)
      .update(
        `test-clienttok123${t}POST\n${sha(body)}\nContent-type:application/json\n\n${new URL(sent.url).pathname}`,
      )
      .digest("hex")
      .toUpperCase();
    expect(sent.headers["sign"]).toBe(expectedPost);
    expect(sent.headers["access_token"]).toBe("tok123");
    expect(sent.url).toContain("openapi.tuyaus.com");
    expect(commandsOf(calls)).toEqual([
      { commands: [{ code: "switch_led", value: false }] },
    ]);
  });

  it("sets colour keeping the brightness, and white through work_mode", async () => {
    const { provider, calls } = tuya();
    await provider.apply({ color: "purple" });
    await provider.apply({ color: "white" });
    expect(commandsOf(calls)).toEqual([
      {
        commands: [
          { code: "switch_led", value: true },
          { code: "work_mode", value: "colour" },
          {
            code: "colour_data_v2",
            value: JSON.stringify({ h: 280, s: 1000, v: 500 }),
          },
        ],
      },
      {
        commands: [
          { code: "switch_led", value: true },
          { code: "work_mode", value: "white" },
        ],
      },
    ]);
  });

  it("sets brightness through the colour value in colour mode", async () => {
    const { provider, calls } = tuya();
    await provider.apply({ brightness: 25 });
    expect(commandsOf(calls)).toEqual([
      {
        commands: [
          { code: "switch_led", value: true },
          {
            code: "colour_data_v2",
            value: JSON.stringify({ h: 238, s: 999, v: 250 }),
          },
        ],
      },
    ]);
  });

  it("keeps a colour asked for alongside brightness, even if status lags", async () => {
    // The fake strip always reports its old hue (238), the way Tuya does
    // for a few seconds after a change. The brightness step must use the
    // blue that was asked for, not the hue it re-reads.
    const { provider, calls } = tuya();
    await provider.apply({ color: "blue", brightness: 75 });
    expect(commandsOf(calls)).toEqual([
      {
        commands: [
          { code: "switch_led", value: true },
          { code: "work_mode", value: "colour" },
          {
            code: "colour_data_v2",
            value: JSON.stringify({ h: 240, s: 1000, v: 500 }),
          },
        ],
      },
      {
        commands: [
          { code: "switch_led", value: true },
          { code: "work_mode", value: "colour" },
          {
            code: "colour_data_v2",
            value: JSON.stringify({ h: 240, s: 1000, v: 750 }),
          },
        ],
      },
    ]);
  });

  it("finds the older codes on a strip that uses them", async () => {
    const { provider, calls } = tuya("legacy");
    await expect(provider.status()).resolves.toEqual({
      on: true,
      color: "white",
      brightness: 50,
      mode: "white",
    });
    await provider.apply({ brightness: 100 });
    expect(commandsOf(calls)).toEqual([
      {
        commands: [
          { code: "switch", value: true },
          { code: "bright_value", value: 255 },
        ],
      },
    ]);
  });

  it("keeps the discord-lights defaults when the strip says nothing", async () => {
    const { provider, calls } = tuya("none");
    await provider.apply({ power: true });
    expect(commandsOf(calls)).toEqual([
      { commands: [{ code: "switch_led", value: true }] },
    ]);
  });

  it("says what's wrong without leaking the secret or the device id", async () => {
    const failing = (async () =>
      new Response(
        JSON.stringify({ success: false, msg: "invalid client secret" }),
        { headers: { "content-type": "application/json" } },
      )) as typeof fetch;
    const provider = new TuyaProvider(
      {
        clientId: "test-client",
        clientSecret: SECRET,
        deviceId: DEVICE,
        region: "us",
      },
      failing,
    );
    const error = await provider.status().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LightsProblem);
    expect((error as Error).message).toMatch(/sign in to Tuya/);
    expect((error as Error).message).not.toContain(SECRET);
    expect((error as Error).message).not.toContain(DEVICE);
  });
});

function fakeProvider(): LightProvider & {
  applied: LightControl[];
  current: ProviderStatus;
  calls: number;
} {
  const fake = {
    name: "fake",
    applied: [] as LightControl[],
    current: {
      on: false,
      color: null,
      brightness: null,
      mode: null,
    } as ProviderStatus,
    calls: 0,
    async status() {
      fake.calls++;
      return { ...fake.current };
    },
    async apply(control: LightControl) {
      fake.applied.push(control);
      if (control.power !== undefined) fake.current.on = control.power;
      if (control.color) {
        fake.current.color = control.color;
        fake.current.on = true;
      }
      if (control.brightness !== undefined) {
        fake.current.brightness = control.brightness;
        fake.current.on = true;
      }
    },
  };
  return fake;
}

describe("the lights service", () => {
  it("keeps the lock in its own settings and obeys it by voice", async () => {
    const db = openDb(":memory:");
    const provider = fakeProvider();
    const lights = new Lights(db, provider, null);
    expect((await lights.state()).publicAccess).toBe(true);
    lights.setPublicAccess(false);
    // A new service over the same database still sees the lock.
    const again = new Lights(db, provider, null);
    expect(again.publicAccess()).toBe(false);
    await expect(again.control({ power: true }, true)).rejects.toMatchObject({
      status: 403,
    });
    expect(provider.applied).toEqual([]);
    // Signed in here, the lights still answer.
    await again.control({ power: true });
    expect(provider.applied).toEqual([{ power: true }]);
    db.close();
  });

  it("shares the lock through a state file, as discord-lights does", () => {
    const home = mkdtempSync(join(tmpdir(), "apollo-lights-"));
    const db = openDb(":memory:");
    try {
      const file = join(home, "state.json");
      writeFileSync(file, '{"public_access": false}');
      const lights = new Lights(db, fakeProvider(), null, {
        stateFile: file,
      });
      expect(lights.publicAccess()).toBe(false);
      lights.setPublicAccess(true);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
        public_access: true,
      });
    } finally {
      db.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("asks the strip once, then remembers for a little while", async () => {
    const db = openDb(":memory:");
    const provider = fakeProvider();
    let now = 0;
    const lights = new Lights(db, provider, null, { now: () => now });
    await lights.state();
    await lights.state();
    expect(provider.calls).toBe(1);
    now = 16_000;
    await lights.state();
    expect(provider.calls).toBe(2);
    db.close();
  });

  it("is honest when nothing is set up", async () => {
    const db = openDb(":memory:");
    const lights = new Lights(db, null, "Add TUYA_CLIENT_ID first.");
    const state = await lights.state();
    expect(state.configured).toBe(false);
    expect(state.problem).toBe("Add TUYA_CLIENT_ID first.");
    await expect(lights.control({ power: true })).rejects.toMatchObject({
      status: 409,
    });
    db.close();
  });
});

describe("your own program as a provider", () => {
  const home = mkdtempSync(join(tmpdir(), "apollo-lights-"));
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  function program(body: string): string {
    mkdirSync(home, { recursive: true });
    const file = join(home, `lights-${Math.random()}.mjs`);
    writeFileSync(file, body);
    return file;
  }

  it("speaks JSON on stdin and stdout, with no shell", async () => {
    const file = program(`
      let s = "";
      process.stdin.on("data", (d) => (s += d));
      process.stdin.on("end", () => {
        const input = JSON.parse(s);
        if (input.action === "status")
          console.log(JSON.stringify({ on: true, color: "blue", brightness: 40, mode: "colour" }));
        else console.log(JSON.stringify({ ok: true, echo: input }));
      });
    `);
    const provider = new CommandProvider("mine", process.execPath, [file]);
    await expect(provider.status()).resolves.toMatchObject({
      on: true,
      brightness: 40,
    });
    await expect(provider.apply({ color: "pink" })).resolves.toBeUndefined();
  });

  it("reports a failing program in words", async () => {
    const file = program(`console.error("no strip found"); process.exit(3);`);
    const provider = new CommandProvider("mine", process.execPath, [file]);
    await expect(provider.status()).rejects.toThrow(/no strip found/);
  });
});

describe("lights over HTTP", () => {
  let t: TestHub;
  const provider = fakeProvider();
  beforeEach(async () => {
    t = await testHub(
      () => {},
      (db) => new Lights(db, provider, null),
    );
  });
  afterEach(() => t.remove());

  const doorKey = (): string => {
    const file = join(t.config.home, "front-door.toml");
    const db = openDb(join(t.config.home, "apollo.db"));
    new Door(db).makeKey(file, 7400);
    db.close();
    return /^key = "(.+)"$/m.exec(readFileSync(file, "utf8"))?.[1] ?? "";
  };
  const as = (key: string) => ({ cookie: "", authorization: `Bearer ${key}` });

  it("needs a sign-in, like everything else", async () => {
    expect((await t.call("GET", "/api/lights")).status).toBe(401);
    expect(
      (await t.call("POST", "/api/lights/control", { power: true })).status,
    ).toBe(401);
  });

  it("changes the lights for a signed-in person", async () => {
    await t.signIn();
    const changed = await t.call("POST", "/api/lights/control", {
      color: "blue",
      brightness: 60,
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      configured: true,
      on: true,
      color: "blue",
      brightness: 60,
    });
    expect(provider.applied).toContainEqual({ color: "blue", brightness: 60 });
    expect((await t.call("GET", "/api/lights")).body.color).toBe("blue");
  });

  it("refuses a change that asks for nothing, or for nonsense", async () => {
    await t.signIn();
    expect((await t.call("POST", "/api/lights/control", {})).status).toBe(400);
    expect(
      (await t.call("POST", "/api/lights/control", { color: "chartreuse" }))
        .status,
    ).toBe(400);
    expect(
      (await t.call("POST", "/api/lights/control", { brightness: 0 })).status,
    ).toBe(400);
  });

  it("lets the front door change them, until they are locked", async () => {
    await t.signIn();
    const key = doorKey();
    expect(
      (await t.call("GET", "/api/door/lights", undefined, as(key))).status,
    ).toBe(200);
    const byVoice = await t.call(
      "POST",
      "/api/door/lights/control",
      { power: true },
      as(key),
    );
    expect(byVoice.status).toBe(200);
    expect(byVoice.body.on).toBe(true);

    await t.call("POST", "/api/lights/access", { publicAccess: false });
    const locked = await t.call(
      "POST",
      "/api/door/lights/control",
      { power: false },
      as(key),
    );
    expect(locked.status).toBe(403);
    expect(locked.body.error).toMatch(/locked/);
    // The key still opens nothing else about lights.
    expect(
      (
        await t.call(
          "POST",
          "/api/lights/access",
          { publicAccess: true },
          as(key),
        )
      ).status,
    ).toBe(401);
  });
});
