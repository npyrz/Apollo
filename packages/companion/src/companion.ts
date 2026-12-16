import type { CompanionReport, Order, OrderResult } from "@apollo-hub/shared";
import { setTimeout as sleep } from "node:timers/promises";
import { RefusedError } from "./hub.js";
import type { Journal } from "./journal.js";
import type { Look } from "./t3.js";

export interface Parts {
  hub: {
    report: (report: CompanionReport) => Promise<void>;
    orders: (seconds: number) => Promise<Order[]>;
  };
  t3: { look: () => Promise<Look>; carryOut: (order: Order) => Promise<void> };
  journal: Journal;
  projects: string[];
  every: number;
  log: (line: string) => void;
  /** How long to wait after a failure. Shorter in tests. */
  retryMs?: number;
}

/**
 * Looks, reports, collects jobs, carries them out, and goes round again.
 *
 * One thing at a time on purpose: a job is always finished, and looked at,
 * before the next report says how it went.
 */
export async function runCompanion(
  parts: Parts,
  stop: AbortSignal,
): Promise<void> {
  const { hub, t3, journal, projects, every, log, retryMs = 5000 } = parts;
  let results: OrderResult[] = [];
  let said = "";
  const say = (line: string) => {
    if (line !== said) log(line);
    said = line;
  };
  const pause = (ms: number) =>
    sleep(ms, undefined, { signal: stop }).catch(() => {});

  while (!stop.aborted) {
    const began = Date.now();
    try {
      const { threads, problem } = await t3.look();
      await hub.report({ problem, projects, threads, results });
      results = [];
      say(problem ?? "Connected.");
      if (threads === null) {
        // T3 Code is closed. Leave the jobs with the hub until it's back.
        await pause(every * 1000);
        continue;
      }
      for (const order of await hub.orders(every)) {
        const result = await journal.runOnce(order.id, () =>
          t3.carryOut(order),
        );
        results.push(result);
        const what =
          order.kind === "start" ? `Start in ${order.project}` : "Answer";
        log(`${what}: ${result.ok ? "done" : result.problem}`);
      }
      // A hub that answers at once, every time, shouldn't keep this one busy.
      if (results.length === 0 && Date.now() - began < 1000) await pause(1000);
    } catch (e) {
      if (stop.aborted) return;
      if (e instanceof RefusedError) throw e;
      say((e as Error).message);
      await pause(retryMs);
    }
  }
}
