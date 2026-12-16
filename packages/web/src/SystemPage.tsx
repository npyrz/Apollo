import type { SystemInfo } from "@apollo-hub/shared";
import { useCallback, useEffect, useState } from "react";
import { call, message } from "./api.js";
import { ago } from "./words.js";

export function SystemPage({ onSignedOut }: { onSignedOut: () => void }) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    try {
      setInfo(await call<SystemInfo>("GET", "/system"));
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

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
            <section>
              <h2>This hub</h2>
              <dl className="card facts">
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
            <section>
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
          <section>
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
