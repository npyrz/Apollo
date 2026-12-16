import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";

const schema = z.strictObject({
  hub: z.url().refine((u) => {
    const { protocol, hostname } = new URL(u);
    return (
      protocol === "https:" || ["localhost", "127.0.0.1"].includes(hostname)
    );
  }, "Use an https address, so the key is never sent in the open."),
  key: z.string().startsWith("apollo_", "Paste the key from the System page."),
  every: z.number().int().min(5).max(30).default(15),
  t3: z.string().min(1).optional(),
  projects: z
    .array(
      z.strictObject({
        name: z
          .string()
          .min(1)
          .max(80)
          .regex(/^[^:\n]+$/, "A name can't hold a colon."),
        folder: z.string().min(1),
      }),
    )
    .min(1, "Add at least one project.")
    .max(50),
});

export interface Project {
  name: string;
  folder: string;
}

export interface CompanionConfig {
  hub: string;
  key: string;
  /** Seconds between looks at T3 Code. */
  every: number;
  t3: string | undefined;
  projects: Project[];
  journalFolder: string;
}

/** Shown to a person, without a stack trace. */
export class SetupError extends Error {}

const SAMPLE = `# The companion. It tells your hub about the agents on this computer.
# On the hub, open System, add this computer, and paste what it shows here.

hub = "https://laptop.example.ts.net"
key = ""

# The projects to watch. Each one takes about a second to check.
[[projects]]
name = "Recipes"
folder = "~/code/recipes"
`;

export function loadConfig(
  home: string = process.env["APOLLO_HOME"]
    ? resolve(process.env["APOLLO_HOME"])
    : join(homedir(), ".apollo"),
): CompanionConfig {
  const file = join(home, "companion.toml");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    mkdirSync(home, { recursive: true, mode: 0o700 });
    // It will hold a key, so other accounts on this computer can't read it.
    writeFileSync(file, SAMPLE, { flag: "wx", mode: 0o600 });
    throw new SetupError(
      `Fill in ${file}, then run this again. The hub's System page shows what to put in it.`,
    );
  }
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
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
    every: c.every,
    t3: c.t3,
    projects: c.projects.map((p) => ({
      name: p.name,
      folder: resolve(p.folder.replace(/^~(?=[\\/]|$)/, homedir())),
    })),
    journalFolder: join(home, "companion-jobs"),
  };
}
