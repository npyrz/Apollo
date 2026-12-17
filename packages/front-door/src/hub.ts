import type {
  DoorProjects,
  DoorTodos,
  LightControl,
  LightState,
} from "@apollo-hub/shared";
import { z } from "zod";

/** Alexa gives up after 8 seconds, and Amazon's own checks use some of them. */
const TIMEOUT_MS = 3_000;

const todos = z.object({ today: z.array(z.string()) });
const projects = z.object({ projects: z.array(z.string()) });
const lightState = z.object({
  configured: z.boolean(),
  provider: z.string(),
  on: z.boolean().nullable(),
  color: z.string().nullable(),
  brightness: z.number().nullable(),
  mode: z.string().nullable(),
  publicAccess: z.boolean(),
  problem: z.string().nullable(),
});

/**
 * Everything the front door may ask of the hub. Sending the same `id` again
 * adds nothing.
 */
export interface DoorHub {
  today(): Promise<string[]>;
  add(id: string, text: string): Promise<void>;
  projects(): Promise<string[]>;
  /** Waits for a person to press Start. Nothing here can start an agent. */
  draft(id: string, project: string, text: string): Promise<void>;
  lights(): Promise<LightState>;
  controlLights(control: LightControl): Promise<LightState>;
}

export class HubClient implements DoorHub {
  constructor(
    private readonly address: string,
    private readonly key: string,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  async today(): Promise<string[]> {
    const body: DoorTodos = todos.parse(await this.get("todos"));
    return body.today;
  }

  async add(id: string, text: string): Promise<void> {
    await this.post("todos", { id, text });
  }

  async projects(): Promise<string[]> {
    const body: DoorProjects = projects.parse(await this.get("projects"));
    return body.projects;
  }

  async draft(id: string, project: string, text: string): Promise<void> {
    await this.post("drafts", { id, project, text });
  }

  async lights(): Promise<LightState> {
    return lightState.parse(await this.get("lights"));
  }

  async controlLights(control: LightControl): Promise<LightState> {
    return lightState.parse(await this.post("lights/control", control));
  }

  private get(path: string): Promise<unknown> {
    return this.call(path, {});
  }

  private post(path: string, body: unknown): Promise<unknown> {
    return this.call(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
  }

  private async call(path: string, init: RequestInit): Promise<unknown> {
    const response = await fetch(`${this.address}/api/door/${path}`, {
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
