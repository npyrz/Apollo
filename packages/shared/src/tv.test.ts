import { expect, it } from "vitest";
import { isTvLayout, usualTvLayout } from "./tv.js";

it("accepts seven known widgets, each once, with empty boxes", () => {
  expect(isTvLayout(usualTvLayout)).toBe(true);
  expect(isTvLayout(["news", "", "tech", "", "", "stocks", "bets"])).toBe(true);
  expect(isTvLayout(["duet", "dot", "", "", "", "", ""])).toBe(true);
  expect(isTvLayout(Array(7).fill(""))).toBe(true);
});

it("turns down everything the Roku would", () => {
  const rest = usualTvLayout.slice(1);
  for (const bad of [
    undefined,
    "weather",
    {},
    rest,
    [...usualTvLayout, ""],
    ["bets", ...rest],
    ["clock", ...rest],
    ["Weather", ...rest],
    [null, ...rest],
    [["weather"], ...rest],
  ])
    expect(isTvLayout(bad), JSON.stringify(bad)).toBe(false);
});
