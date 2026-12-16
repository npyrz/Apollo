import { describe, expect, it } from "vitest";
import { readCommand } from "./command.js";

describe("to-dos", () => {
  it.each([
    ["", { kind: "empty" }],
    ["   \n ", { kind: "empty" }],
    ["later:", { kind: "empty" }],
    ["  buy   milk ", { kind: "todo", text: "buy milk", list: "today" }],
    ["Later: buy a lamp", { kind: "todo", text: "buy a lamp", list: "later" }],
    [
      "later on, call home",
      { kind: "todo", text: "later on, call home", list: "today" },
    ],
    [
      "ask Sam: is Friday fine",
      { kind: "todo", text: "ask Sam: is Friday fine", list: "today" },
    ],
  ])("reads %j", (input, expected) => {
    expect(readCommand(input)).toEqual(expected);
  });
});

describe("asking an agent", () => {
  const projects = ["Recipe site", "notes"];
  it.each([
    [
      "ask recipe-site: fix the menu",
      { kind: "ask", project: "Recipe site", text: "fix the menu" },
    ],
    [
      "Ask notes: do two things:\n\n1. one\n2. two",
      {
        kind: "ask",
        project: "notes",
        text: "do two things:\n\n1. one\n2. two",
      },
    ],
    ["ask notes:", { kind: "empty" }],
    ["ask garden: water it", { kind: "unknown-project", typed: "garden" }],
    [
      "ask about the bill",
      { kind: "todo", text: "ask about the bill", list: "today" },
    ],
  ])("reads %j", (input, expected) => {
    expect(readCommand(input, projects)).toEqual(expected);
  });
});
