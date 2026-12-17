import type { HubState } from "@apollo-hub/shared";
import { CommandBox } from "./CommandBox.js";
import { TodoRows } from "./TodoRows.js";

export function TodoPage({
  state,
  reload,
}: {
  state: HubState;
  reload: () => Promise<void>;
}) {
  return (
    <div className="page">
      <h1>To-do</h1>
      <CommandBox state={state} reload={reload} />
      <div className="columns">
        <section className="panel">
          <h2>Today</h2>
          <TodoRows
            todos={state.todos.filter((t) => t.list === "today")}
            reload={reload}
            empty="Nothing for today."
          />
        </section>
        <section className="panel">
          <h2>Later</h2>
          <TodoRows
            todos={state.todos.filter((t) => t.list === "later")}
            reload={reload}
            empty="Nothing saved for later."
          />
        </section>
      </div>
    </div>
  );
}
