/**
 * What Alexa says back.
 *
 * Fixed phrases, matched by Amazon using alexa/en-US.json, so there's no model
 * to run and the same words always do the same thing. Replies are plain text,
 * never SSML, so a to-do can't smuggle in markup.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { TodoList } from "./hub.js";

const MAX_SPOKEN = 5;
const MAX_SPOKEN_LENGTH = 120;

/** Only what's used. Amazon adds fields, and that shouldn't break anything. */
export const alexaRequest = z.object({
  session: z.object({ new: z.boolean() }).optional(),
  request: z.object({
    type: z.string(),
    requestId: z.string().min(1),
    intent: z
      .object({
        name: z.string(),
        slots: z
          .record(z.string(), z.object({ value: z.string().optional() }))
          .optional(),
      })
      .optional(),
  }),
});
export type AlexaRequest = z.infer<typeof alexaRequest>;

export interface Reply {
  /** Left out to say nothing. */
  say?: string;
  /** Set to keep listening. Said if nobody answers. */
  listenFor?: string;
}

const HELP =
  "Say add, then the thing to do. Or ask, what's on my list? What would you like?";
const MORE = "Anything else?";

export async function reply(
  { request, session }: AlexaRequest,
  hub: TodoList,
): Promise<Reply> {
  if (request.type === "LaunchRequest") {
    const today = await hub.today();
    return {
      say: `Apollo Desk. ${count(today.length)} What would you like?`,
      listenFor: HELP,
    };
  }
  if (request.type !== "IntentRequest") return {};

  // "Alexa, ask Apollo Desk to add milk" is done once it's answered. After
  // "open Apollo Desk" there may be more to come.
  const oneShot = session?.new !== false;
  const answer = (say: string): Reply =>
    oneShot ? { say } : { say: `${say} ${MORE}`, listenFor: MORE };

  switch (request.intent?.name) {
    case "AddTodoIntent": {
      const item = cleanItem(request.intent.slots?.["item"]?.value ?? "");
      if (!item)
        return {
          say: "I didn't catch what to add. Say add, then the thing to do.",
          listenFor: HELP,
        };
      await hub.add(todoId(request.requestId), item);
      return answer(`I added ${item}.`);
    }
    case "ReadTodayIntent":
      return answer(spokenList(await hub.today()));
    case "AMAZON.HelpIntent":
      return { say: HELP, listenFor: HELP };
    case "AMAZON.StopIntent":
    case "AMAZON.CancelIntent":
    case "AMAZON.NoIntent":
    case "AMAZON.NavigateHomeIntent":
      return {};
    default:
      return { say: `I can't do that yet. ${HELP}`, listenFor: HELP };
  }
}

/** Said when the hub is off, slow or refuses. It may still have got through. */
export const HUB_PROBLEM: Record<"add" | "read", string> = {
  add: "Your to-do list didn't answer, so I can't tell if that was saved. Check Apollo before you try again.",
  read: "Your to-do list isn't answering. Check that Apollo is running.",
};

/** Amazon sometimes hears "milk to my list" as the whole thing to do. */
export function cleanItem(heard: string): string {
  return heard
    .trim()
    .replace(/\s+/g, " ")
    .replace(/ (?:to|on) (?:(?:my|the) (?:to[ -]?do )?|today'?s )list$/i, "");
}

export function spokenList(today: readonly string[]): string {
  const items = today.slice(0, MAX_SPOKEN).map(shorten);
  const rest = today.length - items.length;
  if (rest > 0) items.push(`${rest} more`);
  const last = items.pop();
  if (last === undefined) return count(0);
  const all = items.length > 0 ? `${items.join(", ")}, and ${last}` : last;
  return `${count(today.length)} ${all}.`;
}

function count(n: number): string {
  if (n === 0) return "Nothing is left on today's list.";
  return `You have ${n} ${n === 1 ? "thing" : "things"} for today.`;
}

function shorten(text: string): string {
  return text.length > MAX_SPOKEN_LENGTH
    ? `${text.slice(0, MAX_SPOKEN_LENGTH).trimEnd()}…`
    : text;
}

/** The same request always makes the same ID, so a repeat can't add twice. */
export function todoId(requestId: string): string {
  const hex = createHash("sha256").update(requestId).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
