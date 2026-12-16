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

export interface SessionInfo {
  /** False until someone has chosen a password. */
  setUp: boolean;
  signedIn: boolean;
}

export interface WikiPage {
  name: string;
  title: string;
  summary: string;
  tokens: number;
  updated: string | null;
}

export interface WikiProblem {
  file: string;
  text: string;
}

export interface WikiInfo {
  folder: string;
  indexTokens: number;
  pages: WikiPage[];
  problems: WikiProblem[];
}

export interface WikiHit {
  name: string;
  title: string;
  line: string;
}

export interface Device {
  id: string;
  name: string;
  lastSeenAt: string;
  current: boolean;
}

export interface HistoryEntry {
  id: number;
  at: string;
  who: string;
  what: string;
}

/** Sent down /api/events. It says what changed, never the data itself. */
export interface LiveMessage {
  changed: "state";
}

export const MAX_TODO_LENGTH = 500;
export const MIN_PASSWORD_LENGTH = 10;
