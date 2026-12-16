import { MAX_TODO_LENGTH, type Todo, type TodoList } from "@apollo-hub/shared";
import { useState, type FormEvent } from "react";
import { call, message } from "./api.js";

interface Change {
  text?: string;
  list?: TodoList;
  done?: boolean;
  deleted?: boolean;
}

export function TodoRows({
  todos,
  reload,
  empty,
}: {
  todos: Todo[];
  reload: () => Promise<void>;
  empty: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<Todo | null>(null);
  const [problem, setProblem] = useState("");

  const change = async (todo: Todo, what: Change) => {
    try {
      await call("PATCH", `/todos/${todo.id}`, what);
      setProblem("");
      setEditing(null);
      setDeleted(what.deleted ? todo : null);
      await reload();
    } catch (e) {
      setProblem(message(e));
    }
  };

  return (
    <>
      {todos.length === 0 && !deleted && <p className="quiet">{empty}</p>}
      <ul className="rows">
        {todos.map((todo) => (
          <li key={todo.id} className={todo.doneAt ? "row done" : "row"}>
            <button
              className="check"
              role="checkbox"
              aria-checked={todo.doneAt !== null}
              aria-label={todo.text}
              onClick={() => void change(todo, { done: !todo.doneAt })}
            />
            {editing === todo.id ? (
              <EditTodo
                todo={todo}
                onChange={(what) => void change(todo, what)}
                onClose={() => setEditing(null)}
              />
            ) : (
              <button
                className="row-text"
                title="Edit"
                onClick={() => setEditing(todo.id)}
              >
                {todo.text}
                {todo.from !== "you" && <small>From {todo.from}</small>}
              </button>
            )}
          </li>
        ))}
      </ul>
      {deleted && (
        <p className="undo" role="status">
          <span>Deleted “{deleted.text}”</span>
          <button
            className="btn"
            onClick={() => void change(deleted, { deleted: false })}
          >
            Undo
          </button>
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function EditTodo({
  todo,
  onChange,
  onClose,
}: {
  todo: Todo;
  onChange: (what: Change) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(todo.text);
  const other: TodoList = todo.list === "today" ? "later" : "today";

  const save = (e: FormEvent) => {
    e.preventDefault();
    const next = text.trim();
    if (!next || next === todo.text) onClose();
    else onChange({ text: next });
  };

  return (
    <form
      className="edit"
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <input
        aria-label="To-do"
        value={text}
        maxLength={MAX_TODO_LENGTH}
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      <div className="buttons">
        <button className="btn primary">Save</button>
        <button
          type="button"
          className="btn"
          onClick={() => onChange({ list: other })}
        >
          {other === "later" ? "Move to Later" : "Move to Today"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => onChange({ deleted: true })}
        >
          Delete
        </button>
        <button type="button" className="btn plain" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
