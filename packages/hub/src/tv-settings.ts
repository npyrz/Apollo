import type { DatabaseSync } from "node:sqlite";
import { isTvLayout, usualTvLayout, type TvLayout } from "@apollo-hub/shared";

const CARDS = "tv_cards_enabled";
const LAYOUT = "tv_layout";

function read(db: DatabaseSync, name: string): unknown {
  return db.prepare("SELECT value FROM settings WHERE name = ?").get(name)?.[
    "value"
  ];
}

function write(db: DatabaseSync, name: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
  ).run(name, value);
}

export function tvCardsEnabled(db: DatabaseSync): boolean {
  return read(db, CARDS) !== "off";
}

export function setTvCardsEnabled(db: DatabaseSync, enabled: boolean): void {
  write(db, CARDS, enabled ? "on" : "off");
}

export function tvLayout(db: DatabaseSync): TvLayout {
  const saved = read(db, LAYOUT);
  try {
    const layout: unknown = JSON.parse(String(saved));
    if (isTvLayout(layout)) return layout;
  } catch {
    // Nothing saved yet.
  }
  return usualTvLayout;
}

export function setTvLayout(db: DatabaseSync, layout: TvLayout): void {
  write(db, LAYOUT, JSON.stringify(layout));
}
