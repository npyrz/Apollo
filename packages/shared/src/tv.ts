/** What the Roku's dashboard can show. The names are part of its feed, so they can't change. */
export const tvWidgets = [
  "weather",
  "ai",
  "scores",
  "today",
  "agents",
  "stocks",
  "bets",
  "news",
  "tech",
  "duet",
  "dot",
] as const;

export type TvWidget = (typeof tvWidgets)[number];

/** One entry for each box on the TV, in the order of `tvBoxes`. "" is an empty box. */
export type TvLayout = (TvWidget | "")[];

/** The TV's seven boxes, in pixels of its 1920 x 1080 screen. Their glass is part of the Roku's video, so they can't move. */
export const tvBoxes = [
  { name: "Top left", x: 56, y: 152, w: 440, h: 344 },
  { name: "Bottom left", x: 56, y: 520, w: 440, h: 516 },
  { name: "Top middle", x: 520, y: 152, w: 880, h: 244 },
  { name: "Middle, left side", x: 520, y: 420, w: 428, h: 616 },
  { name: "Middle, right side", x: 972, y: 420, w: 428, h: 616 },
  { name: "Top right", x: 1424, y: 152, w: 440, h: 512 },
  { name: "Bottom right", x: 1424, y: 688, w: 440, h: 348 },
] as const;

export const usualTvLayout: TvLayout = [
  "weather",
  "ai",
  "scores",
  "today",
  "agents",
  "stocks",
  "bets",
];

/** Seven known names, each used once at most. The Roku turns down anything else. */
export function isTvLayout(value: unknown): value is TvLayout {
  if (!Array.isArray(value) || value.length !== tvBoxes.length) return false;
  const used = value.filter((name) => name !== "");
  return (
    new Set(used).size === used.length &&
    used.every((name) => (tvWidgets as readonly unknown[]).includes(name))
  );
}
