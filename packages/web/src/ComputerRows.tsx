import type { Computer } from "@apollo-hub/shared";
import type { ReactNode } from "react";
import { ago, count } from "./words.js";

function says(c: Computer): string {
  if (!c.lastSeenAt) return "Not connected yet";
  if (!c.online) return `Asleep or off. Seen ${ago(c.lastSeenAt)}`;
  return c.problem ?? `Connected, ${count(c.projects.length, "project")}`;
}

export function ComputerRows({
  computers,
  button,
}: {
  computers: Computer[];
  button?: (computer: Computer) => ReactNode;
}) {
  return (
    <ul className="rows">
      {computers.map((c) => (
        <li key={c.id} className="row">
          <i className={`dot ${!c.online ? "" : c.problem ? "need" : "ok"}`} />
          <span className="row-text">
            {c.name}
            <small>{says(c)}</small>
          </span>
          {button?.(c)}
        </li>
      ))}
    </ul>
  );
}
