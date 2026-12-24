/** Every feature is a route here. The web app has no other way in. */
import {
  CLOUD_ASSISTANTS,
  isTvLayout,
  MAX_LAST_MESSAGE,
  MAX_PROMPT_LENGTH,
  MAX_SPOKEN_PROMPT_LENGTH,
  MAX_TODO_LENGTH,
  MIN_PASSWORD_LENGTH,
  readCommand,
  SLUG,
  LIGHT_COLORS,
  type DoorProjects,
  type DoorTodos,
  type HubState,
  type LightControl,
  type SessionInfo,
  type SystemInfo,
  type TvLayout,
} from "@apollo-hub/shared";
import fastifyStatic from "@fastify/static";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import type { UUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Refusal } from "./agents.js";
import { Agents, firstLine } from "./agents.js";
import type { Auth } from "./auth.js";
import { type SignInResult } from "./auth.js";
import type { Backups } from "./backup.js";
import type { Config } from "./config.js";
import { DashboardSources } from "./dashboard.js";
import { Door } from "./door.js";
import { History } from "./history.js";
import { LightsProblem, lightsFromConfig, type Lights } from "./lights.js";
import { Live } from "./live.js";
import { MapError, RouteMap } from "./map.js";
import { Suggestions } from "./suggestions.js";
import { Todos } from "./todos.js";
import { setTvLayout, tvLayout } from "./tv-settings.js";
import { VERSION } from "./version.js";
import { vmAddress, Vms } from "./vms.js";
import type { Wiki } from "./wiki.js";

declare module "fastify" {
  interface FastifyRequest {
    sessionId: string | undefined;
    computerId: string | undefined;
  }
}

export interface ServerParts {
  config: Config;
  db: DatabaseSync;
  auth: Auth;
  wiki: Wiki;
  backups: Backups;
  /** The built web app. Left out in tests and while developing it. */
  webFolder?: string | undefined;
  now?: () => Date;
  /** The lights, when a test brings its own. Built from config otherwise. */
  lights?: Lights | undefined;
}

const COOKIE = "apollo_session";
/** The only routes that work without signing in. */
const OPEN = new Set([
  "/api/health",
  "/api/session",
  "/api/setup",
  "/api/sign-in",
]);

const todoText = z.string().trim().min(1).max(MAX_TODO_LENGTH);
const list = z.enum(["today", "later"]);
const password = z.string().max(200);
const prompt = z.string().trim().min(1).max(MAX_PROMPT_LENGTH);
const short = z.string().max(300);
const ok = { ok: true };

const lightControl = z.strictObject({
  power: z.boolean().optional(),
  color: z.enum(LIGHT_COLORS).optional(),
  brightness: z.number().int().min(1).max(100).optional(),
});

const report = z.strictObject({
  problem: z.string().max(500).nullable(),
  projects: z.array(z.string().min(1).max(80)).max(50),
  threads: z
    .array(
      z.strictObject({
        id: z.string().max(200).regex(SLUG),
        project: z.string().max(80),
        title: short,
        // Shown as a link, so nothing but a web address may get through.
        link: z.url({ protocol: /^https?$/ }).nullable(),
        agent: z.string().max(80),
        status: z.enum(["waiting", "working", "finished", "stopped"]),
        lastMessage: z.string().max(MAX_LAST_MESSAGE).nullable(),
        canReply: z.boolean(),
        updatedAt: z.iso.datetime(),
      }),
    )
    .max(300)
    .nullable(),
  results: z
    .array(
      z.strictObject({
        id: z.uuid(),
        ok: z.boolean(),
        problem: z.string().max(500).nullable(),
      }),
    )
    .max(100),
});

export function buildServer(parts: ServerParts): FastifyInstance {
  const { config, db, auth, wiki, backups } = parts;
  const now = parts.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const todos = new Todos(db, now);
  const suggestions = new Suggestions(db, now, todos);
  const history = new History(db, now);
  const live = new Live();
  const agents = new Agents(db, now, history, () => live.changed());
  const door = new Door(db);
  const lights = parts.lights ?? lightsFromConfig(config, db);
  const vms = new Vms(db);
  const map = new RouteMap(config.wikiFolder);
  const dashboard = new DashboardSources(config.dashboard);
  const headerFile = join(config.home, "header.jpg");

  const app = Fastify({ bodyLimit: 64 * 1024, forceCloseConnections: true });
  // Browsers let any site post plain text here without asking. JSON they don't.
  app.removeContentTypeParser("text/plain");
  app.decorateRequest("sessionId", undefined);
  app.decorateRequest("computerId", undefined);

  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });

    // A web page elsewhere can point its own name at 127.0.0.1. Answering only
    // to names we know stops it from talking to the hub through your browser.
    const host = (request.headers.host ?? "").toLowerCase();
    if (!isOurs(host, config.addresses))
      return reply.code(421).send({
        error: `Apollo doesn't know the address "${host}". Add it to "addresses" in config.toml and restart the hub.`,
      });

    const { origin } = request.headers;
    const changes = request.method !== "GET" && request.method !== "HEAD";
    if (changes && origin !== undefined && hostOf(origin) !== host)
      return reply.code(403).send({ error: "That came from another website." });

    // The route that matched, not the address as typed: "/%61pi/state" reaches
    // the same route as "/api/state", so it has to meet the same check.
    const route = request.routeOptions.url;
    if (!route?.startsWith("/api/")) return;
    reply.header("cache-control", "no-store");
    // A companion's key opens its own two routes and nothing else, and a
    // browser's sign-in doesn't open those.
    if (route.startsWith("/api/companion/")) {
      request.computerId = agents.checkKey(request.headers.authorization);
      if (request.computerId) return;
      return reply.code(401).send({
        error:
          "The hub doesn't know this key. Add this computer again on the System page.",
      });
    }
    // The front door faces the internet, so its key opens even less.
    if (route.startsWith("/api/door/")) {
      if (door.checkKey(request.headers.authorization)) return;
      return reply.code(401).send({ error: "The hub doesn't know this key." });
    }
    request.sessionId = auth.check(readCookie(request));
    if (!request.sessionId && !OPEN.has(route))
      return reply.code(401).send({ error: "Sign in first." });
  });

  app.setErrorHandler(
    (
      error: FastifyError | Refusal | MapError | z.ZodError,
      _request,
      reply,
    ) => {
      if (error instanceof z.ZodError)
        return reply
          .code(400)
          .send({ error: error.issues[0]?.message ?? "That isn't valid." });
      if (error instanceof MapError)
        return reply.code(409).send({ error: error.message });
      if (error instanceof LightsProblem)
        return reply.code(error.status).send({ error: error.message });
      const code = error.statusCode ?? 500;
      if (code >= 500) console.error(error);
      return reply.code(code).send({
        error: code >= 500 ? "Something went wrong in the hub." : error.message,
      });
    },
  );

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: "There's nothing at that address." }),
  );

  app.get("/api/health", () => ({ app: "apollo", version: VERSION }));

  // Signing in

  app.get("/api/session", (request): SessionInfo => ({
    setUp: auth.isSetUp(),
    signedIn: request.sessionId !== undefined,
  }));

  const finishSignIn = (
    request: FastifyRequest,
    reply: FastifyReply,
    result: SignInResult,
    wrong: string,
  ) => {
    if (result.ok) {
      const secure = request.headers["x-forwarded-proto"] === "https";
      reply.header("set-cookie", cookie(result.token, secure));
      history.add(deviceName(request), "Signed in");
      return ok;
    }
    if (result.reason === "too-many")
      return reply
        .code(429)
        .send({ error: "Too many tries. Wait 5 minutes, then try again." });
    if (result.reason === "already-set-up")
      return reply.code(409).send({ error: "Apollo already has a password." });
    return reply.code(401).send({ error: wrong });
  };

  app.post("/api/setup", async (request, reply) => {
    const body = z
      .strictObject({
        code: z.string().max(20),
        password: password.min(
          MIN_PASSWORD_LENGTH,
          `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
        ),
      })
      .parse(request.body);
    const result = await auth.setUp(
      body.code,
      body.password,
      deviceName(request),
    );
    return finishSignIn(
      request,
      reply,
      result,
      "That isn't the code in the hub's window.",
    );
  });

  app.post("/api/sign-in", async (request, reply) => {
    const body = z.strictObject({ password }).parse(request.body);
    const result = await auth.signIn(body.password, deviceName(request));
    return finishSignIn(request, reply, result, "That password isn't right.");
  });

  app.delete<{ Params: { id: string } }>(
    "/api/devices/:id",
    (request, reply) => {
      const id =
        request.params.id === "current"
          ? (request.sessionId ?? "")
          : request.params.id;
      if (!auth.signOut(id))
        return reply.code(404).send({ error: "That device is already gone." });
      live.closeSession(id);
      if (id === request.sessionId)
        reply.header("set-cookie", cookie("", false));
      return ok;
    },
  );

  // Live state

  app.get("/api/state", async (): Promise<HubState> => ({
    todos: todos.list(),
    hasHeader: existsSync(headerFile),
    ...agents.view(),
    suggestions: suggestions.list(),
    map: await map.view(),
  }));

  app.get("/api/dashboard", () => dashboard.snapshot());

  app.get<{ Params: { name: string } }>(
    "/api/dashboard/image/:name",
    async (request, reply) => {
      const image = await dashboard.image(request.params.name);
      if (!image) return reply.callNotFound();
      return reply.type("image/png").send(image);
    },
  );

  app.get("/api/events", (request, reply) => {
    reply.hijack();
    live.connect(reply.raw, request.sessionId ?? "");
  });

  app.get("/api/header.jpg", async (_request, reply) => {
    if (!existsSync(headerFile)) return reply.callNotFound();
    return reply.type("image/jpeg").send(await readFile(headerFile));
  });

  // To-dos

  app.post("/api/command", (request, reply) => {
    const { text } = z
      .strictObject({ text: z.string().max(MAX_PROMPT_LENGTH + 200) })
      .parse(request.body);
    const projects = agents.projects();
    const command = readCommand(text, projects);
    if (command.kind === "empty")
      return reply.code(400).send({ error: "Type something first." });
    if (command.kind === "unknown-project")
      return reply.code(400).send({
        error: `There's no project called "${command.typed}". Try ${projects.join(", ")}.`,
      });
    if (command.kind === "ask")
      return {
        draft: agents.addDraft(
          command.project,
          prompt.parse(command.text),
          "you",
        ),
      };
    const todo = todos.add(todoText.parse(command.text), command.list, "you");
    live.changed();
    return { todo };
  });

  app.patch<{ Params: { id: string } }>("/api/todos/:id", (request, reply) => {
    const change = z
      .strictObject({
        text: todoText.optional(),
        list: list.optional(),
        done: z.boolean().optional(),
        deleted: z.boolean().optional(),
      })
      .parse(request.body);
    const todo = todos.change(request.params.id, change);
    if (!todo)
      return reply.code(404).send({ error: "That to-do is already gone." });
    live.changed();
    return { todo };
  });

  type ById = { Params: { id: string } };

  // What an outside assistant suggested

  app.post<ById>("/api/suggestions/:id/accept", (request) => {
    const { text, from } = suggestions.accept(request.params.id);
    history.add(deviceName(request), `Added “${firstLine(text)}” from ${from}`);
    live.changed();
    return ok;
  });

  app.delete<ById>("/api/suggestions/:id", (request) => {
    const { text, from } = suggestions.dismiss(request.params.id);
    history.add(
      deviceName(request),
      `Dismissed “${firstLine(text)}” from ${from}`,
    );
    live.changed();
    return ok;
  });

  // Agents

  app.post<ById>("/api/drafts/:id/start", async (request) => {
    const body = z
      .strictObject({ text: prompt, work: short })
      .parse(request.body);
    const agent = await map.agentFor(body.work);
    agents.startDraft(request.params.id, body.text, agent, deviceName(request));
    return ok;
  });

  app.delete<ById>("/api/drafts/:id", (request) => {
    agents.discardDraft(request.params.id);
    return ok;
  });

  app.post<ById>("/api/threads/:id/answer", (request) => {
    const body = z.strictObject({ text: prompt }).parse(request.body);
    agents.answer(request.params.id, body.text, deviceName(request));
    return ok;
  });

  app.delete<ById>("/api/jobs/:id", (request) => {
    agents.dropJob(request.params.id);
    return ok;
  });

  app.post<ById>("/api/jobs/:id/redraft", (request) => {
    agents.redraft(request.params.id);
    return ok;
  });

  app.put<ById>("/api/map/:id", async (request) => {
    const body = z.strictObject({ agent: short }).parse(request.body);
    const name = await map.assign(request.params.id, body.agent);
    history.add(
      deviceName(request),
      `Sent “${request.params.id}” work to ${name}`,
    );
    live.changed();
    return ok;
  });

  // Computers

  app.post("/api/computers", (request) => {
    const { name } = z
      .strictObject({
        name: z.string().trim().min(1, "Give it a name.").max(40),
      })
      .parse(request.body);
    const added = agents.addComputer(name);
    history.add(deviceName(request), `Added the computer ${name}`);
    return added;
  });

  app.delete<ById>("/api/computers/:id", (request) => {
    const name = agents.removeComputer(request.params.id);
    history.add(deviceName(request), `Removed the computer ${name}`);
    return ok;
  });

  // Spare computers looked after with vm-it

  app.get("/api/vms", () => vms.list());

  app.post("/api/vms", (request, reply) => {
    const body = z
      .strictObject({
        name: z.string().trim().min(1, "Give it a name.").max(40),
        address: z.string().max(200),
      })
      .parse(request.body);
    const address = vmAddress(body.address);
    if (!address)
      return reply.code(400).send({
        error:
          'Use the address vm-it opens at, such as "old-laptop" or "http://old-laptop:8420".',
      });
    if (!vms.add(body.name, address))
      return reply
        .code(409)
        .send({ error: `You already have one called ${body.name}.` });
    history.add(deviceName(request), `Added the VM ${body.name}`);
    return ok;
  });

  app.delete<ById>("/api/vms/:id", (request, reply) => {
    const name = vms.remove(request.params.id);
    if (name === undefined)
      return reply.code(404).send({ error: "That VM is already gone." });
    history.add(deviceName(request), `Removed the VM ${name}`);
    return ok;
  });

  // Lights. Signed in here; the front door gets its smaller set below.
  // The lock stops Alexa (and a Discord bot sharing the state file), never
  // the signed-in owner, who can always change it and unlock it again.

  app.get("/api/lights", () => lights.state());

  app.post("/api/lights/control", async (request) => {
    const control = lightControl.parse(request.body) as LightControl;
    const state = await lights.control(control);
    history.add(deviceName(request), spokenControl(control));
    return state;
  });

  app.post("/api/lights/access", async (request) => {
    const { publicAccess } = z
      .strictObject({ publicAccess: z.boolean() })
      .parse(request.body);
    lights.setPublicAccess(publicAccess);
    history.add(
      deviceName(request),
      publicAccess ? "Unlocked the lights" : "Locked the lights",
    );
    return lights.state();
  });

  app.post("/api/companion/report", { bodyLimit: 1024 * 1024 }, (request) => {
    agents.report(request.computerId ?? "", report.parse(request.body));
    return ok;
  });

  app.get<{ Querystring: { wait?: string } }>(
    "/api/companion/orders",
    (request, reply) => {
      const seconds = Math.min(
        Math.max(Number(request.query.wait) || 0, 0),
        30,
      );
      const gone = new AbortController();
      reply.raw.once("close", () => gone.abort());
      return agents.waitForOrders(
        request.computerId ?? "",
        seconds * 1000,
        gone.signal,
      );
    },
  );

  // The front door. Only words go out, with no ids, so it can't change a to-do,
  // and it can't see, start or discard a draft, or accept a suggestion.

  app.get("/api/door/todos", (): DoorTodos => ({
    today: todos
      .list()
      .filter((x) => x.list === "today" && x.doneAt === null)
      .map((x) => x.text),
  }));

  app.post("/api/door/todos", (request) => {
    const body = z
      .strictObject({ id: z.uuid(), text: todoText })
      .parse(request.body);
    // Added as it is, never read as a command: "ask …" must not make a draft.
    todos.add(body.text, "today", "Alexa", body.id as UUID);
    live.changed();
    return ok;
  });

  // An outside assistant isn't you, so what it sends waits for you to accept it.
  app.post("/api/door/suggestions", (request) => {
    const body = z
      .strictObject({
        id: z.uuid().optional(),
        text: todoText,
        source: z.enum(CLOUD_ASSISTANTS),
      })
      .parse(request.body);
    if (suggestions.add(body.text, body.source, body.id)) live.changed();
    return ok;
  });

  app.get("/api/door/projects", (): DoorProjects => ({
    projects: agents.projects(),
  }));

  // A draft waits under "Needs you". Only a person pressing Start runs it.
  app.post("/api/door/drafts", (request, reply) => {
    const body = z
      .strictObject({
        id: z.uuid(),
        project: z.string().max(80),
        text: z.string().trim().min(1).max(MAX_SPOKEN_PROMPT_LENGTH),
        // A front door from before there were assistants doesn't say.
        source: z.enum(["Alexa", ...CLOUD_ASSISTANTS]).default("Alexa"),
      })
      .parse(request.body);
    if (!agents.projects().includes(body.project))
      return reply.code(409).send({ error: "There's no project called that." });
    agents.addDraft(body.project, body.text, body.source, body.id);
    return ok;
  });

  // Lights by voice. The door's key opens these and nothing else about
  // lights: no settings, no lock change, and not while locked.
  app.get("/api/door/lights", () => lights.state());

  app.post("/api/door/lights/control", async (request) => {
    const control = lightControl.parse(request.body) as LightControl;
    return lights.control(control, true);
  });

  // Wiki

  app.get("/api/wiki", () => wiki.info());

  app.get<{ Querystring: { q?: string } }>("/api/wiki/search", (request) =>
    wiki.search(String(request.query.q ?? "").slice(0, 200)),
  );

  app.get<{ Params: { name: string } }>(
    "/api/wiki/pages/:name",
    async (request, reply) => {
      const text = await wiki.page(request.params.name);
      if (text === undefined)
        return reply.code(404).send({ error: "There's no page called that." });
      return { text };
    },
  );

  // System

  app.get("/api/system", (request): SystemInfo => ({
    version: VERSION,
    startedAt,
    dataFolder: config.home,
    lastBackupAt: backups.lastAt(),
    tvLayout: tvLayout(db),
    devices: auth.devices(request.sessionId),
    history: history.latest(30),
  }));

  app.put("/api/system/tv/layout", (request) => {
    const { layout } = z
      .strictObject({ layout: z.custom<TvLayout>(isTvLayout) })
      .parse(request.body);
    setTvLayout(db, layout);
    return { layout };
  });

  if (parts.webFolder)
    void app.register(fastifyStatic, { root: parts.webFolder });

  const watch = setInterval(() => agents.checkOnline(), 10_000);
  watch.unref();

  // Open screens hold their connection forever, so they have to be let go
  // before the server will finish closing.
  app.addHook("preClose", async () => {
    clearInterval(watch);
    live.close();
    agents.close();
  });

  return app;
}

/** "Set the lights to blue at 50%." Enough for the history list. */
function spokenControl(control: LightControl): string {
  const parts: string[] = [];
  if (control.power !== undefined) parts.push(control.power ? "on" : "off");
  if (control.color) parts.push(control.color);
  if (control.brightness !== undefined)
    parts.push(`${control.brightness}% brightness`);
  return `Set the lights: ${parts.join(", ")}`;
}

function isOurs(host: string, addresses: readonly string[]): boolean {
  const name = host.replace(/:\d+$/, "");
  return (
    name === "localhost" ||
    name === "127.0.0.1" ||
    addresses.includes(host) ||
    addresses.includes(name)
  );
}

function hostOf(origin: string): string | undefined {
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

function readCookie(request: FastifyRequest): string | undefined {
  for (const pair of (request.headers.cookie ?? "").split(";")) {
    const [name, value] = pair.trim().split("=", 2);
    if (name === COOKIE) return value;
  }
  return undefined;
}

function cookie(token: string, secure: boolean): string {
  const age = token ? 400 * 86_400 : 0;
  return `${COOKIE}=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

/** "Chrome on Windows". Enough to recognise a device in a list. */
export function deviceName(request: FastifyRequest): string {
  const agent = request.headers["user-agent"] ?? "";
  const find = (pairs: readonly (readonly [RegExp, string])[]) =>
    pairs.find(([pattern]) => pattern.test(agent))?.[1];
  const browser = find([
    [/Edg\//, "Edge"],
    [/Firefox\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  const system = find([
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/Mac OS X/, "Mac"],
    [/Linux/, "Linux"],
  ]);
  return browser && system ? `${browser} on ${system}` : "Unknown device";
}
