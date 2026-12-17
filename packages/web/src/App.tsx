import type { SessionInfo } from "@apollo-hub/shared";
import { useCallback, useEffect, useState } from "react";
import { call, message } from "./api.js";
import { AgentsPage } from "./AgentsPage.js";
import { DashboardPage } from "./DashboardPage.js";
import { Mark, PageIcon } from "./Icons.js";
import { MapPage } from "./MapPage.js";
import { SignIn } from "./SignIn.js";
import { SystemPage } from "./SystemPage.js";
import { TodayPage } from "./TodayPage.js";
import { TodoPage } from "./TodoPage.js";
import { useHub } from "./useHub.js";
import { needCount } from "./words.js";

const PAGES = [
  "Today",
  "Dashboard",
  "To-do",
  "Agents",
  "Map",
  "System",
] as const;
type Page = (typeof PAGES)[number];

const slug = (page: Page) => page.toLowerCase();
const readPage = (): Page =>
  PAGES.find((p) => `#/${slug(p)}` === location.hash) ?? "Today";

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [problem, setProblem] = useState("");

  const check = useCallback(async () => {
    try {
      setSession(await call<SessionInfo>("GET", "/session"));
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
  }, []);

  useEffect(() => void check(), [check]);
  useEffect(() => {
    if (!problem) return;
    const timer = setInterval(() => void check(), 3000);
    return () => clearInterval(timer);
  }, [problem, check]);

  if (problem)
    return (
      <main className="gate">
        <div className="panel">
          <Mark />
          <h1>Apollo</h1>
          <p role="status">{problem} Trying again…</p>
        </div>
      </main>
    );
  if (!session) return null;
  if (!session.signedIn) return <SignIn setUp={session.setUp} onDone={check} />;
  return <Shell onSignedOut={check} />;
}

function Shell({ onSignedOut }: { onSignedOut: () => void }) {
  const { state, online, reload } = useHub(onSignedOut);
  const [page, setPage] = useState(readPage);

  useEffect(() => {
    const onHash = () => {
      setPage(readPage());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  return (
    <div className="shell">
      <nav className="nav" aria-label="Pages">
        <span className="brand">
          <Mark />
          Apollo
        </span>
        {PAGES.map((p) => (
          <a
            key={p}
            href={`#/${slug(p)}`}
            aria-current={p === page ? "page" : undefined}
          >
            <PageIcon page={p} />
            {p}
            {p === "Today" && state !== null && needCount(state) > 0 && (
              <span className="badge">{needCount(state)}</span>
            )}
          </a>
        ))}
      </nav>
      <main>
        {!online && (
          <p className="offline" role="status">
            Can’t reach Apollo. Trying again…
          </p>
        )}
        {state && page === "Today" && (
          <TodayPage state={state} reload={reload} />
        )}
        {state && page === "Dashboard" && (
          <DashboardPage state={state} reload={reload} />
        )}
        {state && page === "To-do" && (
          <TodoPage state={state} reload={reload} />
        )}
        {state && page === "Agents" && (
          <AgentsPage state={state} reload={reload} />
        )}
        {state && page === "Map" && <MapPage state={state} reload={reload} />}
        {state && page === "System" && (
          <SystemPage state={state} reload={reload} onSignedOut={onSignedOut} />
        )}
      </main>
    </div>
  );
}
