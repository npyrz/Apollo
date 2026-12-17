import type { DashboardData, HubState } from "@apollo-hub/shared";
import { useEffect, useState } from "react";
import { AgentRows } from "./AgentRows.js";
import { call } from "./api.js";
import { CommandBox } from "./CommandBox.js";
import { RelayCards, WeatherCard } from "./DashboardCards.js";
import { TodoRows } from "./TodoRows.js";
import { clock, useNow } from "./useNow.js";
import "./dashboard.css";

export function DashboardPage({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  const [data, setData] = useState<DashboardData>();
  const [problem, setProblem] = useState(false);
  const now = useNow();
  const day = now.toDateString();
  useEffect(() => void reload(), [day, reload]);

  useEffect(() => {
    let mounted = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const next = await call<DashboardData>("GET", "/dashboard");
        if (mounted) {
          setData(next);
          setProblem(false);
        }
      } catch {
        if (mounted) {
          setData(undefined);
          setProblem(true);
        }
      } finally {
        if (mounted) retry = setTimeout(() => void refresh(), 20_000);
      }
    };
    void refresh();
    return () => {
      mounted = false;
      clearTimeout(retry);
    };
  }, []);

  const today = state.todos.filter((todo) => todo.list === "today");
  const open = today.filter((todo) => todo.doneAt === null);
  const awake = new Set(
    state.computers.filter((c) => c.online && !c.problem).map((c) => c.name),
  );
  const live = state.threads.filter((thread) => awake.has(thread.computer));
  const waiting = live.filter((thread) => thread.status === "waiting").length;
  const working = live.filter((thread) => thread.status === "working").length;
  const connected = data?.relay === "connected";

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <h1 className="dashboard-visually-hidden">Dashboard</h1>
        <div className="dashboard-now">
          <time className="dashboard-clock" dateTime={now.toISOString()}>
            {clock(now)}
          </time>
          <p>
            <strong>{now.toLocaleDateString([], { weekday: "long" })}</strong>
            {now.toLocaleDateString([], { month: "long", day: "numeric" })}
          </p>
        </div>
        {data?.feeds.status && (
          <ul className="dashboard-status" aria-label="Service status">
            {data.feeds.status.map((service) => (
              <li key={service.title} title={service.title}>
                <span
                  className={`dashboard-light ${service.level ?? "unknown"}`}
                />
                <span aria-hidden="true">{service.title.split(":")[0]}</span>
                <span className="dashboard-visually-hidden">
                  {service.title}
                </span>
              </li>
            ))}
          </ul>
        )}
      </header>
      <CommandBox state={state} reload={reload} />
      {(problem || data?.relay === "unavailable") && (
        <p className="dashboard-note" role="status">
          Dashboard feeds are temporarily unavailable.
        </p>
      )}
      {data?.relay === "unconfigured" && (
        <p className="dashboard-note">
          Connect a CleanYourRoku relay to show its feeds here.
        </p>
      )}
      <div className={`dashboard-grid${connected ? " with-relay" : ""}`}>
        {data?.weatherConfigured && <WeatherCard weather={data.weather} />}
        <section className="panel dashboard-card dashboard-today">
          <div className="dashboard-heading">
            <h2>Today</h2>
            <a href="#/to-do">All to-dos</a>
          </div>
          <p className="dashboard-count">
            {open.length} open · {today.length - open.length} done
          </p>
          <TodoRows
            todos={open.slice(0, 5)}
            reload={reload}
            empty="No open to-dos."
          />
        </section>
        <section className="panel dashboard-card dashboard-agents">
          <div className="dashboard-heading">
            <h2>Agents</h2>
            <a href="#/agents">View agents</a>
          </div>
          <dl className="dashboard-agent-counts">
            <div>
              <dt>Waiting</dt>
              <dd className={waiting > 0 ? "need" : ""}>{waiting}</dd>
            </div>
            <div>
              <dt>Working</dt>
              <dd className={working > 0 ? "run" : ""}>{working}</dd>
            </div>
            <div>
              <dt>Connected</dt>
              <dd>{awake.size}</dd>
            </div>
          </dl>
          {(state.threads.length > 0 ||
            state.jobs.some(
              (job) => job.kind === "start" && job.state !== "failed",
            )) && <AgentRows state={state} reload={reload} most={4} />}
        </section>
        {connected && <RelayCards feeds={data.feeds} />}
      </div>
    </div>
  );
}
