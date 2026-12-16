/**
 * The wiki: a folder of short Markdown pages that every agent reads.
 *
 * It's files rather than database rows so that agents read it with the tools
 * they already have, you can edit it anywhere, and Git keeps its history.
 * Everything here is plain code. Keeping the wiki tidy costs no tokens.
 */
import {
  findKeys,
  type WikiHit,
  type WikiInfo,
  type WikiPage,
  type WikiProblem,
} from "@apollo-hub/shared";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export const INDEX_LIMIT = 500;
export const PAGE_LIMIT = 800;
const OLD_AFTER_DAYS = 180;
const PAGE_NAME = /^[a-z0-9][a-z0-9-]*$/;
const STARTER = fileURLToPath(new URL("../starter-wiki", import.meta.url));

interface PageFile extends WikiPage {
  text: string;
}

export class Wiki {
  constructor(
    readonly folder: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Copies in the starter pages if the folder doesn't exist yet. Returns true
   * if it did. An existing folder is never touched, even an empty one.
   */
  async createIfMissing(): Promise<boolean> {
    if (existsSync(this.folder)) return false;
    const today = this.now().toISOString().slice(0, 10);
    await mkdir(this.folder, { recursive: true });
    await cp(STARTER, this.folder, { recursive: true });
    for (const name of await this.names()) {
      const file = join(this.folder, "pages", `${name}.md`);
      const text = await readFile(file, "utf8");
      await writeFile(file, text.replace("YYYY-MM-DD", today), "utf8");
    }
    // Git is a bonus. Without it the pages still work, they just have no history.
    await commit(this.folder, "Start the wiki", true);
    return true;
  }

  async info(): Promise<WikiInfo> {
    const index = await this.read("index.md");
    const pages = await this.pages();
    return {
      folder: this.folder,
      indexTokens: countTokens(index ?? ""),
      pages: pages.map(({ text: _text, ...page }) => page),
      problems: this.check(index, pages),
    };
  }

  /** Undefined when there's no such page. Only a plain name gets near the disk. */
  async page(name: string): Promise<string | undefined> {
    if (!PAGE_NAME.test(name)) return undefined;
    return this.read(`pages/${name}.md`);
  }

  /** Lines holding every word you typed. Matches in a title come first. */
  async search(query: string): Promise<WikiHit[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const has = (text: string) => {
      const low = text.toLowerCase();
      return words.every((w) => low.includes(w));
    };
    const hits = (await this.pages()).flatMap((p) => {
      const line = p.text
        .split("\n")
        .find((l) => has(l) && !l.startsWith("# "));
      if (!line && !has(p.title) && !has(p.text)) return [];
      return [
        {
          inTitle: has(p.title),
          hit: {
            name: p.name,
            title: p.title,
            line: plain(line ?? p.summary).slice(0, 200),
          },
        },
      ];
    });
    return hits
      .sort((a, b) => Number(b.inTitle) - Number(a.inTitle))
      .map((h) => h.hit);
  }

  private check(index: string | undefined, pages: PageFile[]): WikiProblem[] {
    const problems: WikiProblem[] = [];
    const add = (file: string, text: string) => problems.push({ file, text });
    const known = new Set(pages.map((p) => `pages/${p.name}.md`));

    if (index === undefined) {
      add("index.md", "This file is missing. Agents start here.");
    } else {
      const size = countTokens(index);
      if (size > INDEX_LIMIT)
        add("index.md", `About ${size} tokens. Keep it under ${INDEX_LIMIT}.`);
      const listed = new Set(links(index));
      for (const link of listed)
        if (!known.has(link))
          add("index.md", `Links to ${link}, which is missing.`);
      for (const file of known)
        if (!listed.has(file)) add(file, "Not listed in index.md.");
      for (const { line, kind } of findKeys(index))
        add("index.md", `Line ${line} may hold a key or token: ${kind}.`);
    }

    for (const p of pages) {
      const file = `pages/${p.name}.md`;
      if (p.tokens > PAGE_LIMIT)
        add(
          file,
          `About ${p.tokens} tokens. Split it, or keep it under ${PAGE_LIMIT}.`,
        );
      for (const link of new Set(links(p.text, "pages")))
        if (link.startsWith("pages/") && !known.has(link))
          add(file, `Links to ${link}, which is missing.`);
      if (!p.updated) {
        add(file, 'Has no "Updated: YYYY-MM-DD" line.');
      } else {
        const days =
          (this.now().getTime() - Date.parse(p.updated)) / 86_400_000;
        if (days > OLD_AFTER_DAYS)
          add(file, `Last updated ${p.updated}. Check that it's still true.`);
      }
      for (const { line, kind } of findKeys(p.text))
        add(file, `Line ${line} may hold a key or token: ${kind}.`);
    }
    return problems;
  }

  private async pages(): Promise<PageFile[]> {
    return Promise.all(
      (await this.names()).map(async (name) => {
        const text = (await this.read(`pages/${name}.md`)) ?? "";
        const lines = text.split("\n").map((l) => l.trim());
        const updated = /^Updated:\s*(\d{4}-\d{2}-\d{2})$/m.exec(text)?.[1];
        return {
          name,
          text,
          title: lines.find((l) => l.startsWith("# "))?.slice(2) ?? name,
          summary: plain(
            lines.find(
              (l) => l && !l.startsWith("#") && !/^Updated:/.test(l),
            ) ?? "",
          ),
          tokens: countTokens(text),
          updated:
            updated && !Number.isNaN(Date.parse(updated)) ? updated : null,
        };
      }),
    );
  }

  private async names(): Promise<string[]> {
    try {
      return (await readdir(join(this.folder, "pages")))
        .filter((f) => f.endsWith(".md"))
        .map((f) => f.slice(0, -3))
        .filter((n) => PAGE_NAME.test(n))
        .sort();
    } catch {
      return [];
    }
  }

  private async read(file: string): Promise<string | undefined> {
    try {
      const text = await readFile(join(this.folder, file), "utf8");
      return text.replaceAll("\r\n", "\n");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }
}

/** Four characters a token is close enough to keep pages short. */
export function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Links to other wiki files, as paths from the wiki's folder. */
function links(text: string, from = ""): string[] {
  return [...text.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)]
    .map((m) => m[1] ?? "")
    .filter((l) => !/^[a-z]+:/i.test(l))
    .map((l) => posix.normalize(posix.join(from, l)));
}

function plain(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/^\s*[-#>]+\s*/, "");
}

async function commit(
  folder: string,
  message: string,
  first = false,
): Promise<boolean> {
  const git = (...args: string[]) =>
    run("git", ["-C", folder, ...args], { windowsHide: true });
  try {
    if (first) await git("init", "--quiet", "--initial-branch=main");
    await git("add", "--all");
    await git(
      "-c",
      "user.name=Apollo",
      "-c",
      "user.email=apollo@localhost",
      "commit",
      "--quiet",
      "-m",
      message,
    );
    return true;
  } catch {
    return false;
  }
}
