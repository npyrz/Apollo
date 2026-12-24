import { readFileSync } from "node:fs";
import type { LightControl, LightState } from "@apollo-hub/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  alexaRequest,
  cleanItem,
  lightColor,
  reply,
  spokenLights,
  spokenList,
  onceId,
} from "./alexa.js";

function hub(list: string[] = [], projects = ["Recipes"]) {
  const ids: string[] = [];
  const drafts: string[][] = [];
  const controls: LightControl[] = [];
  const state: LightState = {
    configured: true,
    provider: "tuya",
    on: false,
    color: null,
    brightness: null,
    mode: null,
    publicAccess: true,
    problem: null,
  };
  return {
    list,
    ids,
    drafts,
    controls,
    state,
    projects: async () => projects,
    draft: async (id: string, project: string, text: string) => {
      ids.push(id);
      drafts.push([project, text]);
    },
    today: async () => list,
    add: async (id: string, text: string) => {
      ids.push(id);
      list.push(text);
    },
    lights: async () => state,
    controlLights: async (control: LightControl) => {
      controls.push(control);
      return state;
    },
  };
}

const lightsIntent = (
  slots: Record<string, string>,
  name = "SetLightsIntent",
) =>
  alexaRequest.parse({
    session: { new: true },
    request: {
      type: "IntentRequest",
      requestId: "lights-1",
      intent: {
        name,
        slots: Object.fromEntries(
          Object.entries(slots).map(([k, value]) => [k, { value }]),
        ),
      },
    },
  });

const intent = (name: string, isNew = true, item?: string) => ({
  session: { new: isNew },
  request: {
    type: "IntentRequest",
    requestId: "amzn1.echo-api.request.1",
    intent: { name, slots: { item: { value: item } } },
  },
});

describe("a conversation", () => {
  it("ends after a one-sentence request, and stays open after opening", async () => {
    const h = hub();
    expect(await reply(intent("AddTodoIntent", true, "milk"), h)).toEqual({
      say: "I added milk.",
    });
    expect(await reply(intent("AddTodoIntent", false, "eggs"), h)).toEqual({
      say: "I added eggs. Anything else?",
      listenFor: "Anything else?",
    });
    expect(await reply(intent("AMAZON.NoIntent", false), h)).toEqual({});
  });

  it("asks again when it heard nothing to add", async () => {
    const h = hub();
    for (const heard of [undefined, "  "]) {
      const r = await reply(intent("AddTodoIntent", true, heard), h);
      expect(r.say).toMatch(/didn't catch/);
      expect(r.listenFor).toBeDefined();
    }
    expect(h.list).toEqual([]);
  });

  it("says nothing when the session is over", async () => {
    const over = { request: { type: "SessionEndedRequest", requestId: "1" } };
    expect(await reply(over, hub())).toEqual({});
  });

  it("has an answer for every phrase in the skill, and only those", async () => {
    const file = new URL("../alexa/en-US.json", import.meta.url);
    const model = JSON.parse(readFileSync(file, "utf8"));
    const { languageModel, dialog } = model.interactionModel;
    const names = languageModel.intents.map((i: { name: string }) => i.name);
    // Amazon refuses a question about an intent that has no dialog.
    expect(dialog.intents[0].name).toBe("DraftPromptIntent");
    for (const name of names) {
      const r = await reply(intent(name, true, "milk"), hub());
      if (name === "AMAZON.FallbackIntent") expect(r.say).toMatch(/can't do/);
      else expect(r.say ?? "").not.toMatch(/can't do/);
    }
  });
});

describe("drafting a prompt", () => {
  /** Talks to it the way Amazon does, handing back what the last reply said. */
  function talk(h: ReturnType<typeof hub>) {
    let attributes: unknown;
    let turn = 0;
    return async (name: string, slots: Record<string, string> = {}) => {
      const request = alexaRequest.parse({
        session: { new: turn === 0, ...(attributes ? { attributes } : {}) },
        request: {
          type: "IntentRequest",
          requestId: `request ${turn++}`,
          intent: {
            name,
            slots: Object.fromEntries(
              Object.entries(slots).map(([k, value]) => [k, { value }]),
            ),
          },
        },
      });
      const r = await reply(request, h);
      attributes = r.asking ? { draft: r.asking.draft } : undefined;
      return r;
    };
  }

  it("asks what it should say, then saves it for you to start", async () => {
    const h = hub();
    const say = talk(h);
    const first = await say("DraftPromptIntent");
    expect(first.say).toBe("What should the prompt for Recipes say?");
    expect(first.asking?.slot).toBe("prompt");
    expect(h.drafts).toEqual([]);
    const second = await say("DraftPromptIntent", { prompt: "fix the menu" });
    expect(second.say).toBe(
      "I saved a draft for Recipes: fix the menu. Press Start in Apollo to run it. Anything else?",
    );
    expect(h.drafts).toEqual([["Recipes", "fix the menu"]]);
  });

  it("takes it all in one breath when there's one project", async () => {
    const h = hub();
    const r = await talk(h)("DraftPromptIntent", { prompt: "fix the menu" });
    expect(r.listenFor).toBeUndefined();
    expect(h.drafts).toEqual([["Recipes", "fix the menu"]]);
  });

  it("asks which project, and keeps what you already said", async () => {
    const h = hub([], ["Recipe site", "Garden"]);
    const say = talk(h);
    expect((await say("DraftPromptIntent", { prompt: "fix it" })).say).toBe(
      "You have Recipe site and Garden. Which project is it for?",
    );
    const wrong = await say("DraftPromptIntent", { project: "piano" });
    expect(wrong.say).toMatch(/^I don't know the project piano\. You have/);
    await say("DraftPromptIntent", { project: "the recipe-site project" });
    expect(h.drafts).toEqual([["Recipe site", "fix it"]]);
  });

  it("knows an answer that sounds like a to-do is still the answer", async () => {
    const h = hub();
    const say = talk(h);
    await say("DraftPromptIntent");
    await say("AddTodoIntent", { item: "a print button" });
    expect(h.drafts).toEqual([["Recipes", "add a print button"]]);
    expect(h.list).toEqual([]);
    // And once it's saved, a to-do is a to-do again.
    await say("AddTodoIntent", { item: "milk" });
    expect(h.list).toEqual(["milk"]);
  });

  it("asks again when the answer makes no sense, and stops when told", async () => {
    const h = hub();
    const say = talk(h);
    await say("DraftPromptIntent");
    for (const name of ["AMAZON.FallbackIntent", "ReadTodayIntent"])
      expect((await say(name)).asking?.slot).toBe("prompt");
    expect(
      (await say("DraftPromptIntent", { prompt: " " })).asking,
    ).toBeDefined();
    expect(await say("AMAZON.CancelIntent")).toEqual({});
    expect(h.drafts).toEqual([]);
  });

  it("says so when no computer is connected", async () => {
    const r = await talk(hub([], []))("DraftPromptIntent", { prompt: "hi" });
    expect(r.say).toMatch(/doesn't know any projects/);
  });

  it("starts over if what comes back is odd", () => {
    const odd = {
      session: { new: false, attributes: { draft: 5 } },
      request: { type: "LaunchRequest", requestId: "1" },
    };
    expect(alexaRequest.parse(odd).session?.attributes).toBeNull();
  });
});

describe("the lights", () => {
  it("turns them on, changes colour and dims, in one breath", async () => {
    const h = hub();
    const r = await reply(
      lightsIntent({ power: "on", color: "violet", brightness: "50" }),
      h,
    );
    expect(h.controls).toEqual([
      { power: true, color: "purple", brightness: 50 },
    ]);
    expect(r.say).toBe("Lights on, purple, at 50 percent brightness.");
  });

  it("clamps brightness and knows colour words", async () => {
    const h = hub();
    await reply(lightsIntent({ brightness: "150" }), h);
    expect(h.controls).toEqual([{ brightness: 100 }]);
    expect(lightColor(" GOLD ")).toBe("yellow");
    expect(lightColor("chartreuse")).toBeNull();
  });

  it("asks again when nothing usable was heard", async () => {
    const h = hub();
    const r = await reply(lightsIntent({}), h);
    expect(r.say).toMatch(/didn't catch/);
    expect(h.controls).toEqual([]);
  });

  it("says so, without changing anything, when locked or not set up", async () => {
    const locked = hub();
    locked.state.publicAccess = false;
    expect((await reply(lightsIntent({ power: "on" }), locked)).say).toMatch(
      /locked/,
    );
    expect(locked.controls).toEqual([]);

    const bare = hub();
    bare.state.configured = false;
    expect((await reply(lightsIntent({ power: "on" }), bare)).say).toMatch(
      /aren't set up/,
    );
    expect(bare.controls).toEqual([]);
  });

  it("reads the lights back", async () => {
    const h = hub();
    h.state.on = true;
    h.state.color = "blue";
    h.state.brightness = 60;
    const r = await reply(lightsIntent({}, "ReadLightsIntent"), h);
    expect(r.say).toBe("The lights are on, blue, at 60 percent brightness.");
    expect(spokenLights({ ...h.state, on: false })).toBe("The lights are off.");
    expect(spokenLights({ ...h.state, configured: false, on: null })).toMatch(
      /aren't set up/,
    );
  });
});

describe("words", () => {
  it.each([
    ["milk to my list", "milk"],
    ["milk on the to do list", "milk"],
    ["bread  to today's list", "bread"],
    ["send the guest list", "send the guest list"],
    ["reply to my boss", "reply to my boss"],
  ])("hears %j as %j", (heard, item) => expect(cleanItem(heard)).toBe(item));

  it("reads a short list, and the start of a long one", () => {
    expect(spokenList([])).toBe("Nothing is left on today's list.");
    expect(spokenList(["milk"])).toBe("You have 1 thing for today. milk.");
    expect(spokenList(["a", "b", "c"])).toBe(
      "You have 3 things for today. a, b, and c.",
    );
    expect(spokenList(["a", "b", "c", "d", "e", "f", "g"])).toBe(
      "You have 7 things for today. a, b, c, d, e, and 2 more.",
    );
    expect(spokenList(["x".repeat(500)]).length).toBeLessThan(200);
  });

  it("gives one request one ID that the hub accepts", () => {
    expect(onceId("a")).toBe(onceId("a"));
    expect(onceId("a")).not.toBe(onceId("b"));
    for (let i = 0; i < 50; i++)
      expect(z.uuid().safeParse(onceId(String(i))).success).toBe(true);
  });
});
