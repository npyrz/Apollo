/**
 * Computers, their agent threads, and the jobs sent to them.
 *
 * The hub never reaches out to a computer. A companion running there connects
 * in, says what it sees, and collects its jobs. That way your desktop needs no
 * open port, and a job for a sleeping computer simply waits.
 *
 * A job must never run twice, since it starts or steers something that can
 * change files. The hub hands the same job over again until it hears a result,
 * and the companion keeps a record on its own disk of every job it has begun.
 */
import {
  MAX_LAST_MESSAGE,
  type CompanionReport,
  type Computer,
  type Draft,
  type Job,
  type Order,
  type OrderResult,
  type Thread,
  type ThreadReport,
} from "@apollo-hub/shared";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { bearerHash, hashToken, newKey } from "./auth.js";
import { inTransaction } from "./db.js";
import type { History } from "./history.js";
import type { StartableAgent } from "./map.js";

/** A companion reports every 15 to 30 seconds, so this is at least two missed. */
export const OFFLINE_AFTER_MS = 60_000;
const KEEP_JOBS_DAYS = 30;

/** Something the person asked for that can't be done. Shown to them as is. */
export class Refusal extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export class Agents {
  private readonly waiting = new Map<string, Set<() => void>>();
  private onlineBefore = "";

  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date,
    private readonly history: History,
    private readonly changed: () => void,
  ) {}

  // What screens show

  view(): {
    computers: Computer[];
    threads: Thread[];
    drafts: Draft[];
    jobs: Job[];
  } {
    return {
      computers: this.computers(),
      threads: this.threads(),
      drafts: this.db
        .prepare(
          "SELECT id, project, text, source AS 'from', created_at AS createdAt FROM drafts ORDER BY seq",
        )
        .all() as unknown as Draft[],
      jobs: this.db
        .prepare(
          `SELECT j.id, j.kind, j.title, j.project, c.name AS computer,
                  j.thread_id AS threadId, j.state, j.problem, j.created_at AS createdAt
           FROM jobs j JOIN computers c ON c.id = j.computer_id
           WHERE j.state IN ('queued', 'sent', 'failed') ORDER BY j.seq`,
        )
        .all() as unknown as Job[],
    };
  }

  /** Projects an agent can be asked to work in, without repeats. */
  projects(): string[] {
    return [...new Set(this.computers().flatMap((c) => c.projects))];
  }

  // Computers

  /** The key is returned once and never stored, only its hash. */
  addComputer(name: string): { id: string; key: string } {
    const taken = this.db
      .prepare("SELECT 1 FROM computers WHERE name = ? COLLATE NOCASE")
      .get(name);
    if (taken) throw new Refusal(409, `You already have one called ${name}.`);
    const id = randomUUID();
    const key = newKey();
    this.db
      .prepare("INSERT INTO computers (id, name, key_hash) VALUES (?, ?, ?)")
      .run(id, name, hashToken(key));
    this.changed();
    return { id, key };
  }

  /** Its key stops working at once, and its waiting jobs go with it. */
  removeComputer(id: string): string {
    const row = this.db
      .prepare("DELETE FROM computers WHERE id = ? RETURNING name")
      .get(id);
    if (!row) throw new Refusal(404, "That computer is already gone.");
    this.wake(id);
    this.changed();
    return String(row["name"]);
  }

  checkKey(header: string | undefined): string | undefined {
    const hash = bearerHash(header);
    if (!hash) return undefined;
    const row = this.db
      .prepare("SELECT id FROM computers WHERE key_hash = ?")
      .get(hash);
    return row && String(row["id"]);
  }

  // What the companion does

  report(computerId: string, report: CompanionReport): void {
    const seen = JSON.stringify([
      report.problem,
      report.projects,
      report.threads,
    ]);
    const news = inTransaction(this.db, () => {
      const before = this.db
        .prepare("SELECT last_report FROM computers WHERE id = ?")
        .get(computerId);
      this.db
        .prepare(
          "UPDATE computers SET last_seen_at = ?, problem = ?, projects = ?, last_report = ? WHERE id = ?",
        )
        .run(
          this.now().toISOString(),
          report.problem,
          JSON.stringify(report.projects),
          seen,
          computerId,
        );
      const finished = report.results.filter((r) =>
        this.finishJob(computerId, r),
      );
      // With T3 Code closed there's nothing to report. Keep the last known
      // threads, so a question doesn't vanish because an app was restarted.
      if (report.threads) this.saveThreads(computerId, report.threads);
      return finished.length > 0 || before?.["last_report"] !== seen;
    });
    // Most reports say the same as the last one. Don't wake every screen.
    if (news) this.changed();
    else this.checkOnline();
  }

  /** Every unfinished job, again and again, until a result comes back. */
  takeOrders(computerId: string): Order[] {
    const rows = this.db
      .prepare(
        "SELECT id, state, payload FROM jobs WHERE computer_id = ? AND state IN ('queued', 'sent') ORDER BY seq",
      )
      .all(computerId);
    const fresh = rows.filter((r) => r["state"] === "queued");
    for (const r of fresh)
      this.db
        .prepare("UPDATE jobs SET state = 'sent' WHERE id = ?")
        .run(String(r["id"]));
    if (fresh.length > 0) this.changed();
    return rows.map((r) => JSON.parse(String(r["payload"])) as Order);
  }

  /** Holds the line until there's a job, so a press acts within a second. */
  async waitForOrders(
    computerId: string,
    ms: number,
    gone: AbortSignal,
  ): Promise<Order[]> {
    this.db
      .prepare("UPDATE computers SET last_seen_at = ? WHERE id = ?")
      .run(this.now().toISOString(), computerId);
    const pending = this.db
      .prepare(
        "SELECT 1 FROM jobs WHERE computer_id = ? AND state IN ('queued', 'sent')",
      )
      .get(computerId);
    if (!pending && ms > 0) {
      await new Promise<void>((resolve) => {
        const set = this.waiting.get(computerId) ?? new Set();
        this.waiting.set(computerId, set);
        const done = () => {
          clearTimeout(timer);
          gone.removeEventListener("abort", done);
          set.delete(done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        gone.addEventListener("abort", done);
        set.add(done);
      });
    }
    // Nobody is listening any more, so leave the jobs for the next visit.
    return gone.aborted ? [] : this.takeOrders(computerId);
  }

  // What a person does

  /** With an `id`, sending the same one again adds nothing. */
  addDraft(
    project: string,
    text: string,
    from: string,
    id: string = randomUUID(),
  ): Draft {
    const draft: Draft = {
      id,
      project,
      text,
      from,
      createdAt: this.now().toISOString(),
    };
    this.db
      .prepare(
        "INSERT INTO drafts (id, project, text, source, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
      )
      .run(draft.id, project, text, from, draft.createdAt);
    this.changed();
    return draft;
  }

  discardDraft(id: string): void {
    const gone = this.db.prepare("DELETE FROM drafts WHERE id = ?").run(id);
    if (gone.changes === 0)
      throw new Refusal(404, "That draft is already gone.");
    this.changed();
  }

  /** The one way an agent gets started: a person pressing Start. */
  startDraft(id: string, text: string, agent: StartableAgent, who: string) {
    const row = this.db
      .prepare("SELECT project FROM drafts WHERE id = ?")
      .get(id);
    // Two quick presses, or two screens. The second one finds nothing to start.
    if (!row) throw new Refusal(409, "That draft was already started.");
    const project = String(row["project"]);
    const computer = this.computerWith(project);
    inTransaction(this.db, () => {
      this.db.prepare("DELETE FROM drafts WHERE id = ?").run(id);
      this.addJob(computer.id, {
        title: firstLine(text),
        project,
        threadId: null,
        order: {
          id: randomUUID(),
          kind: "start",
          project,
          text,
          provider: agent.provider,
          model: agent.model,
          options: agent.options,
        },
      });
    });
    this.history.add(who, `Started ${agent.name} in ${project}`);
    this.wake(computer.id);
    this.changed();
  }

  answer(threadId: string, text: string, who: string): void {
    const row = this.db
      .prepare(
        "SELECT computer_id, project, title, can_reply FROM threads WHERE id = ?",
      )
      .get(threadId);
    if (!row || row["can_reply"] !== 1)
      throw new Refusal(
        409,
        "That agent isn't waiting for an answer any more.",
      );
    const sending = this.db
      .prepare(
        "SELECT 1 FROM jobs WHERE thread_id = ? AND state IN ('queued', 'sent')",
      )
      .get(threadId);
    if (sending) throw new Refusal(409, "Your answer is already on its way.");
    const computerId = String(row["computer_id"]);
    this.addJob(computerId, {
      title: String(row["title"]),
      project: String(row["project"]),
      threadId,
      order: { id: randomUUID(), kind: "answer", threadId, text },
    });
    this.history.add(who, `Answered “${String(row["title"])}”`);
    this.wake(computerId);
    this.changed();
  }

  /** Cancels a job that hasn't left yet, or clears one that failed. */
  dropJob(id: string): void {
    const gone = this.db
      .prepare(
        "DELETE FROM jobs WHERE id = ? AND state IN ('queued', 'failed')",
      )
      .run(id);
    if (gone.changes === 0)
      throw new Refusal(409, "It's too late to cancel that.");
    this.changed();
  }

  /** Turns a failed start back into a draft, so nobody has to type it again. */
  redraft(id: string): void {
    const row = this.db
      .prepare(
        "SELECT payload FROM jobs WHERE id = ? AND kind = 'start' AND state = 'failed'",
      )
      .get(id);
    if (!row) throw new Refusal(409, "That's already been dealt with.");
    const order = JSON.parse(String(row["payload"])) as Order & {
      kind: "start";
    };
    this.db.prepare("DELETE FROM jobs WHERE id = ?").run(id);
    this.addDraft(order.project, order.text, "you");
  }

  // House keeping

  /** A computer going to sleep sends nothing, so someone has to notice. */
  checkOnline(): void {
    const online = this.computers()
      .filter((c) => c.online)
      .map((c) => c.id)
      .join();
    if (online === this.onlineBefore) return;
    this.onlineBefore = online;
    this.changed();
  }

  prune(): void {
    const before = new Date(this.now().getTime() - KEEP_JOBS_DAYS * 86_400_000);
    this.db
      .prepare("DELETE FROM jobs WHERE state = 'done' AND finished_at < ?")
      .run(before.toISOString());
  }

  close(): void {
    for (const id of [...this.waiting.keys()]) this.wake(id);
  }

  private wake(computerId: string): void {
    for (const done of [...(this.waiting.get(computerId) ?? [])]) done();
  }

  private computers(): Computer[] {
    const now = this.now().getTime();
    return this.db
      .prepare(
        "SELECT id, name, last_seen_at, problem, projects FROM computers ORDER BY name",
      )
      .all()
      .map((r) => {
        const seen = r["last_seen_at"] as string | null;
        return {
          id: String(r["id"]),
          name: String(r["name"]),
          online: seen !== null && now - Date.parse(seen) < OFFLINE_AFTER_MS,
          lastSeenAt: seen,
          problem: r["problem"] as string | null,
          projects: JSON.parse(String(r["projects"])) as string[],
        };
      });
  }

  private computerWith(project: string): Computer {
    const all = this.computers().filter((c) => c.projects.includes(project));
    const found = all.find((c) => c.online) ?? all[0];
    if (!found)
      throw new Refusal(409, `None of your computers has ${project} any more.`);
    return found;
  }

  private threads(): Thread[] {
    return this.db
      .prepare(
        `SELECT t.id, t.project, t.title, t.link, t.agent, t.status,
                t.last_message AS lastMessage, t.can_reply, t.updated_at AS updatedAt,
                c.name AS computer
         FROM threads t JOIN computers c ON c.id = t.computer_id
         ORDER BY CASE t.status WHEN 'waiting' THEN 0 WHEN 'working' THEN 1 ELSE 2 END,
                  t.updated_at DESC`,
      )
      .all()
      .map(({ can_reply, ...t }) => ({
        ...(t as unknown as Omit<Thread, "canReply">),
        canReply: can_reply === 1,
      }));
  }

  private saveThreads(computerId: string, threads: ThreadReport[]): void {
    this.db
      .prepare("DELETE FROM threads WHERE computer_id = ?")
      .run(computerId);
    const add = this.db.prepare(
      `INSERT OR REPLACE INTO threads
         (id, computer_id, project, title, link, agent, status, last_message, can_reply, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const t of threads)
      add.run(
        t.id,
        computerId,
        t.project,
        t.title,
        t.link,
        t.agent,
        t.status,
        t.lastMessage?.slice(0, MAX_LAST_MESSAGE) ?? null,
        t.canReply ? 1 : 0,
        t.updatedAt,
      );
  }

  private addJob(
    computerId: string,
    job: {
      title: string;
      project: string;
      threadId: string | null;
      order: Order;
    },
  ): void {
    this.db
      .prepare(
        `INSERT INTO jobs (id, kind, title, project, computer_id, thread_id, payload, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      )
      .run(
        job.order.id,
        job.order.kind,
        job.title,
        job.project,
        computerId,
        job.threadId,
        JSON.stringify(job.order),
        this.now().toISOString(),
      );
  }

  /** False for a result we already have, or for another computer's job. */
  private finishJob(computerId: string, result: OrderResult): boolean {
    const done = this.db
      .prepare(
        `UPDATE jobs SET state = ?, problem = ?, finished_at = ?
         WHERE id = ? AND computer_id = ? AND state IN ('queued', 'sent')
         RETURNING title`,
      )
      .get(
        result.ok ? "done" : "failed",
        result.problem,
        this.now().toISOString(),
        result.id,
        computerId,
      );
    if (done && !result.ok)
      this.history.add("Apollo", `Couldn't send “${String(done["title"])}”`);
    return done !== undefined;
  }
}

export function firstLine(text: string): string {
  const line = text.trim().split("\n", 1)[0] ?? "";
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
}
