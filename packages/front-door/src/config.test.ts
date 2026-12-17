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
    mcp: { key: "", host: "", port: 7411, tunnelPort: null },
  });
});

it("reads what the assistants need, with or without Alexa", () => {
  const top = `key = "apollo_example"
mcp_key = "apollo_other"
mcp_host = "Apollo-Link.example.ts.net"
tunnel_port = 7412
`;
  writeFileSync(file, top);
  expect(loadConfig(file)).toMatchObject({
    skillId: null,
    account: "",
    mcp: {
      key: "apollo_other",
      host: "apollo-link.example.ts.net",
      port: 7411,
      tunnelPort: 7412,
    },
  });
  writeFileSync(file, `${top}[alexa]\nskill_id = ""\n`);
  expect(() => loadConfig(file)).toThrow(/delete the \[alexa\] section/);
});

it("won't hand the hub's key to Claude, or take half a setting", () => {
  const bad = (line: string) => () => {
    writeFileSync(file, `key = "apollo_example"\n${line}\n`);
    loadConfig(file);
  };
  expect(bad('mcp_key = "apollo_example"')).toThrow(/same as `key`/);
  expect(bad('mcp_key = "hunter2"')).toThrow(/door-key -- mcp-key/);
  expect(bad('mcp_host = "https://apollo-link.example.ts.net/mcp"')).toThrow(
    /only the name/,
  );
  expect(bad("tunnel_port = 70000")).toThrow(/tunnel_port/);
  expect(bad("tunnel_prot = 7412")).toThrow(/tunnel_prot/);
});

it("says how to fix what's wrong", () => {
  expect(() => loadConfig(file)).toThrow(/npm run door-key/);
  writeFileSync(file, settings("https://elsewhere.example.com"));
  expect(() => loadConfig(file)).toThrow(/runs on the hub's computer/);
  writeFileSync(file, settings("http://127.0.0.1:7400", "me"));
  expect(() => loadConfig(file)).toThrow(/alexa\.account/);
});
