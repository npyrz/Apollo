import type {
  Computer,
  Draft,
  HubState,
  Job,
  Suggestion,
  Thread,
  WorkMap,
} from "@apollo-hub/shared";
import { useId, useState, type FormEvent } from "react";
import { call, message } from "./api.js";
import { needCount } from "./words.js";

interface Shared {
  reload: () => Promise<void>;
}

/** Everything that can't move until a person does something. */
export function NeedsYou({ state, reload }: { state: HubState } & Shared) {
  const total = needCount(state);
  if (total === 0) return null;
  return (
    <section className="needs">
      <h2>
        Needs you <span className="badge">{total}</span>
      </h2>
      {state.threads
        .filter((t) => t.status === "waiting")
        .map((t) => (
          <Question
            key={t.id}
            thread={t}
            sending={state.jobs.find(
              (j) => j.threadId === t.id && j.state !== "failed",
            )}
            computer={state.computers.find((c) => c.name === t.computer)}
            reload={reload}
          />
        ))}
      {state.drafts.map((d) => (
        <DraftCard key={d.id} draft={d} map={state.map} reload={reload} />
      ))}
      {state.suggestions.map((s) => (
        <SuggestionCard key={s.id} suggestion={s} reload={reload} />
      ))}
      {state.jobs
        .filter((j) => j.state === "failed")
        .map((j) => (
          <FailedJob key={j.id} job={j} reload={reload} />
        ))}
    </section>
  );
}

/** Runs one action at a time and keeps its error next to the button. */
function useAction(reload: () => Promise<void>) {
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
    await reload();
    setBusy(false);
  };
  return { act, busy, problem };
}

function Problem({ text }: { text: string }) {
  return text ? (
    <p className="problem" role="alert">
      {text}
    </p>
  ) : null;
}

function Question({
  thread,
  sending,
  computer,
  reload,
}: {
  thread: Thread;
  sending: Job | undefined;
  computer: Computer | undefined;
} & Shared) {
  const [text, setText] = useState("");
  const { act, busy, problem } = useAction(reload);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void act(() =>
      call("POST", `/threads/${encodeURIComponent(thread.id)}/answer`, {
        text,
      }),
    );
  };

  return (
    <article className="card need">
      <p className="who">
        <i className="dot need" />
        {thread.agent}, in {thread.project}
      </p>
      <h3>{thread.title}</h3>
      {thread.lastMessage && <p className="said">{thread.lastMessage}</p>}
      {sending ? (
        <div className="buttons middle" role="status">
          <span className="quiet">
            {computer?.online
              ? "Sending your answer…"
              : `${thread.computer} is asleep. Your answer goes out when it’s back.`}
          </span>
          {sending.state === "queued" && (
            <button
              className="btn"
              onClick={() =>
                void act(() => call("DELETE", `/jobs/${sending.id}`))
              }
            >
              Cancel
            </button>
          )}
        </div>
      ) : thread.canReply ? (
        <form className="reply" onSubmit={send}>
          <input
            aria-label={`Answer ${thread.title}`}
            placeholder="Type your answer"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn primary" disabled={busy}>
            Send
          </button>
        </form>
      ) : (
        <p className="quiet">
          This one has to be answered in T3 Code. It may need a permission, or
          be asking several things.
        </p>
      )}
      {thread.link && (
        <p className="after">
          <a
            className="link"
            href={thread.link}
            target="_blank"
            rel="noreferrer"
          >
            Open in T3 Code
          </a>{" "}
          {thread.canReply && "to see the exact question and its choices"}
        </p>
      )}
      <Problem text={problem} />
    </article>
  );
}

function DraftCard({
  draft,
  map,
  reload,
}: { draft: Draft; map: WorkMap } & Shared) {
  const choices = map.work.flatMap((w) => {
    const agent = map.agents.find((a) => a.id === w.agent);
    return agent && !agent.link ? [{ ...w, agentName: agent.name }] : [];
  });
  const [text, setText] = useState(draft.text);
  const [picked, setPicked] = useState("");
  const work = choices.find((c) => c.id === picked) ?? choices[0];
  const { act, busy, problem } = useAction(reload);
  const id = useId();

  return (
    <article className="card need">
      <p className="who">
        <i className="dot need" />
        Draft for {draft.project}
        {draft.from !== "you" && `, from ${draft.from}`}
      </p>
      <textarea
        aria-label="What the agent should do"
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {work ? (
        <div className="pick">
          <label htmlFor={id}>Kind of work</label>
          <select
            id={id}
            value={work.id}
            onChange={(e) => setPicked(e.target.value)}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <small>Goes to {work.agentName}</small>
        </div>
      ) : (
        <p className="problem">
          {map.problem ?? "No agent in the Map can be started."}
        </p>
      )}
      <div className="buttons">
        <button
          className="btn primary"
          disabled={busy || !work || !text.trim()}
          onClick={() =>
            void act(() =>
              call("POST", `/drafts/${draft.id}/start`, {
                text,
                work: work?.id,
              }),
            )
          }
        >
          Start
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => void act(() => call("DELETE", `/drafts/${draft.id}`))}
        >
          Discard
        </button>
      </div>
      <Problem text={problem} />
    </article>
  );
}

function SuggestionCard({
  suggestion,
  reload,
}: { suggestion: Suggestion } & Shared) {
  const { act, busy, problem } = useAction(reload);
  const path = `/suggestions/${suggestion.id}`;
  return (
    <article className="card need">
      <p className="who">
        <i className="dot need" />
        {suggestion.from} suggests:
      </p>
      <h3>{suggestion.text}</h3>
      <div className="buttons">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => void act(() => call("POST", `${path}/accept`))}
        >
          Add to today
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => void act(() => call("DELETE", path))}
        >
          Dismiss
        </button>
      </div>
      <Problem text={problem} />
    </article>
  );
}

function FailedJob({ job, reload }: { job: Job } & Shared) {
  const { act, busy, problem } = useAction(reload);
  return (
    <article className="card need">
      <p className="who">
        <i className="dot need" />
        {job.kind === "start" ? "Couldn’t start" : "Couldn’t send your answer"},
        in {job.project}
      </p>
      <h3>{job.title}</h3>
      <p className="said">{job.problem}</p>
      <div className="buttons">
        {job.kind === "start" && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void act(() => call("POST", `/jobs/${job.id}/redraft`))
            }
          >
            Edit and try again
          </button>
        )}
        <button
          className="btn"
          disabled={busy}
          onClick={() => void act(() => call("DELETE", `/jobs/${job.id}`))}
        >
          Clear
        </button>
      </div>
      <Problem text={problem} />
    </article>
  );
}
