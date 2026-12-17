/**
 * Sign-in for one person.
 *
 * The first browser to choose a password has to prove it's looking at the
 * hub's own terminal, by typing the code printed there. Without that, whoever
 * reached a new hub first would own it.
 */
import type { Device } from "@apollo-hub/shared";
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const IDLE_DAYS = 90;
const TRIES = 10;
const TRY_WINDOW_MS = 5 * 60_000;
/** No 0/O or 1/I/L, because it's read off one screen and typed on another. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export type SignInResult =
  | { ok: true; token: string; sessionId: string }
  | { ok: false; reason: "wrong" | "too-many" | "already-set-up" };

export class Auth {
  /** Null once a password exists. A new one is made each time the hub starts. */
  setupCode: string | null;
  private tries: number[] = [];

  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date,
  ) {
    this.setupCode = this.isSetUp() ? null : newCode();
  }

  isSetUp(): boolean {
    return this.savedPassword() !== undefined;
  }

  async setUp(
    code: string,
    password: string,
    device: string,
  ): Promise<SignInResult> {
    if (!this.setupCode) return { ok: false, reason: "already-set-up" };
    if (!this.mayTry()) return { ok: false, reason: "too-many" };
    const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!sameText(typed, this.setupCode.replace("-", "")))
      return { ok: false, reason: "wrong" };
    // Spent before the slow hash, so two requests can't both use the code.
    this.setupCode = null;
    await this.savePassword(password);
    this.tries = [];
    return this.newSession(device);
  }

  async signIn(password: string, device: string): Promise<SignInResult> {
    if (!this.mayTry()) return { ok: false, reason: "too-many" };
    const saved = this.savedPassword();
    if (!saved) return { ok: false, reason: "wrong" };
    const [salt = "", hash = ""] = saved.split(":");
    const typed = await hashPassword(password, Buffer.from(salt, "hex"));
    if (!timingSafeEqual(typed, Buffer.from(hash, "hex")))
      return { ok: false, reason: "wrong" };
    this.tries = [];
    return this.newSession(device);
  }

  /** The session's id, or undefined if the cookie is missing, wrong or stale. */
  check(token: string | undefined): string | undefined {
    if (!token) return undefined;
    const row = this.db
      .prepare("SELECT id, last_seen_at FROM sessions WHERE token_hash = ?")
      .get(hashToken(token));
    if (!row) return undefined;
    const id = String(row["id"]);
    const idle = this.now().getTime() - Date.parse(String(row["last_seen_at"]));
    if (idle > IDLE_DAYS * 86_400_000) {
      this.signOut(id);
      return undefined;
    }
    // Once an hour is precise enough, and saves a write on every request.
    if (idle > 3_600_000) {
      this.db
        .prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?")
        .run(this.now().toISOString(), id);
    }
    return id;
  }

  signOut(sessionId: string): boolean {
    return (
      this.db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId)
        .changes > 0
    );
  }

  devices(currentSession: string | undefined): Device[] {
    return this.db
      .prepare(
        "SELECT id, device, last_seen_at FROM sessions ORDER BY last_seen_at DESC",
      )
      .all()
      .map((r) => ({
        id: String(r["id"]),
        name: String(r["device"]),
        lastSeenAt: String(r["last_seen_at"]),
        current: r["id"] === currentSession,
      }));
  }

  /** For `apollo reset-password`. Signs every device out as well. */
  forget(): void {
    this.db.exec(
      "DELETE FROM settings WHERE name = 'password'; DELETE FROM sessions;",
    );
    this.setupCode = newCode();
  }

  /**
   * Counts the try before the answer is known, so many at once can't slip
   * through. It's one limit for everyone: behind a private network's proxy
   * every caller looks the same, so limits per address would mean nothing.
   */
  private mayTry(): boolean {
    const now = this.now().getTime();
    this.tries = this.tries.filter((t) => now - t < TRY_WINDOW_MS);
    if (this.tries.length >= TRIES) return false;
    this.tries.push(now);
    return true;
  }

  private newSession(device: string): SignInResult {
    const token = randomBytes(32).toString("base64url");
    const sessionId = randomUUID();
    const now = this.now().toISOString();
    this.db
      .prepare(
        "INSERT INTO sessions (id, token_hash, device, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(sessionId, hashToken(token), device, now, now);
    return { ok: true, token, sessionId };
  }

  private savedPassword(): string | undefined {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE name = 'password'")
      .get();
    return row && String(row["value"]);
  }

  private async savePassword(password: string): Promise<void> {
    const salt = randomBytes(16);
    const hash = await hashPassword(password, salt);
    this.db
      .prepare(
        "INSERT OR REPLACE INTO settings (name, value) VALUES ('password', ?)",
      )
      .run(`${salt.toString("hex")}:${hash.toString("hex")}`);
  }
}

function newCode(): string {
  const letter = () => CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  const part = () => Array.from({ length: 4 }, letter).join("");
  return `${part()}-${part()}`;
}

function hashPassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, SCRYPT, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  );
}

/** The database keeps only this, so a copied backup can't be used to sign in. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A key for a program rather than a person. It's shown or saved once. */
export function newKey(): string {
  return `apollo_${randomBytes(32).toString("base64url")}`;
}

/** The hash of the key in an Authorization header, if there is one. */
export function bearerHash(header: string | undefined): string | undefined {
  const key = /^Bearer (apollo_[\w-]+)$/.exec(header ?? "")?.[1];
  return key && hashToken(key);
}

function sameText(a: string, b: string): boolean {
  return timingSafeEqual(
    Buffer.from(hashToken(a), "hex"),
    Buffer.from(hashToken(b), "hex"),
  );
}
