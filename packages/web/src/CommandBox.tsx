import { readCommand, type HubState } from "@apollo-hub/shared";
import { useState, type FormEvent } from "react";
import { call, message } from "./api.js";
import { projectsOf } from "./words.js";

function hintFor(text: string, projects: string[]): string {
  const command = readCommand(text, projects);
  switch (command.kind) {
    case "todo":
      return command.list === "later"
        ? "Adds this to Later."
        : "Adds this to today’s list.";
    case "ask":
      return `Drafts this for an agent in ${command.project}. You press Start to run it.`;
    case "unknown-project":
      return `No project called “${command.typed}”. Try ${projects.join(", ")}.`;
    case "empty":
      return projects[0]
        ? `Type a to-do, “later: …” to save one for another day, or “ask ${projects[0]}: …” for an agent.`
        : "Type a to-do. Start with “later:” to save it for another day.";
  }
}

export function CommandBox({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const projects = projectsOf(state);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const command = readCommand(text, projects);
    if (busy || command.kind === "empty") return;
    setBusy(true);
    try {
      await call("POST", "/command", { text });
      // Cleared only once the hub has it, so a lost signal never loses words.
      setText("");
      setProblem("");
      setNote(command.kind === "ask" ? "Drafted under “Needs you”." : "");
      await reload();
    } catch (error) {
      setProblem(message(error));
    }
    setBusy(false);
  };

  return (
    <>
      <form className="command" onSubmit={(e) => void submit(e)}>
        <input
          aria-label="Tell Apollo"
          aria-describedby="command-hint"
          placeholder="Tell Apollo…"
          autoComplete="off"
          enterKeyHint="send"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem("");
            setNote("");
          }}
        />
        <button className="btn primary">Add</button>
      </form>
      <p
        id="command-hint"
        className={problem ? "hint problem" : "hint"}
        role={problem ? "alert" : undefined}
      >
        {problem || note || hintFor(text, projects)}
      </p>
    </>
  );
}
