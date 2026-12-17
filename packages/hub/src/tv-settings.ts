import type { DatabaseSync } from "node:sqlite";
import { isTvLayout, usualTvLayout, type TvLayout } from "@apollo-hub/shared";

const LAYOUT = "tv_layout";

export function tvLayout(db: DatabaseSync): TvLayout {
  const saved = db
    .prepare("SELECT value FROM settings WHERE name = ?")
    .get(LAYOUT)?.["value"];
  try {
    const layout: unknown = JSON.parse(String(saved));
    if (isTvLayout(layout)) return layout;
  } catch {
    // Nothing saved yet.
  }
  return usualTvLayout;
}

export function setTvLayout(db: DatabaseSync, layout: TvLayout): void {
  db.prepare("INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)").run(
    LAYOUT,
    JSON.stringify(layout),
  );
}
