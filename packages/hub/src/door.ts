/**
 * The front door's key.
 *
 * The front door is the one part of Apollo on the public internet, so its key
 * opens little: read and add to-dos, list projects, draft work that waits
 * for you, and change the lights unless they're locked. There's no key until
 * you make one, so those routes are shut on a hub that doesn't use it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { bearerHash, hashToken, newKey } from "./auth.js";

const sample = (
  hubPort: number,
) => `# The front door. It lets Alexa add to-dos, draft prompts and change the lights.

hub = "http://127.0.0.1:${hubPort}"
key = ""
port = 7410

[alexa]
# From the Alexa developer console, on your skill's Endpoint page.
skill_id = ""
# Leave this empty at first. Open the skill once, then copy the code from the
# line "refused: another account" in the front door's log.
account = ""
`;

export class Door {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Writes a new key into the front door's settings file, and cancels the old
   * one. The key is never printed, so it can't end up in a log.
   */
  makeKey(file: string, hubPort: number): void {
    const key = newKey();
    let text = sample(hubPort);
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const line = `key = "${key}"`;
    const keyLine = /^key\s*=.*$/m;
    // Top-level settings have to come before the first [section].
    text = keyLine.test(text)
      ? text.replace(keyLine, line)
      : `${line}\n${text}`;
    // The file first. If that fails, the old key still works.
    writeFileSync(file, text, { mode: 0o600 });
    this.db
      .prepare(
        "INSERT OR REPLACE INTO settings (name, value) VALUES ('door_key', ?)",
      )
      .run(hashToken(key));
  }

  /** Shuts the door. Works straight away, without restarting the hub. */
  forgetKey(): void {
    this.db.exec("DELETE FROM settings WHERE name = 'door_key'");
  }

  checkKey(header: string | undefined): boolean {
    const hash = bearerHash(header);
    if (!hash) return false;
    return (
      this.db
        .prepare("SELECT 1 FROM settings WHERE name = 'door_key' AND value = ?")
        .get(hash) !== undefined
    );
  }
}
