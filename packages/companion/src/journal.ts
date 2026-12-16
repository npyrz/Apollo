/**
 * Makes sure a job runs at most once.
 *
 * Before starting a job it creates a file named after it, which only one
 * attempt can ever do. If the computer loses power halfway, the file is there
 * and has no ending, so the job is reported as interrupted and never repeated.
 * Doing nothing can be fixed with another press. Doing it twice can't.
 */
import type { OrderResult } from "@apollo-hub/shared";
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { join } from "node:path";

const KEEP_DAYS = 180;
const INTERRUPTED =
  "The companion stopped partway through. Check T3 Code before you try again.";

export class Journal {
  constructor(private readonly folder: string) {}

  /** Call with an id that has already been checked: it becomes a file name. */
  async runOnce(id: string, work: () => Promise<void>): Promise<OrderResult> {
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    const file = join(this.folder, `${id}.json`);
    try {
      await save(file, "begun", "wx");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      return recorded(id, await readFile(file, "utf8"));
    }
    let result: OrderResult;
    try {
      await work();
      result = { id, ok: true, problem: null };
    } catch (e) {
      result = { id, ok: false, problem: (e as Error).message.slice(0, 500) };
    }
    const temporary = `${file}.new`;
    await save(temporary, JSON.stringify(result), "w");
    await rename(temporary, file);
    return result;
  }

  async prune(now: Date = new Date()): Promise<void> {
    const names = await readdir(this.folder).catch(() => []);
    for (const name of names) {
      const file = join(this.folder, name);
      const age = now.getTime() - (await stat(file)).mtimeMs;
      if (age > KEEP_DAYS * 86_400_000) await rm(file);
    }
  }
}

function recorded(id: string, text: string): OrderResult {
  try {
    const saved = JSON.parse(text) as OrderResult;
    if (saved.id === id) return saved;
  } catch {
    // Begun, and never finished.
  }
  return { id, ok: false, problem: INTERRUPTED };
}

/** Waits for the disk itself, because a power cut is the case that matters. */
async function save(file: string, text: string, flag: "w" | "wx") {
  const handle = await open(file, flag, 0o600);
  try {
    await handle.writeFile(text);
    await handle.sync();
  } finally {
    await handle.close();
  }
}
