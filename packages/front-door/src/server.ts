/**
 * One route, `POST /alexa`. It answers only if Amazon signed the request, it's
 * recent, and it's for this skill and this one Amazon account.
 */
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { alexaRequest, HUB_PROBLEM, reply, type Reply } from "./alexa.js";
import type { TodoList } from "./hub.js";

/** Throws unless Amazon signed exactly this text, a moment ago. */
export type Verify = (
  body: string,
  headers: IncomingHttpHeaders,
) => Promise<void>;

export interface DoorParts {
  skillId: string;
  account: string;
  verify: Verify;
  hub: TodoList;
  /** Never given anything that was said, or anything on the list. */
  log: (line: string) => void;
}

const sender = z.object({
  context: z.object({
    System: z.object({
      application: z.object({ applicationId: z.string() }),
      user: z.object({ userId: z.string().min(1) }),
    }),
  }),
});

export function buildDoor(parts: DoorParts): FastifyInstance {
  const { skillId, account, verify, hub, log } = parts;
  const app = Fastify({ bodyLimit: 64 * 1024, forceCloseConnections: true });
  // The signature covers the exact bytes, so they're checked before parsing.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (_request, body, done) => done(null, body),
  );

  app.post("/alexa", async (request, response) => {
    const refuse = (code: number, why: string) => {
      log(`refused: ${why}`);
      return response.code(code).send();
    };
    if (!Buffer.isBuffer(request.body)) return refuse(415, "not JSON");
    const text = request.body.toString("utf8");
    let body: unknown;
    try {
      await verify(text, request.headers);
      body = JSON.parse(text);
    } catch {
      return refuse(400, "the signature or time is wrong");
    }
    const from = sender.safeParse(body).data?.context.System;
    if (!from) return refuse(403, "it doesn't say who it's from");
    if (from.application.applicationId !== skillId)
      return refuse(403, "another skill");
    // Amazon gives you a new ID if you turn the skill off and on again, so the
    // log has what you need to let it in. The ID itself is never written down.
    const hash = createHash("sha256").update(from.user.userId).digest("hex");
    if (hash !== account) return refuse(403, `another account ${hash}`);

    const parsed = alexaRequest.safeParse(body);
    if (!parsed.success) return refuse(400, "not a request Alexa makes");
    const name = parsed.data.request.intent?.name ?? parsed.data.request.type;
    log(`accepted: ${/^[\w.]{1,80}$/.test(name) ? name : "an odd name"}`);
    try {
      return envelope(await reply(parsed.data, hub));
    } catch (e) {
      log(`the hub didn't answer: ${(e as Error).message}`);
      const kind = name === "AddTodoIntent" ? "add" : "read";
      return envelope({ say: HUB_PROBLEM[kind] });
    }
  });

  app.setNotFoundHandler((_request, response) => response.code(404).send());
  app.setErrorHandler((error: FastifyError, _request, response) => {
    const code = error.statusCode ?? 500;
    log(`refused: ${code}`);
    return response.code(code).send();
  });
  return app;
}

function envelope({ say, listenFor }: Reply) {
  const speech = (text: string) => ({ type: "PlainText", text });
  return {
    version: "1.0",
    response: {
      ...(say ? { outputSpeech: speech(say) } : {}),
      ...(listenFor ? { reprompt: { outputSpeech: speech(listenFor) } } : {}),
      shouldEndSession: listenFor === undefined,
    },
  };
}
