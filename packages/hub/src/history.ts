import type { HistoryEntry } from "@apollo-hub/shared";
import type { DatabaseSync } from "node:sqlite";

/** Who did what, and when. Kept for a year, so the file can't grow forever. */
const KEEP_DAYS = 365;

export class History {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date,
  ) {}

  add(who: string, what: string): void {
    this.db
      .prepare("INSERT INTO history (at, who, what) VALUES (?, ?, ?)")
      .run(this.now().toISOString(), who, what);
  }

  latest(limit: number): HistoryEntry[] {
    return this.db
      .prepare("SELECT id, at, who, what FROM history ORDER BY id DESC LIMIT ?")
      .all(limit) as unknown as HistoryEntry[];
  }

  prune(): void {
    const before = new Date(this.now().getTime() - KEEP_DAYS * 86_400_000);
    this.db
      .prepare("DELETE FROM history WHERE at < ?")
      .run(before.toISOString());
  }
}
