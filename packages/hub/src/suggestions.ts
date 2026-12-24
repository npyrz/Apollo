/**
 * To-dos that an outside assistant thought of.
 *
 * They wait under "Needs you" and aren't on any list. Only a signed-in person
 * can put one there, so nothing an assistant was tricked into writing gets past
 * you.
 */
import type { CloudAssistant, Suggestion } from "@apollo-hub/shared";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Refusal } from "./agents.js";
import { inTransaction } from "./db.js";
import type { Todos } from "./todos.js";

const COLUMNS = "id, text, source AS 'from', created_at AS createdAt";

export class Suggestions {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date,
    private readonly todos: Todos,
  ) {}

  list(): Suggestion[] {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM suggestions ORDER BY seq`)
      .all() as unknown as Suggestion[];
  }

  /**
   * False when it's already waiting. Assistants run again and again without
   * remembering the last time, so the same words from the same one count once.
   */
  add(text: string, from: CloudAssistant, id: string = randomUUID()): boolean {
    const added = this.db
      .prepare(
        "INSERT INTO suggestions (id, text, source, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .run(id, text, from, this.now().toISOString());
    return added.changes > 0;
  }

  /** The one way a suggestion becomes a to-do: a person accepting it. */
  accept(id: string): Suggestion {
    return inTransaction(this.db, () => {
      const suggestion = this.take(id);
      // Added as it is, never read as a command: "ask …" must not make a draft.
      // It gets its own id, as the assistant's could clash with another to-do's.
      this.todos.add(suggestion.text, "today", suggestion.from);
      return suggestion;
    });
  }

  dismiss(id: string): Suggestion {
    return this.take(id);
  }

  private take(id: string): Suggestion {
    const row = this.db
      .prepare(`DELETE FROM suggestions WHERE id = ? RETURNING ${COLUMNS}`)
      .get(id);
    if (!row) throw new Refusal(404, "That suggestion is already gone.");
    return row as unknown as Suggestion;
  }
}
