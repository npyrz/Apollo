/**
 * An MCP server for assistants that live in someone else's cloud. Nothing can be
 * sent to them, so they call this when they run.
 *
 * Each assistant has a listener of its own, and that's what says who's asking.
 * Nothing in a request can change whose name goes on a suggestion.
 */
import {
  MAX_SPOKEN_PROMPT_LENGTH,
  MAX_TODO_LENGTH,
  type CloudAssistant,
} from "@apollo-hub/shared";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { AssistantHub } from "./hub.js";

export interface McpParts {
  source: CloudAssistant;
  /**
   * `loopback` asks for no key, so it answers only to this computer's own name.
   * That keeps it shut even if a public address is ever pointed at it.
   * With a key, an empty one refuses everyone.
   */
  guard: "loopback" | { key: string; publicHost: string };
  hub: AssistantHub;
  /** Never given anything an assistant sent, or anything on the list. */
  log: (line: string) => void;
}

const INSTRUCTIONS = `Apollo holds one person's to-do list for today and the names of their coding projects. You can read both and propose things. The person decides.

- Suggesting a to-do does not add it. It waits until they accept it.
- Drafting a prompt does not start an agent. It waits until they read it and press Start.
- Call read_today before you suggest a to-do, so you don't repeat one that's there.
- Call list_projects before you draft a prompt, and use a name from it exactly.

Tell them what you suggested or drafted, and that it's waiting in Apollo. Never say it was added or started.`;

/** Something the assistant can put right. Its message goes back to it. */
class Mistake extends Error {}

export function buildMcp(parts: McpParts): FastifyInstance {
  const { source, guard, log } = parts;
  const app = Fastify({ bodyLimit: 64 * 1024, forceCloseConnections: true });
  app.removeContentTypeParser("text/plain");

  const names = ["127.0.0.1", "localhost"];
  if (guard !== "loopback" && guard.publicHost) names.push(guard.publicHost);

  // Runs before the body is read, so a stranger can't make it do any work.
  app.addHook("onRequest", async (request, reply) => {
    if (request.is404) return reply.code(404).send();
    const refuse = (code: number, why: string) => {
      log(`${source}: refused, ${why}`);
      return reply.code(code).send();
    };
    const { host, origin, authorization } = request.headers;
    // A web page can point its own name at 127.0.0.1, and so reach this through
    // your browser. The name it used gives it away.
    if (!names.includes(nameOf(host)))
      return refuse(403, "not a name it answers to");
    if (origin !== undefined) return refuse(403, "it came from a web page");
    // A plain 401. Naming an OAuth server here would send the assistant looking
    // for a sign-in page that doesn't exist.
    if (guard !== "loopback" && !keyMatches(authorization, guard.key))
      return refuse(401, "no key, or the wrong one");
  });

  app.post("/mcp", async (request, reply) => {
    // A fresh pair each time. The SDK's pair holds one conversation, so sharing
    // it could hand one caller another's answer.
    const server = toolsFor(parts);
    // With no `sessionIdGenerator` it keeps no session, so any request can come
    // first. Duet calls a tool without introducing itself again.
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    reply.hijack();
    reply.raw.once("close", () => void server.close());
    try {
      // The SDK's types don't allow for `exactOptionalPropertyTypes`.
      await server.connect(transport as Transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch {
      log(`${source}: failed`);
      if (!reply.raw.headersSent) reply.raw.writeHead(500);
      reply.raw.end();
    }
  });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    const code = error.statusCode ?? 500;
    log(`${source}: refused, ${code}`);
    return reply.code(code).send();
  });
  return app;
}

function toolsFor({ source, hub, log }: McpParts): McpServer {
  const server = new McpServer(
    { name: "apollo", title: "Apollo", version: "0.1.0" },
    { instructions: INSTRUCTIONS },
  );

  /** Keeps every answer, and every line in the log, in the same shape. */
  const answer = async (tool: string, work: () => Promise<string>) => {
    const say = (text: string, isError: boolean) => ({
      content: [{ type: "text" as const, text }],
      isError,
    });
    try {
      const text = await work();
      log(`${source}: ${tool}, done`);
      return say(text, false);
    } catch (e) {
      if (e instanceof Mistake) {
        log(`${source}: ${tool}, refused`);
        return say(e.message, true);
      }
      log(`${source}: ${tool}, the hub didn't answer: ${(e as Error).message}`);
      return say(
        "Apollo didn't answer, so this may not have worked. Tell the person, and don't keep trying.",
        true,
      );
    }
  };

  const reads = { readOnlyHint: true, openWorldHint: false };
  const proposes = {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  };

  server.registerTool(
    "read_today",
    {
      title: "Read today's to-dos",
      description:
        "Use this to see what's still to do today on the person's Apollo list.",
      inputSchema: {},
      annotations: reads,
    },
    () =>
      answer("read_today", async () => {
        const today = await hub.today();
        return today.length === 0
          ? "Nothing is left to do today."
          : `Still to do today:\n${bullets(today)}`;
      }),
  );

  server.registerTool(
    "suggest_todo",
    {
      title: "Suggest a to-do",
      description:
        "Use this to propose one to-do for today. It isn't added until the person accepts it in Apollo. Suggesting the same one again while it waits does nothing.",
      inputSchema: {
        text: z
          .string()
          .trim()
          .min(1, "The to-do is empty.")
          .max(
            MAX_TODO_LENGTH,
            `That's too long. Keep a to-do under ${MAX_TODO_LENGTH} characters.`,
          )
          .describe("The to-do, as a short line such as “Call the dentist”."),
      },
      annotations: { ...proposes, idempotentHint: true },
    },
    ({ text }) =>
      answer("suggest_todo", async () => {
        await hub.suggest(text, source);
        return "Suggested. It's waiting in Apollo for the person to accept it, and isn't on their list yet.";
      }),
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "Use this to see the coding projects a prompt can be drafted for.",
      inputSchema: {},
      annotations: reads,
    },
    () =>
      answer("list_projects", async () => {
        const projects = await hub.projects();
        return projects.length === 0
          ? "There are no projects to draft for yet."
          : `Projects:\n${bullets(projects)}`;
      }),
  );

  server.registerTool(
    "draft_agent_prompt",
    {
      title: "Draft a prompt for a coding agent",
      description:
        "Use this to write a prompt for a coding agent in one of the person's projects. No agent starts until the person reads it in Apollo and presses Start.",
      inputSchema: {
        project: z
          .string()
          .trim()
          .min(1, "Say which project.")
          .max(80, "That isn't a project's name.")
          .describe("A name from list_projects."),
        text: z
          .string()
          .trim()
          .min(1, "The prompt is empty.")
          .max(
            MAX_SPOKEN_PROMPT_LENGTH,
            `That's too long, and nothing was saved. Keep a prompt under ${MAX_SPOKEN_PROMPT_LENGTH} characters.`,
          )
          .describe("What the agent should do, in full sentences."),
      },
      annotations: proposes,
    },
    ({ project, text }) =>
      answer("draft_agent_prompt", async () => {
        const projects = await hub.projects();
        const found = projects.find(
          (p) => p.toLowerCase() === project.toLowerCase(),
        );
        if (found === undefined)
          throw new Mistake(
            projects.length === 0
              ? "There are no projects to draft for yet, so nothing was saved."
              : `There's no project called that, so nothing was saved. Use one of these:\n${bullets(projects)}`,
          );
        await hub.draft(randomUUID(), found, text, source);
        return `Drafted for ${found}. It's waiting in Apollo, and no agent has started. The person has to read it and press Start.`;
      }),
  );

  return server;
}

const bullets = (lines: readonly string[]) =>
  lines.map((line) => `- ${line}`).join("\n");

/** The name without its port, the way a browser would read it. */
function nameOf(host: string | undefined): string {
  try {
    return new URL(`http://${host ?? ""}`).hostname;
  } catch {
    return "";
  }
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Compares hashes, so how long it takes says nothing about the key. */
function keyMatches(header: string | undefined, key: string): boolean {
  if (key === "" || header === undefined) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${key}`));
}
