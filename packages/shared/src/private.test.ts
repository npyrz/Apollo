import { describe, expect, it } from "vitest";
import { findKeys, findPrivate } from "./private.js";

/** Joined at run time, so this file passes the check it is testing. */
const j = (...parts: string[]) => parts.join("");

describe("findPrivate", () => {
  it.each([
    ["private key", j("-----BEGIN OPENSSH ", "PRIVATE KEY-----")],
    ["API key", j("sk-", "a1b2c3d4e5f6g7h8i9j0k1")],
    ["GitHub token", j("ghp_", "a".repeat(36))],
    ["Tailscale key", j("tskey-", "auth-abc123")],
    ["private address", j("ssh 100.", "101.5.9")],
    ["private address", j("http://192.", "168.1.20:8080")],
    ["tailnet name", j("laptop.tail1234", ".ts.net")],
    ["home folder", j("C:\\Users", "\\jordan\\code")],
    ["home folder", j("/home", "/jordan/code")],
    ["email address", j("jordan", "@gmail.com")],
  ])("finds a %s", (kind, text) => {
    expect(findPrivate(`first line\n${text}`)).toEqual([{ line: 2, kind }]);
  });

  it.each([
    "C:\\Users\\you\\code and /home/you/code",
    "https://laptop.example.ts.net",
    "sam@example.com",
    "127.0.0.1:7400, version 10.17.0, 1.10.20.30.4",
    "eslint@10.17.0 and @apollo-hub/shared",
    "an ordinary sentence about a task-list",
  ])("leaves %j alone", (text) => {
    expect(findPrivate(text)).toEqual([]);
  });

  it("finds your own words in any case, and reports no values", () => {
    const found = findPrivate("Copy it to MyLaptop now", ["mylaptop", " "]);
    expect(found).toEqual([{ line: 1, kind: "private word" }]);
    expect(JSON.stringify(found)).not.toContain("MyLaptop");
  });
});

it("findKeys ignores addresses and folders, which wiki pages need", () => {
  expect(findKeys(j("the relay is at 192.", "168.1.20"))).toEqual([]);
  expect(findKeys(j("key: sk-", "a1b2c3d4e5f6g7h8i9j0k1"))).toHaveLength(1);
});
