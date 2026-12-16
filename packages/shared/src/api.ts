/** What the hub sends and accepts. Times are ISO strings in UTC. */

export type TodoList = "today" | "later";

export interface Todo {
  id: string;
  text: string;
  list: TodoList;
  /** Where it came from: "you", or the name of whatever added it. */
  from: string;
  createdAt: string;
  doneAt: string | null;
}

export interface HistoryEntry {
  id: number;
  at: string;
  who: string;
  what: string;
}

export const MAX_TODO_LENGTH = 500;
