import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cleanItem, reply, spokenList, todoId } from "./alexa.js";

function hub(list: string[] = []) {
  const ids: string[] = [];
  return {
    list,
    ids,
    today: async () => list,
    add: async (id: string, text: string) => {
      ids.push(id);
      list.push(text);
    },
  };
}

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
    const names = model.interactionModel.languageModel.intents.map(
      (i: { name: string }) => i.name,
    );
    for (const name of names) {
      const r = await reply(intent(name, true, "milk"), hub());
      if (name === "AMAZON.FallbackIntent") expect(r.say).toMatch(/can't do/);
      else expect(r.say ?? "").not.toMatch(/can't do/);
    }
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
    expect(todoId("a")).toBe(todoId("a"));
    expect(todoId("a")).not.toBe(todoId("b"));
    for (let i = 0; i < 50; i++)
      expect(z.uuid().safeParse(todoId(String(i))).success).toBe(true);
  });
});
