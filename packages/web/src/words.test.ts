import type { HubState } from "@apollo-hub/shared";
import { expect, it } from "vitest";
import { ago, count, needCount, rowsFor } from "./words.js";

const NOW = new Date("2026-03-10T15:00:00Z");

it.each([
  ["2026-03-10T14:59:40Z", "just now"],
  ["2026-03-10T15:00:05Z", "just now"],
  ["2026-03-10T14:59:00Z", "1 minute ago"],
  ["2026-03-10T10:00:00Z", "5 hours ago"],
  ["2026-03-09T10:00:00Z", "yesterday"],
  ["2026-03-06T10:00:00Z", "4 days ago"],
])("says %s was %s", (at, expected) => {
  expect(ago(at, NOW)).toBe(expected);
});

it("counts one thing as one thing", () => {
  expect([count(0, "to-do"), count(1, "to-do"), count(2, "to-do")]).toEqual([
    "0 to-dos",
    "1 to-do",
    "2 to-dos",
  ]);
});

it("counts only what's waiting for you", () => {
  const state = {
    threads: [{ status: "waiting" }, { status: "working" }],
    drafts: [{}],
    suggestions: [{}, {}],
    jobs: [{ state: "queued" }, { state: "failed" }],
  } as unknown as HubState;
  expect(needCount(state)).toBe(5);
});

it("shows enough of a draft to read it, even when it's one long line", () => {
  expect(rowsFor("Fix the menu.")).toBe(2);
  expect(rowsFor("one\ntwo\n\nfour")).toBe(4);
  expect(rowsFor("word ".repeat(44))).toBe(4);
  expect(rowsFor("word ".repeat(400))).toBe(12);
});
