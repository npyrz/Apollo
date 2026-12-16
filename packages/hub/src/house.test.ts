/** The parts that look after your data: settings, copies and upgrades. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, SetupError } from "./config.js";
import { openDb } from "./db.js";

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

it("won't open data saved by a newer version", () => {
  const file = join(home, "apollo.db");
  const db = openDb(file);
  db.exec("PRAGMA user_version = 999");
  db.close();
  expect(() => openDb(file)).toThrow(/newer version/);
});
