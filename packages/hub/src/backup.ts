import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

const KEEP = 14;
const NAME = /^apollo-\d{4}-\d{2}-\d{2}\.db$/;

/**
 * Keeps one copy of the database a day, for 14 days.
 *
 * Called at startup and every hour rather than at a set time, because a
 * computer that was asleep at 3 AM would otherwise skip the day.
 */
export class Backups {
  constructor(
    private readonly db: DatabaseSync,
    readonly folder: string,
    private readonly now: () => Date,
  ) {}

  /** True if it made a copy, false if today's already exists. */
  runIfDue(): boolean {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    const name = `apollo-${localDate(this.now())}.db`;
    if (this.names().includes(name)) return false;
    // Renamed into place, so a crash halfway never leaves a broken copy that
    // looks like a good one.
    const partial = join(this.folder, "partial.tmp");
    rmSync(partial, { force: true });
    this.db.prepare("VACUUM INTO ?").run(partial);
    renameSync(partial, join(this.folder, name));
    for (const old of this.names().slice(0, -KEEP))
      rmSync(join(this.folder, old));
    return true;
  }

  lastAt(): string | null {
    const last = this.names().at(-1);
    return last ? statSync(join(this.folder, last)).mtime.toISOString() : null;
  }

  private names(): string[] {
    try {
      return readdirSync(this.folder)
        .filter((n) => NAME.test(n))
        .sort();
    } catch {
      return [];
    }
  }
}

function localDate(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
