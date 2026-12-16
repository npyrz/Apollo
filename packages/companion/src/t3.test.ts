/**
 * The samples in fixtures/ are real output from t3 0.1.16, with every title,
 * link, message and id replaced. No question was open when they were saved, so
 * the waiting ones add the two fields T3 Code's own schema gives them.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runner, T3, type Run } from "./t3.js";

const sample = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"),
  );
const LIST = sample("thread-list.json");
const SHOW = sample("thread-show.json");
const NOW = new Date("2026-12-16T06:00:00Z");
const ID = "00000000-0000-4000-8000-00000000000a";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "apollo t3 "));
});
afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

describe("looking at T3 Code", () => {
  function t3With(list: unknown, show: unknown = SHOW) {
    const calls: string[][] = [];
    const run: Run = async (args) => {
      calls.push(args);
      const out = JSON.stringify(args[1] === "list" ? list : show);
      return { code: 0, out, err: "", timedOut: false };
    };
    const t3 = new T3([{ name: "Recipes", folder: home }], run, () => NOW);
    return { t3, calls };
  }

  it("reads real output, leaving out snoozed and idle threads", async () => {
    const { t3, calls } = t3With(LIST);
    const { threads, problem } = await t3.look();
    expect(problem).toBeNull();
    // The finished one is snoozed and the idle one never ran.
    expect(threads).toEqual([
      {
        id: "00000000-0000-4000-8000-000000000003",
        project: "Recipes",
        title: "Example title",
        link: "https://app.example.com/threads/example",
        agent: "Claude",
        status: "working",
        lastMessage: null,
        canReply: false,
        updatedAt: LIST[1].updatedAt,
      },
    ]);
    // Only a waiting thread is worth a second command.
    expect(calls).toEqual([["thread", "list", "--json"]]);
  });

  it("reads imported threads, and skips one it can't read", async () => {
    const imported = { ...LIST[2], status: "running" };
    expect(imported.threadId).toMatch(/^import:claudeAgent:/);
    const { threads } = await t3With([{ odd: true }, imported]).t3.look();
    expect(threads).toMatchObject([{ id: imported.threadId }]);
    expect((await t3With([{ odd: true }]).t3.look()).problem).toMatch(
      /doesn't understand/,
    );
  });

  it("reports a question, even in a snoozed thread", async () => {
    const asking = { ...LIST[0], waitingForInput: true };
    const show = {
      ...SHOW,
      thread: { ...SHOW.thread, pendingQuestionRequestIds: ["q1"] },
      messages: [
        { role: "assistant", text: "Which colour?" },
        { role: "user", text: "Hm" },
      ],
    };
    expect((await t3With([asking], show).t3.look()).threads).toMatchObject([
      { status: "waiting", canReply: true, lastMessage: "Which colour?" },
    ]);
    // Waiting for a permission has no question to answer.
    expect((await t3With([asking]).t3.look()).threads).toMatchObject([
      { status: "waiting", canReply: false },
    ]);
  });

  it("drops finished threads after three days, and unsafe links", async () => {
    const done = { ...LIST[0], snoozed: false };
    const old = { ...done, updatedAt: "2026-12-12T00:00:00.000Z" };
    const odd = { ...done, link: "javascript:alert(1)", title: null };
    const { threads } = await t3With([old, odd]).t3.look();
    expect(threads).toMatchObject([
      { status: "finished", link: null, title: "Untitled" },
    ]);
  });

  it("tells a closed T3 Code from one bad project", async () => {
    const run: Run = async (_args, { cwd }) =>
      cwd === home
        ? {
            code: 1,
            out: "",
            err: "T3 Code isn't running.\nmore",
            timedOut: false,
          }
        : { code: 0, out: "[]", err: "", timedOut: false };
    const good = { name: "Notes", folder: tmpdir() };
    const bad = { name: "Recipes", folder: home };
    const worse = { name: "Garden", folder: home };
    expect(await new T3([bad, worse], run).look()).toEqual({
      threads: null,
      problem: "T3 Code isn't running.",
    });
    expect(await new T3([good, bad], run).look()).toEqual({
      threads: [],
      problem: "Recipes: T3 Code isn't running.",
    });
  });
});

describe("answering", () => {
  const answer = {
    id: ID,
    kind: "answer",
    threadId: `import:codex:${ID}`,
    text: "Blue",
  } as const;
  function t3Asking(questions: string[] | undefined) {
    const sent: (string | undefined)[] = [];
    const run: Run = async (args, { input }) => {
      if (args[1] === "send") sent.push(input);
      const thread = { ...SHOW.thread, pendingQuestionRequestIds: questions };
      return {
        code: 0,
        out: JSON.stringify({ ...SHOW, thread }),
        err: "",
        timedOut: false,
      };
    };
    return { t3: new T3([], run), sent };
  }

  it("sends a reply only while exactly one question is open", async () => {
    const one = t3Asking(["q1"]);
    await one.t3.carryOut(answer);
    expect(one.sent).toEqual(["Blue"]);

    // Sent now, it would become new work for the agent.
    const none = t3Asking(undefined);
    await expect(none.t3.carryOut(answer)).rejects.toThrow(/already answered/);
    const two = t3Asking(["q1", "q2"]);
    await expect(two.t3.carryOut(answer)).rejects.toThrow(/several things/);
    expect([...none.sent, ...two.sent]).toEqual([]);
  });
});

describe("the real command line", () => {
  /** Stands in for t3, through a .cmd file on Windows as T3 Code installs it. */
  function standIn(body: string): string {
    const bin = join(home, "some bin");
    mkdirSync(bin);
    const script = join(bin, "t3.mjs");
    writeFileSync(script, body);
    const command = join(bin, process.platform === "win32" ? "t3.cmd" : "t3");
    writeFileSync(
      command,
      process.platform === "win32"
        ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`
        : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`,
    );
    chmodSync(command, 0o755);
    return command;
  }
  const ECHO = `
    import { readFileSync, writeFileSync } from "node:fs";
    writeFileSync("seen.json", JSON.stringify({
      args: process.argv.slice(2), input: readFileSync(0, "utf8") }));
    console.log("{}");`;

  it("delivers awkward text untouched, in the project's folder", async () => {
    const folder = join(home, "R&D 100%");
    mkdirSync(folder);
    const t3 = new T3([{ name: "R&D", folder }], runner(standIn(ECHO)));
    const text =
      '"; & echo hi > pwned.txt | %PATH% ^ $(whoami) `id`\n-second line\n—ünï 🎉';
    await t3.carryOut({
      id: ID,
      kind: "start",
      project: "R&D",
      text,
      provider: "claudeAgent",
      model: "claude-opus-5-5[1m]",
      options: { effort: "high" },
    });
    expect(JSON.parse(readFileSync(join(folder, "seen.json"), "utf8"))).toEqual(
      {
        args: [
          ...["thread", "start", ".", "-", "--provider", "claudeAgent"],
          ...["--model", "claude-opus-5-5[1m]", "--option", "effort=high"],
          "--json",
        ],
        input: text,
      },
    );
  });

  it.each(["a&calc", 'a"b', "%PATH%", "a b", "a\nb", "a|b", "$(id)", ""])(
    "refuses the argument %j",
    async (bad) => {
      const run = runner(standIn(ECHO));
      await expect(
        run(["thread", bad], { cwd: home, timeoutMs: 5000 }),
      ).rejects.toThrow(/unsafe/);
    },
  );

  it("passes on T3 Code's own reason", async () => {
    const command = standIn(
      'console.error("No project matches.\\nUsage"); process.exit(1)',
    );
    const t3 = new T3([{ name: "Recipes", folder: home }], runner(command));
    expect((await t3.look()).problem).toBe("No project matches.");
  });

  it("gives up on a command that hangs, and leaves nothing running", async () => {
    const run = runner(standIn("setInterval(() => {}, 1000)"));
    const result = await run(["thread"], { cwd: home, timeoutMs: 500 });
    // It closes only once every process holding its output has gone.
    expect(result.timedOut).toBe(true);
  });

  it("says when there's no t3 at all", async () => {
    const t3 = new T3(
      [{ name: "Recipes", folder: home }],
      runner(join(home, "missing", "t3")),
    );
    const { threads, problem } = await t3.look();
    expect(threads).toBeNull();
    expect(problem).toBeTruthy();
  });
});
