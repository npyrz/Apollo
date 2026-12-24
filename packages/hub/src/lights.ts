/**
 * Lights: change a strip's power, colour and brightness from the web app or
 * by voice, through a provider the hub talks to.
 *
 * The default provider is Tuya, ported from discord-lights
 * (https://github.com/npyrz/discord-lights) and the signing tinytuya uses:
 * `TUYA_CLIENT_ID` / `TUYA_CLIENT_SECRET` / `TUYA_DEVICE_ID` / `TUYA_REGION`
 * mean the same thing here, from the environment, a config.toml [lights]
 * section, or a .env file such as discord-lights' own. Environment wins.
 * Other strips and other people's code plug in through the "command"
 * provider at the bottom: a program that reads JSON on stdin.
 *
 * Secrets never leave this file: no state sent out carries an id or a key,
 * and errors are words, not URLs (a Tuya URL holds the device id).
 */
import {
  type LightColor,
  type LightControl,
  type LightState,
} from "@apollo-hub/shared";
import { spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Config } from "./config.js";

/** A problem a person can act on, with the HTTP status to answer with. */
export class LightsProblem extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

/** What a provider says the light is doing. No ids, no keys. */
export interface ProviderStatus {
  on: boolean | null;
  color: string | null;
  brightness: number | null;
  mode: string | null;
}

/** One way of reaching a light. Add yours beside TuyaProvider below. */
export interface LightProvider {
  readonly name: string;
  status(): Promise<ProviderStatus>;
  apply(control: LightControl): Promise<void>;
}

const EMPTY: ProviderStatus = {
  on: null,
  color: null,
  brightness: null,
  mode: null,
};

/** Named colours and their hue, from discord-lights. White is special. */
const NAMED_HUES: Record<LightColor, number | null> = {
  red: 0,
  orange: 30,
  yellow: 60,
  green: 120,
  cyan: 180,
  blue: 240,
  purple: 280,
  magenta: 300,
  pink: 330,
  white: null,
};

function nearestColor(hue: number): LightColor {
  let best: LightColor = "red";
  let gap = Infinity;
  for (const [name, h] of Object.entries(NAMED_HUES)) {
    if (h === null) continue;
    const d = Math.min(Math.abs(hue - h), 360 - Math.abs(hue - h));
    if (d < gap) {
      gap = d;
      best = name as LightColor;
    }
  }
  return best;
}

const clampPct = (n: number): number =>
  Math.min(100, Math.max(0, Math.round(n)));

/** Words only. A provider's raw error can carry a command line or a path. */
function sanitized(e: unknown): string {
  const text = (e instanceof Error ? e.message : String(e))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return text || "That didn't work.";
}

// ---------------------------------------------------------------------------
// Settings: environment first, then the .env file, then config.toml.
// ---------------------------------------------------------------------------

export interface LightsSettings {
  provider: string;
  region: string;
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  deviceId?: string | undefined;
  command?: string | undefined;
  args: string[];
  envFile?: string | undefined;
  stateFile?: string | undefined;
}

/** Reads KEY=VALUE lines. Quotes and `export` are allowed; nothing runs. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2] ?? "";
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    else value = value.split(/\s+#/)[0] ?? value;
    out[m[1] ?? ""] = value.trim();
  }
  return out;
}

function expandPath(path: string, base: string): string {
  if (/^~(?=[\\/]|$)/.test(path)) return resolve(homedir(), path.slice(1));
  return isAbsolute(path) ? path : resolve(base, path);
}

export function resolveLightsSettings(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): LightsSettings {
  const pick = (...values: (string | undefined)[]): string | undefined => {
    for (const v of values) if (v?.trim()) return v.trim();
    return undefined;
  };
  const envFile = pick(env["LIGHTS_ENV_FILE"]) ?? config.lights.envFile;
  let file: Record<string, string> = {};
  if (envFile) {
    try {
      file = parseEnvFile(readFileSync(envFile, "utf8"));
    } catch {
      // A missing file just means "no file settings". Tuya below will say
      // what's missing, which is the useful message either way.
    }
  }
  let args = [...config.lights.args];
  const envArgs = pick(env["LIGHTS_ARGS"]);
  if (envArgs) {
    try {
      const parsed: unknown = JSON.parse(envArgs);
      if (Array.isArray(parsed) && parsed.every((a) => typeof a === "string"))
        args = parsed;
    } catch {
      // Keep the config ones.
    }
  }
  const stateFileRaw =
    pick(env["LIGHTS_STATE_FILE"]) ?? config.lights.stateFile;
  return {
    provider: (
      pick(env["LIGHTS_PROVIDER"], file["LIGHTS_PROVIDER"]) ??
      config.lights.provider
    ).toLowerCase(),
    region: (
      pick(env["TUYA_REGION"], file["TUYA_REGION"]) ?? config.lights.region
    ).toLowerCase(),
    clientId: pick(
      env["TUYA_CLIENT_ID"],
      file["TUYA_CLIENT_ID"],
      config.lights.client_id,
    ),
    clientSecret: pick(
      env["TUYA_CLIENT_SECRET"],
      file["TUYA_CLIENT_SECRET"],
      config.lights.client_secret,
    ),
    deviceId: pick(
      env["TUYA_DEVICE_ID"],
      file["TUYA_DEVICE_ID"],
      config.lights.device_id,
    ),
    command: pick(
      env["LIGHTS_COMMAND"],
      file["LIGHTS_COMMAND"],
      config.lights.command,
    ),
    args,
    envFile,
    stateFile: stateFileRaw ? expandPath(stateFileRaw, config.home) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Tuya, the default provider. Capability detection and the colour rules are
// discord-lights'; the signing is tinytuya Cloud's, written out in fetch.
// ---------------------------------------------------------------------------

/** Where each region answers, as tinytuya knows them. us is the default. */
const TUYA_HOSTS: Record<string, string> = {
  us: "openapi.tuyaus.com",
  az: "openapi.tuyaus.com",
  "us-e": "openapi-ueaz.tuyaus.com",
  ue: "openapi-ueaz.tuyaus.com",
  eu: "openapi.tuyaeu.com",
  "eu-w": "openapi-weaz.tuyaeu.com",
  we: "openapi-weaz.tuyaeu.com",
  cn: "openapi.tuyacn.com",
  in: "openapi.tuyain.com",
  sg: "openapi-sg.iotbing.com",
};

interface Caps {
  powerCode: string;
  brightCode: string | null;
  brightMin: number;
  brightMax: number;
  colourCode: string | null;
  sMax: number;
  vMax: number;
  hasWorkMode: boolean;
}

type Json = Record<string, unknown>;

export class TuyaProvider implements LightProvider {
  readonly name = "tuya";
  private token: string | null = null;
  private tokenUntil = 0;
  private capsPromise: Promise<Caps> | null = null;

  constructor(
    private readonly settings: {
      clientId: string;
      clientSecret: string;
      deviceId: string;
      region: string;
    },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private get host(): string {
    const host = TUYA_HOSTS[this.settings.region];
    if (!host)
      throw new LightsProblem(
        `Unknown Tuya region "${this.settings.region}". Use us, eu, cn, in or sg.`,
        409,
      );
    return host;
  }

  /** tinytuya's signature, so Tuya accepts it: see the header of this file. */
  private sign(
    method: string,
    path: string,
    body: string,
    token: string | null,
    t: number,
  ): string {
    const sha = createHash("sha256").update(body).digest("hex");
    const headers = method === "POST" ? "Content-type:application/json\n" : "";
    const payload =
      this.settings.clientId +
      (token ?? "") +
      String(t) +
      `${method}\n${sha}\n${headers}\n${path}`;
    return createHmac("sha256", this.settings.clientSecret)
      .update(payload)
      .digest("hex")
      .toUpperCase();
  }

  private async call(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    retried = false,
  ): Promise<Json> {
    if (!this.token && !path.startsWith("/v1.0/token")) await this.getToken();
    const t = this.now();
    const text = body === undefined ? "" : JSON.stringify(body);
    const headers: Record<string, string> = {
      client_id: this.settings.clientId,
      sign: this.sign(method, path, text, this.token, t),
      t: String(t),
      sign_method: "HMAC-SHA256",
      mode: "cors",
    };
    if (this.token) headers["access_token"] = this.token;
    if (method === "POST") {
      headers["Content-type"] = "application/json";
      headers["Signature-Headers"] = "Content-type";
    }
    let response: Response;
    try {
      response = await this.fetchFn(`https://${this.host}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: text }),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new LightsProblem("Couldn't reach Tuya. Is the hub online?");
    }
    const data = (await response.json().catch(() => null)) as Json | null;
    if (!data || typeof data !== "object")
      throw new LightsProblem("Tuya answered, but not in words Apollo knows.");
    const msg = typeof data["msg"] === "string" ? data["msg"] : "";
    if (data["success"] === false) {
      // An expired token is routine, not a failure: get a fresh one, once.
      if (/token invalid/i.test(msg) && !retried && this.token) {
        this.token = null;
        this.tokenUntil = 0;
        await this.getToken();
        return this.call(method, path, body, true);
      }
      throw new LightsProblem(
        `Tuya refused that${msg ? `: ${msg.slice(0, 160)}` : "."}`,
      );
    }
    return data;
  }

  private async getToken(): Promise<void> {
    if (this.token && this.now() < this.tokenUntil) return;
    const data = await this.call(
      "GET",
      "/v1.0/token?grant_type=1",
      undefined,
    ).catch((e: unknown) => {
      throw new LightsProblem(
        `Couldn't sign in to Tuya. Check the client id and secret. (${sanitized(e)})`,
      );
    });
    const result = data["result"] as Json | undefined;
    const token = result?.["access_token"];
    if (typeof token !== "string" || !token)
      throw new LightsProblem(
        "Tuya didn't hand over a token. Check the client id and secret.",
      );
    this.token = token;
    const expire = Number(result?.["expire_time"] ?? 0);
    this.tokenUntil = expire > 0 ? this.now() + expire * 1000 - 60_000 : 0;
  }

  private async send(commands: Json[]): Promise<void> {
    try {
      await this.call(
        "POST",
        `/v1.0/iot-03/devices/${this.settings.deviceId}/commands`,
        { commands },
      );
    } catch (e) {
      const codes = commands.map((c) => String(c["code"])).join(", ");
      throw new LightsProblem(`${sanitized(e)} Codes tried: ${codes}.`);
    }
  }

  private async statusMap(): Promise<Record<string, unknown>> {
    const data = await this.call(
      "GET",
      `/v1.0/devices/${this.settings.deviceId}/status`,
      undefined,
    );
    const result = data["result"];
    const map: Record<string, unknown> = {};
    if (Array.isArray(result))
      for (const item of result)
        if (item && typeof item === "object") {
          const row = item as Json;
          if (typeof row["code"] === "string") map[row["code"]] = row["value"];
        }
    return map;
  }

  /** Which codes this strip uses. Asked once, then remembered. */
  private caps(): Promise<Caps> {
    this.capsPromise ??= (async () => {
      const caps: Caps = {
        powerCode: "switch_led",
        brightCode: "bright_value_v2",
        brightMin: 10,
        brightMax: 1000,
        colourCode: "colour_data_v2",
        sMax: 1000,
        vMax: 1000,
        hasWorkMode: true,
      };
      try {
        const data = await this.call(
          "GET",
          `/v1.0/devices/${this.settings.deviceId}/functions`,
          undefined,
        );
        const funcs = extractFunctions(data);
        const byCode = new Map<string, Json>();
        for (const f of funcs) {
          const code = f["code"];
          if (typeof code === "string") byCode.set(code, f);
        }
        // Only override the defaults when the strip actually answered:
        // a strip that says nothing keeps the codes discord-lights uses.
        if (byCode.size === 0) return caps;
        for (const c of ["switch_led", "switch", "led_switch"])
          if (byCode.has(c)) {
            caps.powerCode = c;
            break;
          }
        caps.brightCode = null;
        for (const c of ["bright_value_v2", "bright_value"]) {
          const f = byCode.get(c);
          if (!f) continue;
          const values = parseValues(f);
          caps.brightCode = c;
          caps.brightMin = Number(values["min"] ?? 10);
          caps.brightMax = Number(values["max"] ?? 1000);
          break;
        }
        caps.colourCode = null;
        for (const c of ["colour_data_v2", "colour_data"]) {
          const f = byCode.get(c);
          if (!f) continue;
          const values = parseValues(f);
          caps.colourCode = c;
          caps.sMax = Number(
            (values["s"] as Json | undefined)?.["max"] ?? 1000,
          );
          caps.vMax = Number(
            (values["v"] as Json | undefined)?.["max"] ?? 1000,
          );
          break;
        }
        caps.hasWorkMode = byCode.has("work_mode");
      } catch {
        // The defaults, as in discord-lights. Status will say if they're wrong.
      }
      return caps;
    })();
    return this.capsPromise;
  }

  private hsv(
    caps: Caps,
    status: Record<string, unknown>,
  ): Record<string, number> {
    const raw = caps.colourCode ? status[caps.colourCode] : undefined;
    let parsed: unknown = raw;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = {};
      }
    }
    const out: Record<string, number> = {};
    if (parsed && typeof parsed === "object")
      for (const [k, v] of Object.entries(parsed as Json))
        if (typeof v === "number") out[k] = v;
    return out;
  }

  async status(): Promise<ProviderStatus> {
    const caps = await this.caps();
    const map = await this.statusMap();
    const power = map[caps.powerCode];
    const mode = typeof map["work_mode"] === "string" ? map["work_mode"] : null;
    const hsv = this.hsv(caps, map);
    let color: string | null = null;
    if (mode === "white") color = "white";
    else if (typeof hsv["h"] === "number") color = nearestColor(hsv["h"]);
    let brightness: number | null = null;
    if (mode === "colour" && caps.colourCode && typeof hsv["v"] === "number")
      brightness = clampPct((hsv["v"] / caps.vMax) * 100);
    else if (caps.brightCode && typeof map[caps.brightCode] === "number") {
      const raw = map[caps.brightCode] as number;
      brightness =
        caps.brightMax > caps.brightMin
          ? clampPct(
              ((raw - caps.brightMin) / (caps.brightMax - caps.brightMin)) *
                100,
            )
          : null;
    }
    return {
      on: typeof power === "boolean" ? power : null,
      color,
      brightness,
      mode,
    };
  }

  async apply(control: LightControl): Promise<void> {
    const caps = await this.caps();
    if (control.power !== undefined)
      await this.send([{ code: caps.powerCode, value: control.power }]);
    if (control.color !== undefined)
      await this.send(await this.colorCommands(caps, control.color));
    if (control.brightness !== undefined) {
      // A colour asked for in the same breath wins over whatever a fresh
      // status read says: Tuya's reporting can lag a few seconds behind
      // the colour command just sent, and re-reading would resurrect the
      // old hue at the new brightness.
      const hue =
        control.color && control.color !== "white"
          ? NAMED_HUES[control.color]
          : null;
      await this.send(
        await this.brightnessCommands(caps, control.brightness, hue),
      );
    }
  }

  private async colorCommands(caps: Caps, name: LightColor): Promise<Json[]> {
    const commands: Json[] = [{ code: caps.powerCode, value: true }];
    if (name === "white") {
      if (caps.hasWorkMode)
        commands.push({ code: "work_mode", value: "white" });
      return commands;
    }
    const hue = NAMED_HUES[name];
    if (hue === null || hue === undefined)
      throw new LightsProblem(`I don't know the colour "${name}".`);
    if (!caps.colourCode)
      throw new LightsProblem(
        "This strip reports no colour code — it may be white-only.",
      );
    // Keep the present brightness when only the colour changes.
    let v = caps.vMax;
    try {
      const current = this.hsv(caps, await this.statusMap());
      if (current["v"]) v = current["v"];
    } catch {
      // Full brightness is a fine guess.
    }
    if (caps.hasWorkMode) commands.push({ code: "work_mode", value: "colour" });
    // A colour value is a JSON string, not an object.
    commands.push({
      code: caps.colourCode,
      value: JSON.stringify({ h: hue, s: caps.sMax, v }),
    });
    return commands;
  }

  private async brightnessCommands(
    caps: Caps,
    pct: number,
    hueOverride: number | null = null,
  ): Promise<Json[]> {
    const wanted = Math.min(100, Math.max(1, Math.round(pct)));
    const commands: Json[] = [{ code: caps.powerCode, value: true }];
    if (hueOverride !== null && caps.colourCode) {
      if (caps.hasWorkMode)
        commands.push({ code: "work_mode", value: "colour" });
      commands.push({
        code: caps.colourCode,
        value: JSON.stringify({
          h: hueOverride,
          s: caps.sMax,
          v: Math.round((wanted / 100) * caps.vMax),
        }),
      });
      return commands;
    }
    // In colour mode the strip ignores its brightness code: brightness is
    // the "v" inside the colour value. Adjust whichever one it listens to.
    let map: Record<string, unknown> = {};
    try {
      map = await this.statusMap();
    } catch {
      // Fall through to the brightness code.
    }
    if (map["work_mode"] === "colour" && caps.colourCode) {
      const hsv = this.hsv(caps, map);
      commands.push({
        code: caps.colourCode,
        value: JSON.stringify({
          h: Math.round(hsv["h"] ?? 0),
          s: Math.round(hsv["s"] ?? caps.sMax),
          v: Math.round((wanted / 100) * caps.vMax),
        }),
      });
    } else if (caps.brightCode) {
      commands.push({
        code: caps.brightCode,
        value: Math.round(
          caps.brightMin + (wanted / 100) * (caps.brightMax - caps.brightMin),
        ),
      });
    }
    return commands;
  }
}

function extractFunctions(data: unknown): Json[] {
  if (data && typeof data === "object") {
    const obj = data as Json;
    if (Array.isArray(obj["functions"])) return obj["functions"] as Json[];
    if ("result" in obj) return extractFunctions(obj["result"]);
  }
  return [];
}

function parseValues(func: Json): Json {
  const raw = func["values"];
  if (raw && typeof raw === "object") return raw as Json;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as Json;
    } catch {
      // Not JSON after all.
    }
  }
  return {};
}

// ---------------------------------------------------------------------------
// Your own program, the "command" provider. The hub runs it without a shell
// and speaks JSON on its stdin and stdout. See docs/lights.md for the shape.
// ---------------------------------------------------------------------------

export class CommandProvider implements LightProvider {
  constructor(
    readonly name: string,
    private readonly command: string,
    private readonly args: string[],
  ) {}

  private run(input: Json): Promise<string> {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn(this.command, this.args, {
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 10_000,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d: Buffer) => {
        if (stdout.length < 65_536) stdout += d.toString();
      });
      child.stderr.on("data", (d: Buffer) => {
        if (stderr.length < 65_536) stderr += d.toString();
      });
      child.on("error", () =>
        rejectRun(
          new LightsProblem(
            `Couldn't run "${this.command}". Check the lights command in config.toml.`,
          ),
        ),
      );
      child.on("close", (code) => {
        if (code !== 0)
          return rejectRun(
            new LightsProblem(
              `Your lights program failed${stderr.trim() ? `: ${stderr.trim().split("\n")[0]?.slice(0, 200)}` : "."}`,
            ),
          );
        resolveRun(stdout);
      });
      child.stdin.end(JSON.stringify(input));
    });
  }

  private async json(input: Json): Promise<Json> {
    const out = (await this.run(input)).trim();
    if (!out) return {};
    try {
      const parsed: unknown = JSON.parse(out);
      if (parsed && typeof parsed === "object") return parsed as Json;
      throw new Error("not an object");
    } catch {
      throw new LightsProblem(
        "Your lights program answered, but not with JSON. See docs/lights.md.",
      );
    }
  }

  async status(): Promise<ProviderStatus> {
    const data = await this.json({ action: "status" });
    const text = (v: unknown): string | null =>
      typeof v === "string" && v ? v.slice(0, 40) : null;
    const color = text(data["color"]);
    return {
      on: typeof data["on"] === "boolean" ? data["on"] : null,
      color,
      brightness:
        typeof data["brightness"] === "number"
          ? clampPct(data["brightness"])
          : null,
      mode: text(data["mode"]),
    };
  }

  async apply(control: LightControl): Promise<void> {
    const data = await this.json({ action: "control", ...control });
    if (data["ok"] === false)
      throw new LightsProblem(
        typeof data["problem"] === "string"
          ? data["problem"].slice(0, 300)
          : "Your lights program said no.",
      );
  }
}

// ---------------------------------------------------------------------------
// The service the routes use: caching, the lock, and one change at a time.
// ---------------------------------------------------------------------------

const LOCK_KEY = "lights_public_access";
const CACHE_MS = 15_000;

export class Lights {
  private cache: { at: number; status: ProviderStatus } | null = null;
  private fetching: Promise<ProviderStatus> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: DatabaseSync,
    private readonly provider: LightProvider | null,
    private readonly setupProblem: string | null,
    private readonly opts: {
      stateFile?: string | undefined;
      now?: () => number;
    } = {},
  ) {}

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  get configured(): boolean {
    return this.provider !== null;
  }

  get providerName(): string {
    return this.provider?.name ?? "tuya";
  }

  /**
   * The lock discord-lights keeps: true means anyone may use the lights.
   * With a state file it reads and writes theirs, so the Discord bot and
   * Apollo lock together. Otherwise it lives in Apollo's own settings.
   */
  publicAccess(): boolean {
    if (this.opts.stateFile) {
      try {
        const data = JSON.parse(
          readFileSync(this.opts.stateFile, "utf8"),
        ) as Json;
        return data["public_access"] !== false;
      } catch {
        return true; // As in discord-lights: open until told otherwise.
      }
    }
    const row = this.db
      .prepare("SELECT value FROM settings WHERE name = ?")
      .get(LOCK_KEY);
    return row?.["value"] !== "0";
  }

  setPublicAccess(on: boolean): void {
    if (this.opts.stateFile) {
      try {
        mkdirSync(dirname(this.opts.stateFile), { recursive: true });
        writeFileSync(
          this.opts.stateFile,
          JSON.stringify({ public_access: on }),
        );
      } catch {
        throw new LightsProblem(
          "Couldn't save the lights lock. Check the state file's folder.",
          500,
        );
      }
      return;
    }
    this.db
      .prepare("INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)")
      .run(LOCK_KEY, on ? "1" : "0");
  }

  private compose(status: ProviderStatus, problem: string | null): LightState {
    return {
      configured: this.configured,
      provider: this.providerName,
      ...status,
      publicAccess: this.publicAccess(),
      problem,
    };
  }

  async state(force = false): Promise<LightState> {
    if (!this.provider) return this.compose(EMPTY, this.setupProblem);
    if (!force && this.cache && this.now() - this.cache.at < CACHE_MS)
      return this.compose(this.cache.status, null);
    this.fetching ??= this.provider
      .status()
      .then((status) => {
        this.cache = { at: this.now(), status };
        return status;
      })
      .finally(() => {
        this.fetching = null;
      });
    try {
      return this.compose(await this.fetching, null);
    } catch (e) {
      return this.compose(this.cache?.status ?? EMPTY, sanitized(e));
    }
  }

  /**
   * Makes one change. Changes run one at a time, in the order they arrived,
   * and the answer is the light afterwards when it can be asked.
   */
  async control(control: LightControl, viaDoor = false): Promise<LightState> {
    if (
      control.power === undefined &&
      control.color === undefined &&
      control.brightness === undefined
    )
      throw new LightsProblem(
        "Say what to change: power, colour or brightness.",
        400,
      );
    if (!this.provider)
      throw new LightsProblem(
        this.setupProblem ?? "Lights aren't set up yet.",
        409,
      );
    if (viaDoor && !this.publicAccess())
      throw new LightsProblem(
        "The lights are locked. Unlock them in Apollo first.",
        403,
      );
    const run = async (): Promise<LightState> => {
      const provider = this.provider as LightProvider;
      const before = this.cache?.status ?? EMPTY;
      try {
        await provider.apply(control);
      } catch (e) {
        this.cache = null;
        throw e instanceof LightsProblem ? e : new LightsProblem(sanitized(e));
      }
      this.cache = null;
      try {
        return this.compose(await provider.status(), null);
      } catch {
        // It changed; the strip is just slow to report. Say what was asked.
        const merged: ProviderStatus = {
          ...before,
          ...(control.power !== undefined ? { on: control.power } : {}),
          ...(control.color ? { color: control.color, on: true } : {}),
          ...(control.brightness !== undefined
            ? { brightness: control.brightness, on: true }
            : {}),
        };
        this.cache = { at: this.now(), status: merged };
        return this.compose(merged, null);
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

/** Builds the service from config and the environment. See docs/lights.md. */
export function lightsFromConfig(
  config: Config,
  db: DatabaseSync,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Lights {
  const s = resolveLightsSettings(config, env);
  const opts = { stateFile: s.stateFile };
  if (s.provider === "tuya") {
    const missing = [
      !s.clientId && "TUYA_CLIENT_ID",
      !s.clientSecret && "TUYA_CLIENT_SECRET",
      !s.deviceId && "TUYA_DEVICE_ID",
    ].filter(Boolean) as string[];
    if (missing.length)
      return new Lights(
        db,
        null,
        `Lights aren't set up yet. Add ${missing.join(", ")} to your environment, a .env file or config.toml. See docs/lights.md.`,
        opts,
      );
    return new Lights(
      db,
      new TuyaProvider(
        {
          clientId: s.clientId as string,
          clientSecret: s.clientSecret as string,
          deviceId: s.deviceId as string,
          region: s.region,
        },
        fetchFn,
      ),
      null,
      opts,
    );
  }
  if (s.provider === "command") {
    if (!s.command)
      return new Lights(
        db,
        null,
        "Lights aren't set up yet. Set command (and any args) for your lights program. See docs/lights.md.",
        opts,
      );
    return new Lights(
      db,
      new CommandProvider("command", s.command, s.args),
      null,
      opts,
    );
  }
  return new Lights(
    db,
    null,
    `Unknown lights provider "${s.provider.slice(0, 40)}". Use "tuya" (the default) or "command" for your own program. See docs/lights.md.`,
    opts,
  );
}
