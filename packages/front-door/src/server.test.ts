import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { buildDoor, type DoorParts } from "./server.js";
import { amazonVerify } from "./verify.js";

const SKILL = "amzn1.ask.skill.example";
const USER = "amzn1.ask.account.ME";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

let close = async () => {};
afterEach(() => close());

function door(change: Partial<DoorParts> = {}) {
  const log: string[] = [];
  const list = ["buy milk"];
  const app = buildDoor({
    skillId: SKILL,
    account: hash(USER),
    verify: async () => {},
    hub: {
      today: async () => list,
      add: async (_id, text) => void list.push(text),
      projects: async () => ["Recipes"],
      draft: async (_id, project, text) =>
        void list.push(`${project}: ${text}`),
      lights: async () => ({
        configured: true,
        provider: "tuya",
        on: true,
        color: "blue",
        brightness: 60,
        mode: "colour",
        publicAccess: true,
        problem: null,
      }),
      controlLights: async () => ({
        configured: true,
        provider: "tuya",
        on: true,
        color: "blue",
        brightness: 60,
        mode: "colour",
        publicAccess: true,
        problem: null,
      }),
    },
    log: (line) => log.push(line),
    ...change,
  });
  close = () => app.close();
  const post = async (
    body: string,
    type = "application/json",
    url = "/alexa",
  ) => {
    const r = await app.inject({
      method: "POST",
      url,
      body,
      headers: { "content-type": type },
    });
    return { status: r.statusCode, text: r.body };
  };
  return { app, post, log, list };
}

function ask({
  skill = SKILL,
  user = USER as string | null,
  type = "LaunchRequest",
  intent = undefined as unknown,
} = {}): string {
  return JSON.stringify({
    version: "1.0",
    session: { new: true },
    context: {
      System: {
        application: { applicationId: skill },
        user: user === null ? {} : { userId: user },
      },
    },
    request: { type, requestId: "amzn1.echo-api.request.1", intent },
  });
}

describe("who gets an answer", () => {
  it("is the owner", async () => {
    // Amazon's own content type, character set and all.
    const r = await door().post(ask(), "application/json;charset=UTF-8");
    expect(r.status).toBe(200);
    expect(r.text).toContain("You have 1 thing for today");
  });

  it("isn't another account, and the log keeps only its hash", async () => {
    const d = door();
    const other = "amzn1.ask.account.OTHER";
    expect((await d.post(ask({ user: other }))).status).toBe(403);
    expect(d.log.join()).toContain(hash(other));
    expect(d.log.join()).not.toContain("OTHER");
  });

  it("is nobody until an account is set", async () => {
    expect((await door({ account: "" }).post(ask())).status).toBe(403);
  });

  it("isn't a request without an account, or for another skill", async () => {
    const d = door();
    expect((await d.post(ask({ user: null }))).status).toBe(403);
    expect((await d.post(ask({ user: "" }))).status).toBe(403);
    expect((await d.post(ask({ skill: "other" }))).status).toBe(403);
    expect(d.list).toEqual(["buy milk"]);
  });

  it("isn't anyone Amazon didn't sign for", async () => {
    const d = door({ verify: amazonVerify() });
    expect((await d.post(ask())).status).toBe(400);
    // By its words, so this can't pass because the check failed to load.
    const verify = amazonVerify();
    await expect(verify(ask(), {})).rejects.toThrow(/Missing Certificate/);
    await expect(
      verify(ask(), {
        signaturecertchainurl: "https://s3.example.com/echo.api/cert.pem",
        "signature-256": "AAAA",
      }),
    ).rejects.toThrow(/invalid host/);
  });

  it("isn't junk", async () => {
    const { post, app } = door();
    expect((await post("not json")).status).toBe(400);
    expect((await post("null")).status).toBe(403);
    expect((await post("x", "text/plain")).status).toBe(415);
    expect((await post(" ".repeat(70_000))).status).toBe(413);
    expect((await post(ask(), "application/json", "/other")).status).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: "/alexa" })).statusCode,
    ).toBe(404);
  });
});

describe("answering", () => {
  const add = (value: string) =>
    ask({
      type: "IntentRequest",
      intent: { name: "AddTodoIntent", slots: { item: { value } } },
    });

  it("adds a to-do, and keeps what was said out of the log", async () => {
    const d = door();
    const r = JSON.parse((await d.post(add("call the dentist"))).text);
    expect(d.list).toEqual(["buy milk", "call the dentist"]);
    expect(r.response).toEqual({
      outputSpeech: { type: "PlainText", text: "I added call the dentist." },
      shouldEndSession: true,
    });
    expect(d.log).toEqual(["accepted: AddTodoIntent"]);
  });

  it("asks a question the way Amazon expects", async () => {
    const d = door();
    const body = ask({
      type: "IntentRequest",
      intent: { name: "DraftPromptIntent" },
    });
    const r = JSON.parse((await d.post(body)).text);
    const none = { confirmationStatus: "NONE" };
    expect(r.sessionAttributes).toEqual({ draft: { project: "Recipes" } });
    expect(r.response.shouldEndSession).toBe(false);
    expect(r.response.directives).toEqual([
      {
        type: "Dialog.ElicitSlot",
        slotToElicit: "prompt",
        updatedIntent: {
          ...none,
          name: "DraftPromptIntent",
          slots: {
            project: { ...none, name: "project", value: "Recipes" },
            prompt: { ...none, name: "prompt" },
          },
        },
      },
    ]);
  });

  it("forgets a draft once it's saved, so a to-do is a to-do again", async () => {
    const d = door();
    let attributes = {};
    const say = async (name: string, slots: Record<string, unknown> = {}) => {
      const body = JSON.parse(
        ask({ type: "IntentRequest", intent: { name, slots } }),
      );
      body.session = { new: false, attributes };
      const r = JSON.parse((await d.post(JSON.stringify(body))).text);
      // As Amazon does it: what a reply leaves out stays as it was.
      attributes = r.sessionAttributes ?? attributes;
    };
    await say("DraftPromptIntent");
    await say("DraftPromptIntent", { prompt: { value: "fix the menu" } });
    await say("AddTodoIntent", { item: { value: "eggs" } });
    expect(d.list).toEqual(["buy milk", "Recipes: fix the menu", "eggs"]);
  });

  it("says so when the hub doesn't answer", async () => {
    const fail = async () => {
      throw new Error("the hub answered 401");
    };
    const d = door({
      hub: {
        today: fail,
        add: fail,
        projects: fail,
        draft: fail,
        lights: fail,
        controlLights: fail,
      },
    });
    expect((await d.post(add("milk"))).text).toContain("can't tell if that");
    expect((await d.post(ask())).text).toContain("isn't answering");
    expect(d.log).toContain("the hub didn't answer: the hub answered 401");
  });
});
