import type { HubState, SystemInfo } from "@apollo-hub/shared";
import { useCallback, useEffect, useState } from "react";
import { AddComputer } from "./AddComputer.js";
import { call, message } from "./api.js";
import { ComputerRows } from "./ComputerRows.js";
import { LightsPanel } from "./Lights.js";
import { TvArrange } from "./TvArrange.js";
import { VmSettings } from "./Vms.js";
import { ago } from "./words.js";

export function SystemPage({
  state,
  reload,
  onSignedOut,
}: {
  state: HubState;
  reload: () => Promise<void>;
  onSignedOut: () => void;
}) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [problem, setProblem] = useState("");
  const [savingTv, setSavingTv] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [arranged, setArranged] = useState(false);

  const load = useCallback(async () => {
    try {
      setInfo(await call<SystemInfo>("GET", "/system"));
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const changeTv = async (enabled: boolean) => {
    setSavingTv(true);
    try {
      const saved = await call<{ enabled: boolean }>("PUT", "/system/tv", {
        enabled,
      });
      setInfo((current) =>
        current ? { ...current, tvCardsEnabled: saved.enabled } : current,
      );
      setProblem("");
    } catch (error) {
      setProblem(message(error));
    } finally {
      setSavingTv(false);
    }
  };

  const signOut = async (id: string) => {
    try {
      await call("DELETE", `/devices/${id}`);
    } catch (e) {
      setProblem(message(e));
      return;
    }
    if (id === "current") onSignedOut();
    else await load();
  };

  const remove = async (id: string, name: string) => {
    if (!confirm(`Remove ${name}? Its key stops working straight away.`))
      return;
    try {
      await call("DELETE", `/computers/${id}`);
    } catch (e) {
      setProblem(message(e));
    }
    await Promise.all([reload(), load()]);
  };

  return (
    <div className="page">
      <h1>System</h1>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {info && (
        <div className="columns">
          <div>
            <section className="panel">
              <h2>Computers with agents</h2>
              <ComputerRows
                computers={state.computers}
                button={(c) => (
                  <button
                    className="btn"
                    onClick={() => void remove(c.id, c.name)}
                  >
                    Remove
                  </button>
                )}
              />
              <AddComputer reload={reload} />
            </section>
            <VmSettings />
            <LightsPanel />
            <section className="panel">
              <h2>TV</h2>
              <label className="tv-setting">
                <span>
                  Show to-dos and agents on TV
                  <small>
                    Turn off to bring back the Roku dashboard’s news cards.
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Show to-dos and agents on TV"
                  className="tv-switch"
                  checked={info.tvCardsEnabled}
                  disabled={savingTv}
                  onChange={(event) =>
                    void changeTv(event.currentTarget.checked)
                  }
                />
              </label>
              <div className="row">
                <span className="row-text">
                  Widgets
                  <small aria-live="polite">
                    {arranged
                      ? "Saved. The TV changes within half a minute."
                      : "Choose what’s on the dashboard and where."}
                  </small>
                </span>
                <button
                  className="btn"
                  onClick={() => {
                    setArranged(false);
                    setArranging(true);
                  }}
                >
                  Arrange
                </button>
              </div>
              {arranging && (
                <TvArrange
                  saved={info.tvLayout}
                  cardsOn={info.tvCardsEnabled}
                  onSaved={(tvLayout) => {
                    setInfo({ ...info, tvLayout });
                    setArranged(true);
                    setArranging(false);
                  }}
                  onClose={() => setArranging(false)}
                />
              )}
            </section>
            <section className="panel">
              <h2>This hub</h2>
              <dl className="facts">
                <dt>Version</dt>
                <dd>{info.version}</dd>
                <dt>Started</dt>
                <dd>{ago(info.startedAt)}</dd>
                <dt>Last backup</dt>
                <dd>
                  {info.lastBackupAt ? ago(info.lastBackupAt) : "None yet"}
                </dd>
                <dt>Your data</dt>
                <dd>
                  <code>{info.dataFolder}</code>
                </dd>
              </dl>
            </section>
            <section className="panel">
              <h2>Signed in</h2>
              <ul className="rows">
                {info.devices.map((d) => (
                  <li key={d.id} className="row">
                    <span className="row-text">
                      {d.name}
                      <small>
                        {d.current
                          ? "This device"
                          : `Seen ${ago(d.lastSeenAt)}`}
                      </small>
                    </span>
                    <button
                      className="btn"
                      onClick={() => void signOut(d.current ? "current" : d.id)}
                    >
                      Sign out
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section className="panel">
            <h2>History</h2>
            {info.history.length === 0 && <p className="quiet">Nothing yet.</p>}
            <ul className="rows">
              {info.history.map((h) => (
                <li key={h.id} className="row">
                  <span className="row-text">
                    {h.what}
                    <small>
                      {h.who}, {ago(h.at)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
