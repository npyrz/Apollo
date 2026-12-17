import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadConfig } from "./config.js";

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "apollo-door-"));
  file = join(folder, "front-door.toml");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const settings = (hub: string, account = "") => `hub = "${hub}"
key = "apollo_example"
[alexa]
skill_id = "amzn1.ask.skill.example"
account = "${account}"
`;

it("reads the settings, and answers nobody by default", () => {
  writeFileSync(file, settings("http://127.0.0.1:7400/"));
  expect(loadConfig(file)).toEqual({
    hub: "http://127.0.0.1:7400",
    key: "apollo_example",
    port: 7410,
    skillId: "amzn1.ask.skill.example",
    account: "",
  });
});

it("says how to fix what's wrong", () => {
  expect(() => loadConfig(file)).toThrow(/npm run door-key/);
  writeFileSync(file, settings("https://elsewhere.example.com"));
  expect(() => loadConfig(file)).toThrow(/runs on the hub's computer/);
  writeFileSync(file, settings("http://127.0.0.1:7400", "me"));
  expect(() => loadConfig(file)).toThrow(/alexa\.account/);
});
