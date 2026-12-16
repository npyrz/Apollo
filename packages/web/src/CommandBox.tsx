import { readCommand } from "@apollo-hub/shared";
import { useState, type FormEvent } from "react";
import { call, message } from "./api.js";

function hintFor(text: string): string {
  const command = readCommand(text);
  if (command.kind === "empty")
    return "Type a to-do. Start with “later:” to save it for another day.";
  return command.list === "later"
    ? "Adds this to Later."
    : "Adds this to today’s list.";
}

export function CommandBox({ reload }: { reload: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || readCommand(text).kind === "empty") return;
    setBusy(true);
    try {
      await call("POST", "/command", { text });
      // Cleared only once the hub has it, so a lost signal never loses words.
      setText("");
      setProblem("");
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
          }}
        />
        <button className="btn primary">Add</button>
      </form>
      <p
        id="command-hint"
        className={problem ? "hint problem" : "hint"}
        role={problem ? "alert" : undefined}
      >
        {problem || hintFor(text)}
      </p>
    </>
  );
}
