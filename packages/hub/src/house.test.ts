/** The parts that look after your data: settings, copies and upgrades. */
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Backups } from "./backup.js";
import { loadConfig, SetupError } from "./config.js";
import { openDb } from "./db.js";
import { startHub } from "./hub.js";
import { Todos } from "./todos.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "apollo-house-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("config.toml", () => {
  const write = (text: string) =>
    writeFileSync(join(home, "config.toml"), text);

  it("is written on the first run, and left alone after that", () => {
    expect(loadConfig(home)).toMatchObject({ port: 7400, addresses: [] });
    expect(readFileSync(join(home, "config.toml"), "utf8")).toContain("[hub]");
    write("[hub]\nport = 7500\n");
    expect(loadConfig(home).port).toBe(7500);
    expect(loadConfig(home).wikiFolder).toBe(join(home, "wiki"));
  });

  it.each([
    ["a typo", "[hub]\nprot = 1\n", /prot/],
    ["broken TOML", "[hub\n", /Can't read/],
    [
      "a full link",
      '[hub]\naddresses = ["https://x.example.com"]\n',
      /bare name/,
    ],
  ])("explains %s", (_what, text, message) => {
    write(text);
    expect(() => loadConfig(home)).toThrow(SetupError);
    expect(() => loadConfig(home)).toThrow(message);
  });
});

describe("daily copies", () => {
  it("makes one a day, keeps 14, and they open", () => {
    const db = openDb(join(home, "apollo.db"));
    let now = new Date(2026, 2, 1, 12);
    const todos = new Todos(db, () => now);
    const backups = new Backups(db, join(home, "backups"), () => now);
    todos.add("buy milk", "today", "you");
    expect(backups.lastAt()).toBeNull();
    expect(backups.runIfDue()).toBe(true);
    expect(backups.runIfDue()).toBe(false);
    for (let day = 2; day <= 20; day++) {
      now = new Date(2026, 2, day, 0, 5);
      expect(backups.runIfDue()).toBe(true);
    }
    db.close();

    const files = readdirSync(join(home, "backups")).sort();
    expect(files).toHaveLength(14);
    expect(files[0]).toBe("apollo-2026-03-07.db");
    const copy = openDb(join(home, "backups", "apollo-2026-03-20.db"));
    expect(new Todos(copy, () => now).list()[0]?.text).toBe("buy milk");
    copy.close();
  });
});

it("won't open data saved by a newer version", () => {
  const file = join(home, "apollo.db");
  const db = openDb(file);
  db.exec("PRAGMA user_version = 999");
  db.close();
  expect(() => openDb(file)).toThrow(/newer version/);
});

it("says so when the port is taken", async () => {
  const first = await startHub({ ...loadConfig(home), port: 0 });
  const port = Number(new URL(first.url).port);
  const other = mkdtempSync(join(tmpdir(), "apollo-house-"));
  await expect(startHub({ ...loadConfig(other), port })).rejects.toThrow(
    /already in use/,
  );
  await first.close();
  rmSync(other, { recursive: true, force: true });
});
