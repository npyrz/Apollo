import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";

export const DEFAULT_PORT = 7400;

const dashboard = z.strictObject({
  relay: z
    .strictObject({
      origin: z.url({ protocol: /^https?$/ }).refine((text) => {
        const url = URL.parse(text);
        return (
          url !== null &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          url.pathname === "/"
        );
      }, "Use the base address of the CleanYourRoku relay."),
      key: z
        .string()
        .regex(/^[a-f0-9]{48}$/, "Use the relay's 48-character hex token."),
    })
    .optional(),
  location: z
    .strictObject({
      city: z.string().trim().min(1).max(80),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      unit: z.enum(["F", "C"]).default("F"),
    })
    .optional(),
});

/**
 * Lights. The default provider is Tuya, with the same settings (and the same
 * variable names) as discord-lights. Everything here is optional, and the
 * environment wins over this file — see lights.ts for the order.
 */
const lights = z.strictObject({
  /** "tuya" (the default), "command" for a program of your own, or a name. */
  provider: z.string().trim().min(1).max(40).default("tuya"),
  /** A .env to read TUYA_* values from, such as a discord-lights .env. */
  env_file: z.string().min(1).optional(),
  /** Read and write the shared {"public_access": …} lock here, if at all. */
  state_file: z.string().min(1).optional(),
  region: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]+(?:-[a-z]+)?$/, "Use a Tuya region such as us, eu or cn.")
    .default("us"),
  client_id: z.string().trim().max(200).optional(),
  client_secret: z.string().trim().max(500).optional(),
  device_id: z.string().trim().max(200).optional(),
  /** For provider = "command": the program to run. It gets JSON on stdin. */
  command: z.string().trim().min(1).max(500).optional(),
  /** Fixed arguments for that program. Never from a request. */
  args: z.array(z.string().max(500)).max(20).default([]),
});

const schema = z.strictObject({
  hub: z
    .strictObject({
      port: z.number().int().min(0).max(65535).default(DEFAULT_PORT),
      addresses: z
        .array(
          z
            .string()
            .regex(
              /^[a-z0-9.-]+(?::\d+)?$/i,
              'Use a bare name such as "laptop.example.ts.net", without https://.',
            ),
        )
        .default([]),
    })
    .prefault({}),
  wiki: z.strictObject({ folder: z.string().min(1).optional() }).prefault({}),
  dashboard: dashboard.prefault({}),
  lights: lights.prefault({}),
});

export interface Config {
  home: string;
  port: number;
  /** Names besides localhost that this hub answers to. Lower case. */
  addresses: string[];
  wikiFolder: string;
  dashboard: z.output<typeof dashboard>;
  lights: z.output<typeof lights> & {
    /** As loaded: env_file and state_file already made absolute. */
    envFile?: string | undefined;
    stateFile?: string | undefined;
  };
}

/** Shown to a person, without a stack trace. */
export class SetupError extends Error {}

const SAMPLE = `# Settings for Apollo. Restart the hub after a change.

[hub]
port = ${DEFAULT_PORT}

# The hub listens only on this machine. To reach it from your phone, put a
# private network in front of it and add the name it gives you here.
# addresses = ["laptop.example.ts.net"]

[wiki]
# Where your notes live. The default is the wiki folder next to this file.
# folder = "~/notes/wiki"

# Lights are off until you fill these in. The default provider talks to a
# Tuya (Smart Life) strip. The same names work in your environment or in a
# .env file; the environment wins. See docs/lights.md in the Apollo repo.
# [lights]
# provider = "tuya"
# env_file = "/home/you/discord-lights/.env"
# region = "us"
# client_id = ""
# client_secret = ""
# device_id = ""
# To use a program of your own instead: provider = "command", command = "/path/to/program".
`;

/** Your data lives here, never in the repo. Tests point APOLLO_HOME elsewhere. */
export function apolloHome(env: NodeJS.ProcessEnv = process.env): string {
  return env["APOLLO_HOME"]
    ? resolve(env["APOLLO_HOME"])
    : join(homedir(), ".apollo");
}

/** Reads config.toml, writing a commented one on the first run. */
export function loadConfig(home: string = apolloHome()): Config {
  // 0o700: other accounts on the machine have no business in here. Windows
  // ignores it, and already keeps your user folder to you.
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = join(home, "config.toml");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    writeFileSync(file, SAMPLE, { flag: "wx" });
    text = SAMPLE;
  }

  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
    throw new SetupError(`Can't read ${file}: ${(e as Error).message}`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  ${i.path.join(".") || "file"}: ${i.message}`,
    );
    throw new SetupError(`Fix these in ${file}:\n${lines.join("\n")}`);
  }
  const { hub, wiki, dashboard, lights } = result.data;
  return {
    home,
    port: hub.port,
    addresses: hub.addresses.map((a) => a.toLowerCase()),
    wikiFolder: wiki.folder ? expand(wiki.folder, home) : join(home, "wiki"),
    dashboard,
    lights: {
      ...lights,
      envFile: lights.env_file
        ? expand(lights.env_file, home)
        : lights.env_file,
      stateFile: lights.state_file
        ? expand(lights.state_file, home)
        : lights.state_file,
    },
  };
}

function expand(path: string, base: string): string {
  if (/^~(?=[\\/]|$)/.test(path)) return join(homedir(), path.slice(1));
  return isAbsolute(path) ? path : resolve(base, path);
}
