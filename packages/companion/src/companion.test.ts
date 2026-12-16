import type { CompanionReport, Order } from "@apollo-hub/shared";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCompanion, type Parts } from "./companion.js";
import { loadConfig, SetupError } from "./config.js";
import { RefusedError } from "./hub.js";
import { Journal } from "./journal.js";

const ID = "00000000-0000-4000-8000-00000000000a";
const ORDER: Order = { id: ID, kind: "answer", threadId: ID, text: "Blue" };

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "apollo-companion-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("the journal", () => {
  it("runs a job once, however often it's asked, even after a restart", async () => {
    let runs = 0;
    const work = async () => void runs++;
    const done = { id: ID, ok: true, problem: null };
    expect(await new Journal(home).runOnce(ID, work)).toEqual(done);
    expect(await new Journal(home).runOnce(ID, work)).toEqual(done);
    expect(runs).toBe(1);
  });

  it("runs it once when two arrive together", async () => {
    let runs = 0;
    const journal = new Journal(home);
    const work = async () => void runs++;
    await Promise.all([journal.runOnce(ID, work), journal.runOnce(ID, work)]);
    expect(runs).toBe(1);
  });

  it("never repeats a job that was cut off partway", async () => {
    writeFileSync(join(home, `${ID}.json`), "begun");
    let runs = 0;
    const result = await new Journal(home).runOnce(ID, async () => void runs++);
    expect(runs).toBe(0);
    expect(result).toMatchObject({ ok: false });
    expect(result.problem).toMatch(/Check T3 Code/);
  });

  it("remembers why a job failed", async () => {
    const journal = new Journal(home);
    const fail = () => Promise.reject(new Error("No such model."));
    const failed = { id: ID, ok: false, problem: "No such model." };
    expect(await journal.runOnce(ID, fail)).toEqual(failed);
    expect(await journal.runOnce(ID, async () => {})).toEqual(failed);
  });
});

describe("the loop", () => {
  /** A hub that keeps offering its jobs until it hears a result, as it does. */
  function setup(change: (parts: Parts) => void = () => {}) {
    const stop = new AbortController();
    const reports: CompanionReport[] = [];
    const ran: string[] = [];
    let jobs = [ORDER];
    const parts: Parts = {
      hub: {
        report: async (r) => {
          reports.push(structuredClone(r));
          const heard = new Set(r.results.map((x) => x.id));
          jobs = jobs.filter((j) => !heard.has(j.id));
          if (heard.size > 0 || reports.length > 20) stop.abort();
        },
        orders: async () => jobs,
      },
      t3: {
        look: async () => ({ threads: [], problem: null }),
        carryOut: async (o) => void ran.push(o.id),
      },
      journal: new Journal(home),
      projects: ["Recipes"],
      every: 0.001,
      log: () => {},
      retryMs: 1,
    };
    change(parts);
    return { parts, stop, reports, ran };
  }

  it("carries out a job and reports it in the next round", async () => {
    const { parts, stop, reports, ran } = setup();
    await runCompanion(parts, stop.signal);
    expect(ran).toEqual([ID]);
    expect(reports.map((r) => r.results)).toEqual([
      [],
      [{ id: ID, ok: true, problem: null }],
    ]);
  });

  it("keeps the result, and runs nothing twice, when the hub drops out", async () => {
    let calls = 0;
    const { parts, stop, reports, ran } = setup((p) => {
      const { report } = p.hub;
      p.hub.report = async (r) => {
        if (++calls >= 2 && calls <= 4) throw new Error("Can't reach the hub.");
        await report(r);
      };
    });
    await runCompanion(parts, stop.signal);
    expect(ran).toEqual([ID]);
    expect(reports.at(-1)?.results).toMatchObject([{ id: ID, ok: true }]);
  });

  it("leaves jobs with the hub while T3 Code is closed", async () => {
    let looks = 0;
    const { parts, stop, reports, ran } = setup((p) => {
      p.t3.look = async () =>
        ++looks <= 3
          ? { threads: null, problem: "T3 Code isn't running." }
          : { threads: [], problem: null };
      const { orders } = p.hub;
      p.hub.orders = async (s) => {
        expect(looks).toBeGreaterThan(3);
        return orders(s);
      };
    });
    await runCompanion(parts, stop.signal);
    expect(reports[0]).toMatchObject({
      threads: null,
      problem: "T3 Code isn't running.",
    });
    expect(ran).toEqual([ID]);
  });

  it("stops when the hub no longer knows its key", async () => {
    const { parts, stop } = setup((p) => {
      p.hub.report = () => Promise.reject(new RefusedError("Unknown key."));
    });
    await expect(runCompanion(parts, stop.signal)).rejects.toThrow(
      RefusedError,
    );
  });
});

describe("companion.toml", () => {
  const write = (hub: string) =>
    writeFileSync(
      join(home, "companion.toml"),
      `hub = "${hub}"\nkey = "apollo_x"\n[[projects]]\nname = "Recipes"\nfolder = "~/code"\n`,
    );

  it("is written the first time, for you to fill in", () => {
    expect(() => loadConfig(home)).toThrow(/Fill in/);
    expect(() => loadConfig(home)).toThrow(SetupError);
  });

  it("won't send the key over plain http", () => {
    write("http://laptop.example.com");
    expect(() => loadConfig(home)).toThrow(/https/);
    write("http://localhost:7400/");
    expect(loadConfig(home).hub).toBe("http://localhost:7400");
    write("https://laptop.example.ts.net");
    expect(loadConfig(home).projects[0]?.folder).not.toContain("~");
  });
});
