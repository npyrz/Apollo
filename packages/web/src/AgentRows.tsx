import type { HubState, Thread } from "@apollo-hub/shared";
import { useState } from "react";
import { call, message } from "./api.js";
import { ago } from "./words.js";

const DOT = { waiting: "need", working: "run", finished: "ok", stopped: "" };

function says(thread: Thread, awake: boolean): string {
  switch (thread.status) {
    case "waiting":
      return "Waiting for you";
    case "working":
      // Asleep, it can't be working, and Apollo can't know how far it got.
      return awake ? "Working" : `${thread.computer} is asleep`;
    case "finished":
      return `Finished ${ago(thread.updatedAt)}`;
    case "stopped":
      return `Stopped ${ago(thread.updatedAt)}`;
  }
}

/** Agents, with anything still on its way to a computer listed first. */
export function AgentRows({
  state,
  reload,
  most = 100,
}: {
  state: HubState;
  reload: () => Promise<void>;
  most?: number;
}) {
  const [problem, setProblem] = useState("");
  const isAwake = (name: string) =>
    state.computers.some((c) => c.name === name && c.online);
  const starting = state.jobs.filter(
    (j) => j.kind === "start" && j.state !== "failed",
  );
  const threads = state.threads.slice(0, most);

  const cancel = async (id: string) => {
    try {
      await call("DELETE", `/jobs/${id}`);
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
    await reload();
  };

  if (starting.length + threads.length === 0)
    return (
      <p className="quiet">
        No agents have worked in the last three days. Type “ask{" "}
        {state.computers.flatMap((c) => c.projects)[0] ?? "project"}: …” to
        start one.
      </p>
    );

  return (
    <>
      <ul className="rows">
        {starting.map((j) => (
          <li key={j.id} className="row">
            <i className="dot" />
            <span className="row-text">
              {j.title}
              <small>{j.project}</small>
            </span>
            <small className="right">
              {j.state === "sent" || isAwake(j.computer)
                ? "Starting"
                : `Waiting for ${j.computer}`}
            </small>
            {j.state === "queued" && (
              <button className="btn" onClick={() => void cancel(j.id)}>
                Cancel
              </button>
            )}
          </li>
        ))}
        {threads.map((t) => (
          <li key={t.id} className="row">
            <i
              className={`dot ${t.status === "working" && !isAwake(t.computer) ? "" : DOT[t.status]}`}
            />
            <span className="row-text">
              {t.link ? (
                <a href={t.link} target="_blank" rel="noreferrer">
                  {t.title}
                </a>
              ) : (
                t.title
              )}
              <small>
                {t.project}, {t.agent}
              </small>
            </span>
            <small className="right">{says(t, isAwake(t.computer))}</small>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
