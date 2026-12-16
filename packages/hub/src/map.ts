/**
 * The Map: which agent gets which kind of work.
 *
 * It's one TOML file in the wiki, so agents can read the same rules the hub
 * follows. Following it is ordinary code. Choosing an agent uses no AI.
 */
import { SLUG, type WorkMap } from "@apollo-hub/shared";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";
import { commitFile } from "./git.js";

const slug = z
  .string()
  .max(100)
  .regex(SLUG, "Use letters, digits and . : / @ + - _ only.");

const agent = z.union([
  z.strictObject({
    name: z.string().min(1).max(80),
    provider: slug,
    model: slug,
    options: z.record(slug, slug).default({}),
  }),
  z.strictObject({
    name: z.string().min(1).max(80),
    link: z.url({ protocol: /^https$/, error: "Use an https link." }),
  }),
]);

const schema = z
  .strictObject({
    agents: z.record(z.string().regex(/^[a-z0-9-]+$/), agent),
    work: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[a-z0-9-]+$/),
          name: z.string().min(1).max(80),
          note: z.string().max(200).optional(),
          agent: z.string(),
        }),
      )
      .min(1),
  })
  .superRefine((map, ctx) => {
    for (const w of map.work)
      if (!map.agents[w.agent])
        ctx.addIssue(`"${w.id}" uses "${w.agent}", which isn't in [agents].`);
    if (new Set(map.work.map((w) => w.id)).size !== map.work.length)
      ctx.addIssue("Two kinds of work have the same id.");
  });

export type StartableAgent = {
  name: string;
  provider: string;
  model: string;
  options: Record<string, string>;
};

export class MapError extends Error {}

export class RouteMap {
  constructor(private readonly folder: string) {}

  private get file(): string {
    return join(this.folder, "routes.toml");
  }

  /** For screens. A broken file is something to show, not a reason to fail. */
  async view(): Promise<WorkMap> {
    try {
      const map = await this.read();
      return {
        agents: Object.entries(map.agents).map(([id, a]) => ({
          id,
          name: a.name,
          link: "link" in a ? a.link : null,
        })),
        work: map.work.map((w) => ({ ...w, note: w.note ?? null })),
        problem: null,
      };
    } catch (e) {
      if (!(e instanceof MapError)) throw e;
      return { agents: [], work: [], problem: e.message };
    }
  }

  /** The agent that should do this kind of work, read fresh each time. */
  async agentFor(workId: string): Promise<StartableAgent> {
    const map = await this.read();
    const work = map.work.find((w) => w.id === workId);
    const found = work && map.agents[work.agent];
    if (!found) throw new MapError("That kind of work isn't in the Map.");
    if ("link" in found)
      throw new MapError(`Apollo can open ${found.name}, but can't start it.`);
    return found;
  }

  /**
   * Changes one line of the file and leaves the rest alone, so your comments
   * and spacing survive. Then it checks that the change did what was meant.
   */
  async assign(workId: string, agentId: string): Promise<string> {
    const before = await this.read();
    const work = before.work.find((w) => w.id === workId);
    const next = before.agents[agentId];
    if (!work || !next) throw new MapError("That isn't in the Map any more.");
    if (work.agent === agentId) return next.name;

    const text = await readFile(this.file, "utf8");
    const changed = replaceAgent(text, workId, agentId);
    const after = changed === undefined ? undefined : readMap(changed);
    const right =
      after?.work.find((w) => w.id === workId)?.agent === agentId &&
      after.work.every(
        (w) =>
          w.id === workId ||
          w.agent === before.work.find((b) => b.id === w.id)?.agent,
      );
    if (changed === undefined || !right)
      throw new MapError(
        "Apollo couldn't change that safely. Edit routes.toml by hand.",
      );

    const temporary = `${this.file}.new`;
    await writeFile(temporary, changed, "utf8");
    await rename(temporary, this.file);
    await commitFile(
      this.folder,
      "routes.toml",
      `${work.name} now goes to ${next.name}`,
    );
    return next.name;
  }

  private async read(): Promise<z.infer<typeof schema>> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      throw new MapError(
        "There's no routes.toml in the wiki. Copy the one from Apollo's starter wiki.",
      );
    }
    return readMap(text);
  }
}

function readMap(text: string): z.infer<typeof schema> {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
    const why = (e as Error).message.split("\n", 1)[0];
    throw new MapError(`Can't read routes.toml: ${why}`);
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.join(".");
  throw new MapError(
    `Fix routes.toml${where ? `, at ${where}` : ""}: ${issue?.message}`,
  );
}

function replaceAgent(
  text: string,
  workId: string,
  agentId: string,
): string | undefined {
  // Splitting before every table header keeps each [[work]] block whole.
  const blocks = text.split(/^(?=[ \t]*\[)/m);
  const at = blocks.findIndex(
    (b) =>
      /^[ \t]*\[\[\s*work\s*\]\]/.test(b) &&
      new RegExp(`^[ \\t]*id[ \\t]*=[ \\t]*["']${workId}["']`, "m").test(b),
  );
  const block = blocks[at];
  if (block === undefined) return undefined;
  const line = /^([ \t]*agent[ \t]*=[ \t]*)(["'])[^"'\n]*\2/m;
  if (!line.test(block)) return undefined;
  blocks[at] = block.replace(line, (_all, start) => `${start}"${agentId}"`);
  return blocks.join("");
}
