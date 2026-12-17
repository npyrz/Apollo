import type { HubState } from "@apollo-hub/shared";

export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "just now", "5 minutes ago", "yesterday", then a date. */
export function ago(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${count(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${count(hours, "hour")} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : `on ${shortDate(iso)}`;
}

export function shortDate(iso: string): string {
  // A bare date means that day everywhere, not midnight in London.
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: "numeric" }),
  });
}

export const projectsOf = (state: HubState): string[] => [
  ...new Set(state.computers.flatMap((c) => c.projects)),
];

/**
 * How tall a box shows a prompt. An assistant writes one long line, and you have
 * to be able to read it before you press Start.
 */
export const rowsFor = (text: string): number => {
  const rows = text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 55)), 0);
  return Math.min(12, Math.max(2, rows));
};

/** Things that can't move until you do something. Shown on the Today tab. */
export const needCount = (state: HubState): number =>
  state.threads.filter((t) => t.status === "waiting").length +
  state.drafts.length +
  state.suggestions.length +
  state.jobs.filter((j) => j.state === "failed").length;
