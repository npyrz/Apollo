/**
 * Everything that knows about T3 Code is in this file.
 *
 * It uses the `t3` command, checked against version 0.1.16. Its output is read
 * loosely, taking only the fields needed here, so a new field can't break it.
 * If T3 Code changes, this file and its saved samples are what to update.
 */
import {
  MAX_LAST_MESSAGE,
  SLUG,
  type Order,
  type ThreadReport,
  type ThreadStatus,
} from "@apollo-hub/shared";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Project } from "./config.js";

const LOOK_TIMEOUT_MS = 30_000;
const SEND_TIMEOUT_MS = 60_000;
/** Finished threads stay on the list this long, unless you settle them in T3. */
const RECENT_MS = 3 * 86_400_000;
const MOST_PER_PROJECT = 30;
const AT_ONCE = 3;

const STATUS: Record<string, ThreadStatus> = {
  waiting: "waiting",
  preparing: "working",
  queued: "working",
  starting: "working",
  running: "working",
  completed: "finished",
  interrupted: "stopped",
  failed: "stopped",
  cancelled: "stopped",
  // "idle" and "rolled_back" have nothing to show.
};

const AGENT_NAMES: Record<string, string> = {
  claudeAgent: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  grok: "Grok",
};

/** A UUID, or "import:claudeAgent:<uuid>" for a thread T3 Code brought in. */
export const threadId = z.string().max(200).regex(SLUG);

const listed = z.object({
  threadId,
  title: z.string().nullish(),
  link: z.string().nullish(),
  status: z.string(),
  providerInstanceId: z.string(),
  waitingForInput: z.boolean().optional(),
  settled: z.boolean().optional(),
  snoozed: z.boolean().optional(),
  updatedAt: z.iso.datetime(),
});

const shown = z.object({
  thread: z.object({
    pendingQuestionRequestIds: z.array(z.string()).optional(),
  }),
  messages: z.array(z.object({ role: z.string(), text: z.string().nullish() })),
});

export interface Look {
  /** Null when T3 Code couldn't be reached at all. */
  threads: ThreadReport[] | null;
  problem: string | null;
}

export interface Ran {
  code: number | null;
  out: string;
  err: string;
  timedOut: boolean;
}

export type Run = (
  args: string[],
  options: { cwd?: string; input?: string; timeoutMs: number },
) => Promise<Ran>;

export class T3 {
  constructor(
    private readonly projects: readonly Project[],
    private readonly run: Run,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async look(): Promise<Look> {
    const found: ThreadReport[] = [];
    const problems: { project: string; why: string }[] = [];
    const queue = [...this.projects];
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          found.push(...(await this.lookAt(p)));
        } catch (e) {
          problems.push({ project: p.name, why: (e as Error).message });
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    const allFailed = problems.length === this.projects.length;
    const reasons = new Set(problems.map((p) => p.why));
    // With T3 Code closed every project says the same thing. Say it once.
    const text =
      allFailed && reasons.size === 1
        ? [...reasons]
        : problems.map((p) => `${p.project}: ${p.why}`).sort();
    return {
      threads: allFailed ? null : found,
      problem: text.join(" ").slice(0, 500) || null,
    };
  }

  /** Throws with a reason a person can read. Never retries. */
  async carryOut(order: Order): Promise<void> {
    if (order.kind === "start") return this.start(order);

    // `thread send` answers a question if there is one, and otherwise gives
    // the agent new work. Only the first is what was asked for.
    const waitingOn = (await this.show(order.threadId)).thread
      .pendingQuestionRequestIds;
    if (!waitingOn?.length)
      throw new Error("That question was already answered.");
    if (waitingOn.length > 1)
      throw new Error("It's asking several things. Answer them in T3 Code.");
    await this.ask(["thread", "send", order.threadId, "-", "--json"], {
      input: order.text,
      timeoutMs: SEND_TIMEOUT_MS,
    });
  }

  private async start(order: Order & { kind: "start" }): Promise<void> {
    const project = this.projects.find((p) => p.name === order.project);
    if (!project)
      throw new Error(`This computer has no project called ${order.project}.`);
    const options = Object.entries(order.options).flatMap(([id, value]) => [
      "--option",
      `${id}=${value}`,
    ]);
    await this.ask(
      [
        ...["thread", "start", ".", "-"],
        ...["--provider", order.provider, "--model", order.model],
        ...options,
        "--json",
      ],
      { cwd: project.folder, input: order.text, timeoutMs: SEND_TIMEOUT_MS },
    );
  }

  private async lookAt(project: Project): Promise<ThreadReport[]> {
    if (!existsSync(project.folder)) throw new Error("The folder is missing.");
    const out = await this.ask(["thread", "list", "--json"], {
      cwd: project.folder,
      timeoutMs: LOOK_TIMEOUT_MS,
    });
    const recent = this.now().getTime() - RECENT_MS;
    const reports: ThreadReport[] = [];
    for (const t of readList(out)) {
      const status = t.waitingForInput ? "waiting" : STATUS[t.status];
      if (!status) continue;
      const active = status === "waiting" || status === "working";
      if (!active && (t.settled || t.snoozed)) continue;
      if (!active && Date.parse(t.updatedAt) < recent) continue;
      reports.push({
        id: t.threadId,
        project: project.name,
        title: (t.title || "Untitled").slice(0, 300),
        link: t.link?.startsWith("https://") ? t.link : null,
        agent: AGENT_NAMES[t.providerInstanceId] ?? t.providerInstanceId,
        status,
        lastMessage: null,
        canReply: false,
        updatedAt: t.updatedAt,
      });
      if (reports.length === MOST_PER_PROJECT) break;
    }
    for (const r of reports) {
      if (r.status !== "waiting") continue;
      const { thread, messages } = await this.show(r.id);
      // It can also be waiting for a permission, which only T3 Code can give.
      r.canReply = thread.pendingQuestionRequestIds?.length === 1;
      r.lastMessage = lastWords(messages);
    }
    return reports;
  }

  private async show(threadId: string): Promise<z.infer<typeof shown>> {
    const args = ["thread", "show", threadId, "--messages", "3", "--json"];
    return read(shown, await this.ask(args, { timeoutMs: LOOK_TIMEOUT_MS }));
  }

  private async ask(
    args: string[],
    options: Parameters<Run>[1],
  ): Promise<string> {
    const { code, out, err, timedOut } = await this.run(args, options);
    if (timedOut)
      throw new Error(
        options.input === undefined
          ? "T3 Code took too long to answer."
          : "T3 Code didn't confirm in time. Check there before you try again.",
      );
    if (code !== 0)
      throw new Error(
        (err || out).trim().split("\n", 1)[0] ||
          `t3 stopped with code ${code}.`,
      );
    return out;
  }
}

const CONFUSED = "T3 Code sent something Apollo doesn't understand.";

function read<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Error(CONFUSED);
  }
}

/** One thread that looks odd shouldn't hide all the others. */
function readList(text: string): z.infer<typeof listed>[] {
  const all = read(z.array(z.unknown()), text);
  const good = all.flatMap((t) => listed.safeParse(t).data ?? []);
  if (all.length > 0 && good.length === 0) throw new Error(CONFUSED);
  return good;
}

function lastWords(messages: z.infer<typeof shown>["messages"]): string | null {
  const text = messages.findLast((m) => m.role === "assistant")?.text?.trim();
  if (!text) return null;
  // The end is where an agent asks.
  return text.length > MAX_LAST_MESSAGE
    ? `…${text.slice(1 - MAX_LAST_MESSAGE)}`
    : text;
}

/** Where T3 Code puts its command, if it isn't on the PATH. */
export function findT3(): string {
  const name = process.platform === "win32" ? "t3.cmd" : "t3";
  const usual = join(homedir(), ".t3", "bin", name);
  return existsSync(usual) ? usual : "t3";
}

/**
 * Runs the real command.
 *
 * On Windows `t3` is a .cmd file, so it has to go through cmd.exe, where a
 * stray & or % in an argument can become a command of its own. So nothing a
 * person typed is ever an argument: text goes in on stdin, the folder is the
 * working directory, and anything left must match a short list of characters.
 */
export function runner(command: string): Run {
  if (/["%\n]/.test(command))
    throw new Error(`Can't run a command with that path: ${command}`);
  return (args, { cwd, input, timeoutMs }) => {
    for (const a of args)
      if (
        !a
          .split("=")
          .every(
            (part) => SLUG.test(part) || /^(?:-|\.|--?[a-z-]+|\d+)$/.test(part),
          )
      )
        return Promise.reject(new Error(`Refused an unsafe argument: ${a}`));
    return new Promise((resolve, reject) => {
      const windows = process.platform === "win32";
      const shared = { cwd, windowsHide: true };
      const child = windows
        ? spawn(`"${command}" ${args.join(" ")}`, { ...shared, shell: true })
        : spawn(command, args, shared);
      let out = "";
      let err = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        // Killing cmd.exe alone would leave t3 running behind it.
        if (windows && child.pid)
          spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
            windowsHide: true,
          }).on("error", () => child.kill());
        else child.kill();
      }, timeoutMs);
      child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
      child.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
      // It may stop before reading everything. Its exit code says why.
      child.stdin.on("error", () => {});
      child.stdin.end(input ?? "");
      child.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        reject(
          e.code === "ENOENT"
            ? new Error("Can't find the t3 command. Is T3 Code installed?")
            : e,
        );
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, out, err, timedOut });
      });
    });
  };
}
