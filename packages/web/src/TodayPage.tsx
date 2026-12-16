import type { HubState } from "@apollo-hub/shared";
import { useEffect, useState, type CSSProperties } from "react";
import { AgentRows } from "./AgentRows.js";
import { CommandBox } from "./CommandBox.js";
import { NeedsYou } from "./NeedsYou.js";
import { TodoRows } from "./TodoRows.js";
import { count } from "./words.js";

export function TodayPage({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  const now = useNow();
  const day = now.toDateString();
  // Yesterday's finished to-dos leave the list at midnight.
  useEffect(() => void reload(), [day, reload]);

  const today = state.todos.filter((t) => t.list === "today");
  const left = today.filter((t) => !t.doneAt).length;
  const awake = new Set(
    state.computers.filter((c) => c.online).map((c) => c.name),
  );
  const working = state.threads.filter(
    (t) => t.status === "working" && awake.has(t.computer),
  ).length;
  const picture: CSSProperties | undefined = state.hasHeader
    ? { backgroundImage: "var(--shade), url(/api/header.jpg)" }
    : undefined;

  return (
    <>
      <header className="hero" style={picture}>
        <h1>{clock(now)}</h1>
        <p>
          {now.toLocaleDateString([], {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
          <span>{summary(left, working)}</span>
        </p>
      </header>
      <div className="page">
        <CommandBox state={state} reload={reload} />
        <div className={state.computers.length > 0 ? "columns wide-left" : ""}>
          <div>
            <NeedsYou state={state} reload={reload} />
            <section>
              <h2>Today</h2>
              <TodoRows
                todos={today}
                reload={reload}
                empty="Nothing here yet. Type a to-do above."
              />
            </section>
          </div>
          {state.computers.length > 0 && (
            <section>
              <h2>Agents</h2>
              <AgentRows state={state} reload={reload} most={8} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function summary(left: number, working: number): string {
  const todos =
    left === 0 ? "Nothing left today" : `${count(left, "to-do")} left`;
  return working === 0 ? todos : `${todos}, ${count(working, "agent")} working`;
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** "4:12", in the person's own 12 or 24 hour style but without AM or PM. */
function clock(now: Date): string {
  return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" })
    .formatToParts(now)
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim();
}
