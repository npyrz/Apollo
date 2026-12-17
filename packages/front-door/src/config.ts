import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";

const schema = z.strictObject({
  // This machine only, so the key never crosses a network.
  hub: z
    .url()
    .refine(
      (u) => ["localhost", "127.0.0.1"].includes(new URL(u).hostname),
      "The front door runs on the hub's computer. Use http://127.0.0.1:7400.",
    )
    .default("http://127.0.0.1:7400"),
  key: z.string().startsWith("apollo_", "Run `npm run door-key` to make one."),
  port: z.number().int().min(0).max(65535).default(7410),
  alexa: z.strictObject({
    skill_id: z
      .string()
      .startsWith("amzn1.ask.skill.", "Copy it from the Alexa console."),
    account: z
      .string()
      .regex(
        /^([0-9a-f]{64})?$/,
        'Use the 64-character code from the log, or "" to refuse everyone.',
      )
      .default(""),
  }),
});

export interface DoorConfig {
  hub: string;
  key: string;
  port: number;
  skillId: string;
  /** SHA-256 of the one Amazon user ID to answer. Empty answers nobody. */
  account: string;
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
    skillId: c.alexa.skill_id,
    account: c.alexa.account,
  };
}
