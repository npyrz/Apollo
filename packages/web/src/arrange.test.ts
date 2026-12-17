import { isTvLayout, usualTvLayout } from "@apollo-hub/shared";
import { expect, it } from "vitest";
import { move, takeOff } from "./arrange.js";

it("swaps two boxes, also when one is empty", () => {
  const swapped = move(usualTvLayout, 0, 6);
  expect([swapped[0], swapped[6]]).toEqual(["bets", "weather"]);
  const gap = move(takeOff(usualTvLayout, 2), 0, 2);
  expect([gap[0], gap[2]]).toEqual(["", "weather"]);
});

it("puts a widget from outside in a box, from either end", () => {
  const added = move(usualTvLayout, "news", 3);
  expect(added[3]).toBe("news");
  expect(added).not.toContain("today");
  expect(move(usualTvLayout, 3, "news")).toEqual(added);
  expect(isTvLayout(added)).toBe(true);
});

it("leaves the arrangement it was given alone", () => {
  const before = [...usualTvLayout];
  move(usualTvLayout, 0, 1);
  takeOff(usualTvLayout, 0);
  expect(usualTvLayout).toEqual(before);
});
