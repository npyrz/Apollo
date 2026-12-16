import { expect, it } from "vitest";
import { readCommand } from "./command.js";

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
])("reads %j", (input, expected) => {
  expect(readCommand(input)).toEqual(expected);
});
