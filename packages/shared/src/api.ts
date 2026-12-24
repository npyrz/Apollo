/** What the hub sends and accepts. Times are ISO strings in UTC. */

import type { TvLayout } from "./tv.js";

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
  computers: Computer[];
  /** Waiting first, then working, then the rest, newest first in each. */
  threads: Thread[];
  drafts: Draft[];
  suggestions: Suggestion[];
  /** Work that hasn't happened yet, or that failed. Finished jobs are history. */
  jobs: Job[];
  map: WorkMap;
}

export type ThreadStatus = "waiting" | "working" | "finished" | "stopped";

/** One T3 Code thread, as the companion reports it. Never the conversation. */
export interface ThreadReport {
  id: string;
  project: string;
  title: string;
  link: string | null;
  agent: string;
  status: ThreadStatus;
  /** The agent's last message. Only sent while it's waiting. */
  lastMessage: string | null;
  /** True when it's waiting on one question that a typed reply can answer. */
  canReply: boolean;
  updatedAt: string;
}

export interface Thread extends ThreadReport {
  computer: string;
}

export interface Computer {
  id: string;
  name: string;
  online: boolean;
  lastSeenAt: string | null;
  /** Why it can't reach its agents, in words for a person. */
  problem: string | null;
  projects: string[];
}

/** A spare computer looked after with vm-it. Apollo only checks it and links to it. */
export interface Vm {
  id: string;
  name: string;
  /** Where vm-it's own page opens, such as "http://old-laptop:8420". */
  address: string;
  state: VmState;
}

/** `unchecked` means it has a certificate the hub can't verify. */
export type VmState = "up" | "setup" | "off" | "other" | "unchecked";

/** Something to ask an agent, waiting for someone to press Start. */
export interface Draft {
  id: string;
  project: string;
  text: string;
  from: string;
  createdAt: string;
}

/** The assistants that may suggest things. The front door says which one asked. */
export const CLOUD_ASSISTANTS = ["Claude Duet", "Dot"] as const;

export type CloudAssistant = (typeof CLOUD_ASSISTANTS)[number];

/** A to-do an outside assistant thought of, waiting for someone to accept it. */
export interface Suggestion {
  id: string;
  text: string;
  from: CloudAssistant;
  createdAt: string;
}

export interface Job {
  id: string;
  kind: "start" | "answer";
  /** What it's for, such as "Fix the menu". */
  title: string;
  project: string;
  computer: string;
  threadId: string | null;
  /** `queued` can still be cancelled. `sent` has been handed over. */
  state: "queued" | "sent" | "failed";
  problem: string | null;
  createdAt: string;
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

/** What the companion sends after each look at T3 Code. */
export interface CompanionReport {
  problem: string | null;
  projects: string[];
  /** Null when it couldn't look, which is different from finding none. */
  threads: ThreadReport[] | null;
  results: OrderResult[];
}

/** A job, as handed to the companion. */
export type Order =
  | {
      id: string;
      kind: "start";
      project: string;
      text: string;
      provider: string;
      model: string;
      options: Record<string, string>;
    }
  | { id: string; kind: "answer"; threadId: string; text: string };

export interface OrderResult {
  id: string;
  ok: boolean;
  problem: string | null;
}

/** All the front door may read: what's still to do today, as plain words. */
export interface DoorTodos {
  today: string[];
}

/** The projects a draft can be for. */
export interface DoorProjects {
  projects: string[];
}

/**
 * Colours a light can be set to, by name. These are the names the default
 * Tuya provider (in the hub) and Alexa both use; a custom lights provider
 * gets the same names and answers status in the same words.
 */
export const LIGHT_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
  "magenta",
  "pink",
  "white",
] as const;
export type LightColor = (typeof LIGHT_COLORS)[number];

/** What a light is doing now, in words anyone can use. No ids or keys in here. */
export interface LightState {
  /** False until a provider is set up. `problem` says what's missing. */
  configured: boolean;
  /** The provider in use: "tuya" (the default), "command", or your own name. */
  provider: string;
  on: boolean | null;
  /** A name from LIGHT_COLORS, or null when it can't be told. */
  color: string | null;
  /** 1-100, or null when the light doesn't say. */
  brightness: number | null;
  /** "colour", "white", … only when the light reports one. */
  mode: string | null;
  /**
   * True when anyone (Alexa, or the Discord bot sharing the same lock) may
   * change the lights. False locks them to the signed-in web app. This is
   * the same lock discord-lights keeps in its state file.
   */
  publicAccess: boolean;
  /** Why the light couldn't be reached, in words for a person. */
  problem: string | null;
}

/** A change to make to a light. At least one field is needed. */
export interface LightControl {
  power?: boolean;
  color?: LightColor;
  brightness?: number;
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
  tvLayout: TvLayout;
  devices: Device[];
  history: HistoryEntry[];
}

/** Sent down /api/events. It says what changed, never the data itself. */
export interface LiveMessage {
  changed: "state";
}

export const MAX_TODO_LENGTH = 500;
export const MIN_PASSWORD_LENGTH = 10;
/** An agent's instructions can be long. Still well under the request limit. */
export const MAX_PROMPT_LENGTH = 20_000;
/** Far more than anyone says in one breath, and all the front door may send. */
export const MAX_SPOKEN_PROMPT_LENGTH = 2_000;
export const MAX_LAST_MESSAGE = 1_500;

/**
 * What a provider, model or option may look like. These end up on a command
 * line, so the hub checks them in the Map and the companion checks them again.
 */
export const SLUG = /^[A-Za-z0-9][\w.:/@+[\]-]*$/;
