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

/** Everything the main pages show. One request, so a screen can't disagree with itself. */
export interface HubState {
  /** Open to-dos, plus the ones finished today. Oldest first. */
  todos: Todo[];
  /** True when the owner has put a picture at ~/.apollo/header.jpg. */
  hasHeader: boolean;
}

/** Which agent gets which kind of work. Read from the wiki's routes.toml. */
export interface WorkMap {
  agents: MapAgent[];
  work: MapWork[];
  /** Set when the file can't be read, in words for a person. */
  problem: string | null;
}

export interface MapAgent {
  id: string;
  name: string;
  /** Set for an assistant that Apollo can open but not start. */
  link: string | null;
}

export interface MapWork {
  id: string;
  name: string;
  note: string | null;
  agent: string;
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

export interface SystemInfo {
  version: string;
  startedAt: string;
  dataFolder: string;
  lastBackupAt: string | null;
  devices: Device[];
  history: HistoryEntry[];
}

/** Sent down /api/events. It says what changed, never the data itself. */
export interface LiveMessage {
  changed: "state";
}

export const MAX_TODO_LENGTH = 500;
export const MIN_PASSWORD_LENGTH = 10;

/**
 * What a provider, model or option may look like. These end up on a command
 * line, so the hub checks them in the Map and the companion checks them again.
 */
export const SLUG = /^[A-Za-z0-9][\w.:/@+[\]-]*$/;
