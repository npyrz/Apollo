import type { LiveMessage } from "@apollo-hub/shared";
import type { ServerResponse } from "node:http";

/**
 * Tells open screens that something changed.
 *
 * It never sends the data. A screen that hears it, or that has just connected,
 * fetches the current state, so one that was offline can't miss anything.
 */
export class Live {
  private readonly open = new Map<ServerResponse, string>();
  private readonly beat: NodeJS.Timeout;

  constructor() {
    // Keeps proxies from closing a quiet connection.
    this.beat = setInterval(() => this.send(": still here\n\n"), 25_000);
    this.beat.unref();
  }

  connect(response: ServerResponse, sessionId: string): void {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    });
    response.write("retry: 2000\n\n");
    this.open.set(response, sessionId);
    response.on("close", () => this.open.delete(response));
  }

  changed(): void {
    const message: LiveMessage = { changed: "state" };
    this.send(`data: ${JSON.stringify(message)}\n\n`);
  }

  /** Signing a device out has to stop its screen too. */
  closeSession(sessionId: string): void {
    for (const [response, id] of this.open)
      if (id === sessionId) response.end();
  }

  close(): void {
    clearInterval(this.beat);
    for (const response of this.open.keys()) response.end();
  }

  private send(text: string): void {
    for (const response of this.open.keys()) response.write(text);
  }
}
