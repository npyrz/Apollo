import type { TodoList } from "./api.js";

export type Command =
  { kind: "empty" } | { kind: "todo"; text: string; list: TodoList };

/**
 * Reads the one box everything is typed into.
 *
 * Fixed patterns rather than a model: the same words always do the same thing,
 * it answers at once, and it costs nothing. The web app uses this to say what
 * will happen while you type, and the hub uses it to do it, so the two agree.
 */
export function readCommand(input: string): Command {
  const text = input.trim().replace(/\s+/g, " ");
  const later = /^later:\s*(.*)$/i.exec(text);
  if (later) {
    const rest = later[1] ?? "";
    return rest ? { kind: "todo", text: rest, list: "later" } : EMPTY;
  }
  return text ? { kind: "todo", text, list: "today" } : EMPTY;
}

const EMPTY: Command = { kind: "empty" };
