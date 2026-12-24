/**
 * What the front door listens on. Every one is on this machine only. The link
 * brings in Amazon and Claude, and OpenAI's tunnel brings in Dot.
 */
import type { FastifyInstance } from "fastify";
import type { DoorConfig } from "./config.js";
import type { AssistantHub, DoorHub } from "./hub.js";
import { buildMcp } from "./mcp.js";
import { buildDoor, type Verify } from "./server.js";

export interface Listener {
  name: "Alexa" | "Claude Duet" | "Dot";
  app: FastifyInstance;
  port: number;
}

export function listeners(
  config: DoorConfig,
  hub: DoorHub & AssistantHub,
  verify: Verify,
  log: (line: string) => void,
): Listener[] {
  const { port, skillId, account, mcp } = config;
  const list: Listener[] = [];
  if (skillId !== null)
    list.push({
      name: "Alexa",
      app: buildDoor({ skillId, account, verify, hub, log }),
      port,
    });
  list.push({
    name: "Claude Duet",
    app: buildMcp({
      source: "Claude Duet",
      guard: { key: mcp.key, publicHost: mcp.host },
      hub,
      log,
    }),
    port: mcp.port,
  });
  // This one asks for no key, so it's only there if you use OpenAI's tunnel.
  if (mcp.tunnelPort !== null)
    list.push({
      name: "Dot",
      app: buildMcp({ source: "Dot", guard: "loopback", hub, log }),
      port: mcp.tunnelPort,
    });
  return list;
}
