import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Wiki } from "./wiki.js";

const NOW = new Date("2026-03-10T15:00:00Z");
let home: string;
let wiki: Wiki;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "apollo-wiki-"));
  wiki = new Wiki(join(home, "wiki"), () => NOW);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const page = (name: string, text: string) =>
  writeFileSync(join(wiki.folder, "pages", `${name}.md`), text);

describe("the starter wiki", () => {
  it("passes its own check and stays small", async () => {
    expect(await wiki.createIfMissing()).toBe(true);
    const info = await wiki.info();
    expect(info.problems).toEqual([]);
    expect(info.indexTokens).toBeLessThan(150);
    expect(info.pages.map((p) => p.title)).toEqual([
      "Machines",
      "Preferences",
      "Projects",
    ]);
    expect(info.pages[0]).toMatchObject({
      updated: "2026-03-10",
      summary:
        "Which computer does what. Replace these examples with your own.",
    });
  });

  it("never touches a folder that's already there", async () => {
    mkdirSync(wiki.folder);
    expect(await wiki.createIfMissing()).toBe(false);
    expect((await wiki.info()).pages).toEqual([]);
  });
});

describe("the check", () => {
  beforeEach(() => wiki.createIfMissing());
  const problems = async () =>
    (await wiki.info()).problems.map((p) => `${p.file}: ${p.text}`);

  it("finds broken links, unlisted pages, old dates and long pages", async () => {
    page(
      "tv",
      `# TV\nUpdated: 2025-01-01\n\nSee [gone](gone.md) and [machines](machines.md), [web](https://example.com/a.md).\n${"word ".repeat(700)}`,
    );
    expect(await problems()).toEqual([
      "pages/tv.md: Not listed in index.md.",
      expect.stringMatching(/pages\/tv.md: About 9\d\d tokens/),
      "pages/tv.md: Links to pages/gone.md, which is missing.",
      "pages/tv.md: Last updated 2025-01-01. Check that it's still true.",
    ]);
  });

  it("finds a key without repeating it", async () => {
    const key = ["sk-", "a1b2c3d4e5f6g7h8i9j0k1"].join("");
    page("machines", `# Machines\nUpdated: 2026-03-01\n\nKey: ${key}\n`);
    const found = await problems();
    expect(found).toEqual([
      "pages/machines.md: Line 4 may hold a key or token: API key.",
    ]);
    expect(found.join()).not.toContain(key);
  });

  it("copes with Windows line endings", async () => {
    page("machines", "# Machines\r\nUpdated: 2026-03-01\r\n\r\nShort.\r\n");
    expect(await problems()).toEqual([]);
  });
});

describe("reading", () => {
  beforeEach(() => wiki.createIfMissing());

  it("finds lines holding every word, titles first", async () => {
    page(
      "tv",
      "# TV\nUpdated: 2026-03-01\n\nThe **laptop** feeds the TV. Ask Machines.\n",
    );
    expect(await wiki.search("laptop TV")).toEqual([
      {
        name: "tv",
        title: "TV",
        line: "The laptop feeds the TV. Ask Machines.",
      },
    ]);
    expect((await wiki.search("machines")).map((h) => h.name)).toEqual([
      "machines",
      "tv",
    ]);
    expect(await wiki.search("  ")).toEqual([]);
  });

  it.each(["../index", "..%2findex", "pages/machines", "C:", ""])(
    "won't read %j",
    async (name) => {
      expect(await wiki.page(name)).toBeUndefined();
    },
  );
});
