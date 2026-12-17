/**
 * Spare computers looked after with vm-it (https://github.com/npyrz/vm-it).
 *
 * Apollo shows whether each one is up, and links to it. Files, the shell and
 * restarts stay in vm-it, behind vm-it's own password, so there's no vm-it key
 * here to lose. The check uses the one address vm-it answers without a sign-in.
 */
import type { Vm, VmState } from "@apollo-hub/shared";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { bytes } from "./dashboard.js";

const VMIT_PORT = 8420;
const CHECK_EVERY_MS = 10_000;
const OWN_CERTIFICATE = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

const hello = z.looseObject({ vmit: z.number(), needsSetup: z.boolean() });

/** "old-laptop" is enough. Anything past the port is refused, not dropped. */
export function vmAddress(typed: string): string | null {
  const text = typed.trim();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const url = URL.parse(hasScheme ? text : `http://${text}`);
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/") return null;
  if (!hasScheme && !url.port) url.port = String(VMIT_PORT);
  return url.origin;
}

export async function checkVm(address: string): Promise<VmState> {
  let body: Buffer;
  try {
    body = await bytes(
      new URL("/api/hello", address),
      "application/json",
      10_000,
    );
  } catch (e) {
    const { name, cause } = e as Error & { cause?: { code?: string } };
    if (OWN_CERTIFICATE.has(cause?.code ?? "")) return "unchecked";
    // A code means the network failed. Without one, something did answer, but
    // with a redirect or a page.
    return name === "TimeoutError" || cause?.code ? "off" : "other";
  }
  try {
    return hello.parse(JSON.parse(body.toString("utf8"))).needsSetup
      ? "setup"
      : "up";
  } catch {
    return "other";
  }
}

export class Vms {
  private readonly checks = new Map<
    string,
    { at: number; state: Promise<VmState> }
  >();

  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Vm[]> {
    const rows = this.db
      .prepare("SELECT id, name, address FROM vms ORDER BY name")
      .all() as unknown as Omit<Vm, "state">[];
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        state: await this.state(row.address),
      })),
    );
  }

  /** False if that name is taken. */
  add(name: string, address: string): boolean {
    return (
      this.db
        .prepare(
          "INSERT INTO vms (id, name, address) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .run(randomUUID(), name, address).changes === 1
    );
  }

  /** Its name, or undefined if it was already gone. */
  remove(id: string): string | undefined {
    const row = this.db
      .prepare("DELETE FROM vms WHERE id = ? RETURNING name, address")
      .get(id);
    if (!row) return undefined;
    this.checks.delete(String(row["address"]));
    return String(row["name"]);
  }

  /** Several open screens share one check. */
  private state(address: string): Promise<VmState> {
    const last = this.checks.get(address);
    if (last && performance.now() - last.at < CHECK_EVERY_MS) return last.state;
    const state = checkVm(address);
    this.checks.set(address, { at: performance.now(), state });
    return state;
  }
}
