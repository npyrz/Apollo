/**
 * What Alexa says back.
 *
 * Fixed phrases, matched by Amazon using alexa/en-US.json, so there's no model
 * to run and the same words always do the same thing. Replies are plain text,
 * never SSML, so a to-do can't smuggle in markup.
 */
import {
  findProject,
  LIGHT_COLORS,
  MAX_SPOKEN_PROMPT_LENGTH,
  type LightColor,
  type LightControl,
  type LightState,
} from "@apollo-hub/shared";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { DoorHub } from "./hub.js";

const MAX_SPOKEN = 5;
const MAX_SPOKEN_LENGTH = 120;

/** What's known so far of a prompt being drafted over several turns. */
const unfinished = z.object({
  project: z.string().optional(),
  prompt: z.string().optional(),
});
type Unfinished = z.infer<typeof unfinished>;

/** Only what's used. Amazon adds fields, and that shouldn't break anything. */
export const alexaRequest = z.object({
  session: z
    .object({
      new: z.boolean(),
      // We sent this, so if it comes back odd it's safe to start over.
      attributes: z
        .object({ draft: unfinished.nullish() })
        .nullish()
        .catch(null),
    })
    .optional(),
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
  /** Set when that's a question about a draft, with what's known so far. */
  asking?: { slot: "project" | "prompt"; draft: Unfinished };
}

const HELP =
  "Say add, then the thing to do. Say draft a prompt, to write one for an agent. Or ask what's on my list, or turn the lights on. What would you like?";
const MORE = "Anything else?";

export async function reply(
  { request, session }: AlexaRequest,
  hub: DoorHub,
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

  const heard = (slot: string) =>
    request.intent?.slots?.[slot]?.value?.trim() || undefined;

  const draft = async (known: Unfinished): Promise<Reply> => {
    const r = await draftPrompt(known, onceId(request.requestId), hub);
    return typeof r === "string" ? answer(r) : r;
  };

  const name = request.intent?.name ?? "";
  const pending = session?.attributes?.draft;
  if (pending && !LEAVING.has(name)) {
    // "Add a print button" is a fine answer to "what should it say?", but
    // Amazon may take it for a to-do. Anything else we can't use, we ask again.
    const item = heard("item");
    const prompt = heard("prompt") ?? (item && `add ${item}`);
    return draft({
      project: heard("project") ?? pending.project,
      prompt: pending.prompt ?? prompt,
    });
  }

  switch (name) {
    case "DraftPromptIntent":
      return draft({ project: heard("project"), prompt: heard("prompt") });
    case "AddTodoIntent": {
      const item = cleanItem(heard("item") ?? "");
      if (!item)
        return {
          say: "I didn't catch what to add. Say add, then the thing to do.",
          listenFor: HELP,
        };
      await hub.add(onceId(request.requestId), item);
      return answer(`I added ${item}.`);
    }
    case "ReadTodayIntent":
      return answer(spokenList(await hub.today()));
    case "SetLightsIntent":
      return answer(await setLights(heard, hub));
    case "ReadLightsIntent":
      return answer(spokenLights(await hub.lights()));
    case "AMAZON.HelpIntent":
      return { say: HELP, listenFor: HELP };
    default:
      if (LEAVING.has(name)) return {};
      return { say: `I can't do that yet. ${HELP}`, listenFor: HELP };
  }
}

const LEAVING = new Set([
  "AMAZON.StopIntent",
  "AMAZON.CancelIntent",
  "AMAZON.NoIntent",
  "AMAZON.NavigateHomeIntent",
]);

/** Saves the draft once it has a project and words. Until then, asks. */
async function draftPrompt(
  known: Unfinished,
  id: string,
  hub: DoorHub,
): Promise<Reply | string> {
  const projects = await hub.projects();
  if (projects.length === 0)
    return "Apollo doesn't know any projects yet. Connect a computer on its System page first.";
  // With only one, there's nothing to ask.
  const named = known.project && cleanProject(known.project);
  const project = named
    ? findProject(projects, named)
    : projects.length === 1
      ? projects[0]
      : undefined;
  const ask = (slot: "project" | "prompt", question: string): Reply => ({
    say: question,
    listenFor: question,
    asking: { slot, draft: { project, prompt: known.prompt } },
  });
  if (!project)
    return ask(
      "project",
      `${named ? `I don't know the project ${shorten(named)}. ` : ""}You have ${listed(projects)}. Which project is it for?`,
    );
  if (!known.prompt)
    return ask("prompt", `What should the prompt for ${project} say?`);
  const text = known.prompt.slice(0, MAX_SPOKEN_PROMPT_LENGTH);
  await hub.draft(id, project, text);
  return `I saved a draft for ${project}: ${shorten(text)}. Press Start in Apollo to run it.`;
}

/** Said when the hub is off, slow or refuses. It may still have got through. */
export const HUB_PROBLEM: Record<"save" | "read" | "lights", string> = {
  save: "Apollo didn't answer, so I can't tell if that was saved. Check it before you try again.",
  read: "Apollo isn't answering. Check that it's running.",
  lights:
    "I couldn't reach the lights through Apollo, so nothing may have changed. Check the Lights panel in Apollo's System page.",
};

/** Words for a colour Amazon heard, in the names the hub accepts. */
const COLOUR_SYNONYMS: Record<string, LightColor> = {
  violet: "purple",
  lilac: "purple",
  aqua: "cyan",
  teal: "cyan",
  gold: "yellow",
  golden: "yellow",
  sky: "blue",
  "sky blue": "blue",
  navy: "blue",
};

export function lightColor(heard: string): LightColor | null {
  const text = heard.trim().toLowerCase().replace(/\s+/g, " ");
  if ((LIGHT_COLORS as readonly string[]).includes(text))
    return text as LightColor;
  return COLOUR_SYNONYMS[text] ?? null;
}

const NOT_SET_UP =
  "The lights aren't set up in Apollo yet. See Connect lights in the Apollo guide.";
const LOCKED =
  "The lights are locked in Apollo, so I can't change them. Unlock them on the Lights panel in Apollo's System page.";

/** One lights change, from whatever slots Amazon filled in the one breath. */
async function setLights(
  heard: (slot: string) => string | undefined,
  hub: DoorHub,
): Promise<string> {
  const control: LightControl = {};
  const power = heard("power")?.trim().toLowerCase();
  if (power === "on" || power === "off") control.power = power === "on";
  const colourHeard = heard("color");
  if (colourHeard) {
    const color = lightColor(colourHeard);
    if (!color)
      return `I don't know a colour called ${shorten(colourHeard.trim())}. Try red, blue, purple, green, pink or white.`;
    control.color = color;
  }
  const brightnessHeard = heard("brightness");
  if (brightnessHeard) {
    const n = Number.parseFloat(brightnessHeard.replace(/[^\d.]/g, ""));
    if (Number.isFinite(n))
      control.brightness = Math.min(100, Math.max(1, Math.round(n)));
  }
  if (
    control.power === undefined &&
    control.color === undefined &&
    control.brightness === undefined
  )
    return "I didn't catch what to do with the lights. Say turn the lights on, make them blue, or dim them to fifty.";
  const current = await hub.lights();
  if (!current.configured) return NOT_SET_UP;
  if (!current.publicAccess) return LOCKED;
  await hub.controlLights(control);
  return `Lights ${describe(control)}.`;
}

/** "on, blue, at 50 percent brightness", from what was asked for. */
function describe(control: LightControl): string {
  const parts: string[] = [];
  if (control.power !== undefined) parts.push(control.power ? "on" : "off");
  if (control.color) parts.push(control.color);
  if (control.brightness !== undefined)
    parts.push(`at ${control.brightness} percent brightness`);
  return parts.join(", ");
}

/** What the lights are doing, not set up, or unreachable. */
export function spokenLights(state: LightState): string {
  if (!state.configured) return NOT_SET_UP;
  if (state.problem)
    return "I couldn't reach the lights. Check the Lights panel in Apollo's System page.";
  if (state.on === null) return "I can't tell whether the lights are on.";
  if (!state.on) return "The lights are off.";
  const parts: string[] = ["on"];
  if (state.color) parts.push(state.color);
  if (state.brightness !== null)
    parts.push(`at ${state.brightness} percent brightness`);
  return `The lights are ${parts.join(", ")}.`;
}

/** Amazon sometimes hears "milk to my list" as the whole thing to do. */
export function cleanItem(heard: string): string {
  return heard
    .trim()
    .replace(/\s+/g, " ")
    .replace(/ (?:to|on) (?:(?:my|the) (?:to[ -]?do )?|today'?s )list$/i, "");
}

/** "The recipes project" is Recipes. */
function cleanProject(heard: string): string {
  return heard.replace(/^(?:the|my) /i, "").replace(/ project$/i, "");
}

export function spokenList(today: readonly string[]): string {
  if (today.length === 0) return count(0);
  return `${count(today.length)} ${listed(today)}.`;
}

/** "a", "a and b", or "a, b, and 3 more". */
function listed(all: readonly string[]): string {
  const items = all.slice(0, MAX_SPOKEN).map(shorten);
  const rest = all.length - items.length;
  if (rest > 0) items.push(`${rest} more`);
  const last = items.pop() ?? "";
  if (items.length < 2) return [...items, last].join(" and ");
  return `${items.join(", ")}, and ${last}`;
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
export function onceId(requestId: string): string {
  const hex = createHash("sha256").update(requestId).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
