import type { Todo, TodoList } from "@apollo-hub/shared";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const COLUMNS =
  "id, text, list, source AS 'from', created_at AS createdAt, done_at AS doneAt";
/** Long enough to change your mind about a delete. */
const KEEP_DELETED_DAYS = 30;

export interface TodoChange {
  text?: string | undefined;
  list?: TodoList | undefined;
  done?: boolean | undefined;
  deleted?: boolean | undefined;
}

export class Todos {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date,
  ) {}

  /** Open to-dos, plus those finished since midnight where the hub runs. */
  list(): Todo[] {
    const midnight = this.now();
    midnight.setHours(0, 0, 0, 0);
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM todos
         WHERE deleted_at IS NULL AND (done_at IS NULL OR done_at >= ?)
         ORDER BY seq`,
      )
      .all(midnight.toISOString()) as unknown as Todo[];
  }

  /** With an `id`, sending the same one again adds nothing. */
  add(text: string, list: TodoList, from: string, id = randomUUID()): Todo {
    this.db
      .prepare(
        "INSERT INTO todos (id, text, list, source, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
      )
      .run(id, text, list, from, this.now().toISOString());
    return this.find(id) as Todo;
  }

  /** Returns undefined when there's no such to-do. Undoing a delete is a change too. */
  change(id: string, change: TodoChange): Todo | undefined {
    const now = this.now().toISOString();
    const set = (sql: string, ...values: (string | null)[]) =>
      this.db
        .prepare(`UPDATE todos SET ${sql} WHERE id = ?`)
        .run(...values, id);

    if (change.text !== undefined) set("text = ?", change.text);
    if (change.list !== undefined) set("list = ?", change.list);
    // COALESCE keeps the first time: a second tick from a slow phone isn't news.
    if (change.done === true) set("done_at = COALESCE(done_at, ?)", now);
    if (change.done === false) set("done_at = ?", null);
    if (change.deleted === true) set("deleted_at = ?", now);
    if (change.deleted === false) set("deleted_at = ?", null);
    return this.find(id);
  }

  prune(): void {
    const before = new Date(
      this.now().getTime() - KEEP_DELETED_DAYS * 86_400_000,
    );
    this.db
      .prepare("DELETE FROM todos WHERE deleted_at < ?")
      .run(before.toISOString());
  }

  private find(id: string): Todo | undefined {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM todos WHERE id = ?`)
      .get(id) as unknown as Todo | undefined;
  }
}
