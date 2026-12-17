import type { HubState } from "@apollo-hub/shared";
import { useState } from "react";
import { call, message } from "./api.js";
import { Wiki } from "./Wiki.js";

export function MapPage({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  const { map } = state;
  const [problem, setProblem] = useState("");

  const assign = async (work: string, agent: string) => {
    try {
      await call("PUT", `/map/${work}`, { agent });
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
    await reload();
  };

  return (
    <div className="page">
      <h1>Map</h1>
      <section className="panel">
        <h2>Where work goes</h2>
        <p className="lead">
          When you ask an agent for something, the kind of work decides which
          one gets it. This is the file <code>routes.toml</code> in your wiki.
        </p>
        {(problem || map.problem) && (
          <p className="problem" role="alert">
            {problem || map.problem}
          </p>
        )}
        <ul className="rows routes">
          {map.work.map((w) => (
            <li key={w.id}>
              <label htmlFor={`work-${w.id}`}>
                {w.name}
                {w.note && <small>{w.note}</small>}
              </label>
              <select
                id={`work-${w.id}`}
                value={w.agent}
                onChange={(e) => void assign(w.id, e.target.value)}
              >
                {map.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <Wiki />
      </section>
    </div>
  );
}
