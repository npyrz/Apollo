import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";

const port = z.number().int().min(0).max(65535);

const schema = z
  .strictObject({
    // This machine only, so the key never crosses a network.
    hub: z
      .url()
      .refine(
        (u) => ["localhost", "127.0.0.1"].includes(new URL(u).hostname),
        "The front door runs on the hub's computer. Use http://127.0.0.1:7400.",
      )
      .default("http://127.0.0.1:7400"),
    key: z
      .string()
      .startsWith("apollo_", "Run `npm run door-key` to make one."),
    port: port.default(7410),
    mcp_key: z
      .string()
      .regex(
        /^(apollo_.+)?$/,
        'Run `npm run door-key -- mcp-key` to make one, or use "" to refuse everyone.',
      )
      .default(""),
    mcp_host: z
      .string()
      .toLowerCase()
      .regex(
        /^([a-z0-9-]+(\.[a-z0-9-]+)+)?$/,
        'Use only the name, such as "apollo-link.example.ts.net".',
      )
      .default(""),
    mcp_port: port.default(7411),
    tunnel_port: port.optional(),
    alexa: z
      .strictObject({
        skill_id: z
          .string()
          .startsWith(
            "amzn1.ask.skill.",
            "Copy it from the Alexa console. If you don't use Alexa, delete the [alexa] section.",
          ),
        account: z
          .string()
          .regex(
            /^([0-9a-f]{64})?$/,
            'Use the 64-character code from the log, or "" to refuse everyone.',
          )
          .default(""),
      })
      .optional(),
  })
  // This one goes to Claude. The other opens the hub, and never leaves here.
  .refine((c) => c.mcp_key !== c.key, {
    path: ["mcp_key"],
    message:
      "It can't be the same as `key`. Run `npm run door-key -- mcp-key`.",
  });

export interface DoorConfig {
  hub: string;
  key: string;
  port: number;
  /** Null without an [alexa] section, for someone who only uses assistants. */
  skillId: string | null;
  /** SHA-256 of the one Amazon user ID to answer. Empty answers nobody. */
  account: string;
  mcp: {
    /** What Claude has to send. Empty answers nobody. */
    key: string;
    /** The link's public name, the only one it answers to from outside. */
    host: string;
    port: number;
    /** Where OpenAI's tunnel finds Dot's listener. Null means there isn't one. */
    tunnelPort: number | null;
  };
}

/** Shown to a person, without a stack trace. */
export class SetupError extends Error {}

/** Takes a path because it should run as an account that can't see ~/.apollo. */
export function loadConfig(
  file: string = join(
    process.env["APOLLO_HOME"]
      ? resolve(process.env["APOLLO_HOME"])
      : join(homedir(), ".apollo"),
    "front-door.toml",
  ),
): DoorConfig {
  let raw: unknown;
  try {
    raw = parse(readFileSync(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new SetupError(
        `There's no ${file}. Run \`npm run door-key\` on the hub's computer to make it.`,
      );
    throw new SetupError(`Can't read ${file}: ${(e as Error).message}`);
  }
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new SetupError(
      `Fix these in ${file}:\n${result.error.issues
        .map((i) => `  ${i.path.join(".") || "file"}: ${i.message}`)
        .join("\n")}`,
    );
  const c = result.data;
  return {
    hub: c.hub.replace(/\/+$/, ""),
    key: c.key,
    port: c.port,
    skillId: c.alexa?.skill_id ?? null,
    account: c.alexa?.account ?? "",
    mcp: {
      key: c.mcp_key,
      host: c.mcp_host,
      port: c.mcp_port,
      tunnelPort: c.tunnel_port ?? null,
    },
  };
}
