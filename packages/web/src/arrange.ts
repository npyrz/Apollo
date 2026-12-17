import type { TvLayout, TvWidget } from "@apollo-hub/shared";

/** A box on the TV, or a widget waiting beside it. */
export type Spot = number | TvWidget;

/**
 * Moves what's in one spot to another. Two boxes swap, so a move never loses
 * a widget. One from outside takes the box, and what was there comes off.
 */
export function move(layout: TvLayout, from: Spot, to: Spot): TvLayout {
  const next = [...layout];
  if (typeof from === "number" && typeof to === "number") {
    next[from] = layout[to] ?? "";
    next[to] = layout[from] ?? "";
  } else if (typeof to === "number") next[to] = from as TvWidget;
  else if (typeof from === "number") next[from] = to;
  return next;
}

export function takeOff(layout: TvLayout, box: number): TvLayout {
  return layout.map((widget, n) => (n === box ? "" : widget));
}
