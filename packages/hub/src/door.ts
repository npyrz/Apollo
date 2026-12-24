/**
 * The front door's key.
 *
 * The front door is the one part of Apollo on the public internet, so its key
 * opens little: read and add to-dos, list projects, leave suggestions and
 * drafts that wait for you, and change the lights unless they're locked.
 * There's no key until you make one, so those routes are shut on a hub that
 * doesn't use it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { bearerHash, hashToken, newKey } from "./auth.js";
import { SetupError } from "./config.js";

const sample = (
  hubPort: number,
) => `# The front door. It lets Alexa, Claude Duet and OpenAI's Dot in, a little.

hub = "http://127.0.0.1:${hubPort}"
key = ""
port = 7410

# For Claude Duet. \`npm run door-key -- mcp-key\` fills in the key.
mcp_key = ""
# The link's public name, such as "apollo-link.example.ts.net".
mcp_host = ""

# For Dot. Remove the # if you run OpenAI's tunnel on this computer.
# tunnel_port = 7412

# If you don't use Alexa, delete everything from here down.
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
    // The file first. If that fails, the old key still works.
    writeFileSync(file, withSetting(text, "key", key), { mode: 0o600 });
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

/**
 * The key Claude sends. It only goes in the front door's file, as the front door
 * checks it and the hub never sees it. A new one, or a blank to shut Duet out.
 */
export function setMcpKey(file: string, make: boolean): void {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    throw new SetupError(
      `There's no ${file}. Run \`npm run door-key\` first, to make it.`,
    );
  }
  // Claude can't get in without this one either, so leave a place to fill in.
  if (!settingIn(text, "mcp_host")) text = withSetting(text, "mcp_host", "");
  text = withSetting(text, "mcp_key", make ? newKey() : "");
  writeFileSync(file, text, { mode: 0o600 });
}

/** The settings before the first [section]. Below it, a name means another thing. */
const topOf = (text: string): string => {
  const section = text.search(/^[ \t]*\[/m);
  return section === -1 ? text : text.slice(0, section);
};

const lineFor = (name: string) => new RegExp(`^[ \\t]*${name}[ \\t]*=.*$`, "m");

const settingIn = (text: string, name: string): boolean =>
  lineFor(name).test(topOf(text));

/** Changes one setting, and leaves the rest of the file as it was. */
function withSetting(text: string, name: string, value: string): string {
  const line = `${name} = "${value}"`;
  const top = topOf(text);
  if (!settingIn(text, name)) return `${line}\n${text}`;
  return top.replace(lineFor(name), () => line) + text.slice(top.length);
}
