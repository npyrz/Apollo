import type { TodoList } from "./api.js";

export type Command =
  | { kind: "empty" }
  | { kind: "todo"; text: string; list: TodoList }
  | { kind: "ask"; project: string; text: string }
  | { kind: "unknown-project"; typed: string };

/**
 * Reads the one box everything is typed into.
 *
 * Fixed patterns rather than a model: the same words always do the same thing,
 * it answers at once, and it costs nothing. The web app uses this to say what
 * will happen while you type, and the hub uses it to do it, so the two agree.
 *
 * `projects` are the ones your computers report. With none, "ask Sam: …" is an
 * ordinary to-do, because there is nothing else it could mean.
 */
export function readCommand(
  input: string,
  projects: readonly string[] = [],
): Command {
  // Line breaks matter in an agent's instructions, and nowhere else.
  const ask = /^\s*ask\s+([^:\n]+):([\s\S]*)$/i.exec(input);
  if (ask && projects.length > 0) {
    const typed = (ask[1] ?? "").trim();
    const text = (ask[2] ?? "").trim();
    const project = findProject(projects, typed);
    if (!project) return { kind: "unknown-project", typed };
    return text ? { kind: "ask", project, text } : EMPTY;
  }

  const text = input.trim().replace(/\s+/g, " ");
  const later = /^later:\s*(.*)$/i.exec(text);
  if (later) {
    const rest = later[1] ?? "";
    return rest ? { kind: "todo", text: rest, list: "later" } : EMPTY;
  }
  return text ? { kind: "todo", text, list: "today" } : EMPTY;
}

const EMPTY: Command = { kind: "empty" };

/** "Recipe site", "recipe-site" and "recipesite" are the same project. */
export function findProject(
  projects: readonly string[],
  typed: string,
): string | undefined {
  const squash = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  return projects.find((p) => squash(p) === squash(typed));
}
