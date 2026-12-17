import type { DoorTodos } from "@apollo-hub/shared";
import { z } from "zod";

/** Alexa gives up after 8 seconds, and Amazon's own checks use some of them. */
const TIMEOUT_MS = 3_000;

const todos = z.object({ today: z.array(z.string()) });

/** The two things the front door may ask of the hub. */
export interface TodoList {
  today(): Promise<string[]>;
  /** Sending the same `id` again adds nothing. */
  add(id: string, text: string): Promise<void>;
}

export class HubClient implements TodoList {
  constructor(
    private readonly address: string,
    private readonly key: string,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  async today(): Promise<string[]> {
    const body: DoorTodos = todos.parse(await this.call());
    return body.today;
  }

  async add(id: string, text: string): Promise<void> {
    await this.call({
      method: "POST",
      body: JSON.stringify({ id, text }),
      headers: { "content-type": "application/json" },
    });
  }

  private async call(init: RequestInit = {}): Promise<unknown> {
    const response = await fetch(`${this.address}/api/door/todos`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${this.key}` },
      // Following one would hand the key to another address.
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`the hub answered ${response.status}`);
    return response.json();
  }
}
