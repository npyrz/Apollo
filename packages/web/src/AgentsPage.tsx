import type { HubState } from "@apollo-hub/shared";
import { AgentRows } from "./AgentRows.js";
import { CommandBox } from "./CommandBox.js";
import { ComputerRows } from "./ComputerRows.js";
import { NeedsYou } from "./NeedsYou.js";
import { VmPanel } from "./Vms.js";

export function AgentsPage({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  const assistants = state.map.agents.filter((a) => a.link);
  return (
    <div className="page">
      <h1>Agents</h1>
      {state.computers.length === 0 ? (
        <p className="lead">
          Connect the computer where T3 Code runs, and your agents show up here.
          Add it on the{" "}
          <a className="link" href="#/system">
            System page
          </a>
          .
        </p>
      ) : (
        <CommandBox state={state} reload={reload} />
      )}
      <div className="columns wide-left">
        <div>
          <NeedsYou state={state} reload={reload} />
          {state.computers.length > 0 && (
            <section className="panel">
              <h2>T3 Code threads</h2>
              <AgentRows state={state} reload={reload} />
            </section>
          )}
        </div>
        <div>
          {state.computers.length > 0 && (
            <section className="panel">
              <h2>Computers</h2>
              <ComputerRows computers={state.computers} />
            </section>
          )}
          <VmPanel />
          {assistants.length > 0 && (
            <section className="panel">
              <h2>Assistants</h2>
              <ul className="rows">
                {assistants.map((a) => (
                  <li key={a.id} className="row">
                    <span className="row-text">{a.name}</span>
                    <a
                      className="btn"
                      href={a.link ?? ""}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
