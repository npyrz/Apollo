import type { DatabaseSync } from "node:sqlite";

const name = "tv_cards_enabled";

export function tvCardsEnabled(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT value FROM settings WHERE name = ?").get(name);
  return row?.["value"] !== "off";
}

export function setTvCardsEnabled(db: DatabaseSync, enabled: boolean): void {
  db.prepare(
    "INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
  ).run(name, enabled ? "on" : "off");
}
