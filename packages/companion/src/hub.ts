import {
  MAX_PROMPT_LENGTH,
  SLUG,
  type CompanionReport,
  type Order,
} from "@apollo-hub/shared";
import { z } from "zod";
import { threadId } from "./t3.js";

const slug = z.string().max(100).regex(SLUG);
const text = z.string().min(1).max(MAX_PROMPT_LENGTH);

/** Checked here too. The hub says what to do, but this computer does it. */
const orders = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({
      id: z.uuid(),
      kind: z.literal("start"),
      project: z.string().max(80),
      text,
      provider: slug,
      model: slug,
      options: z.record(slug, slug),
    }),
    z.strictObject({
      id: z.uuid(),
      kind: z.literal("answer"),
      threadId,
      text,
    }),
  ]),
);

/** The hub turned this computer away, so trying again won't help. */
export class RefusedError extends Error {}

export class HubClient {
  constructor(
    private readonly address: string,
    private readonly key: string,
    /** Hangs up straight away when the companion is told to stop. */
    private readonly stop: AbortSignal = new AbortController().signal,
  ) {}

  async report(report: CompanionReport): Promise<void> {
    await this.call("report", 15_000, {
      method: "POST",
      body: JSON.stringify(report),
      headers: { "content-type": "application/json" },
    });
  }

  /** Returns at once if there's a job, or after `seconds` if there isn't. */
  async orders(seconds: number): Promise<Order[]> {
    const wait = seconds * 1000 + 15_000;
    return orders.parse(await this.call(`orders?wait=${seconds}`, wait));
  }

  private async call(
    path: string,
    timeoutMs: number,
    init: RequestInit = {},
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.address}/api/companion/${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${this.key}` },
        // Following one would hand the key to another address.
        redirect: "error",
        signal: AbortSignal.any([this.stop, AbortSignal.timeout(timeoutMs)]),
      });
    } catch {
      throw new Error(`Can't reach the hub at ${this.address}.`);
    }
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    if (response.ok) return body;
    const why = body?.error ?? `The hub answered ${response.status}.`;
    if (response.status === 401 || response.status === 421)
      throw new RefusedError(why);
    throw new Error(why);
  }
}
