import { useState, type FormEvent } from "react";
import { call, message } from "./api.js";

/** Makes a key and shows, once, what to put on the new computer. */
export function AddComputer({ reload }: { reload: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [added, setAdded] = useState<{ name: string; file: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState("");

  const add = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { key } = await call<{ key: string }>("POST", "/computers", {
        name,
      });
      setAdded({ name, file: companionFile(location.origin, key) });
      setCopied(false);
      setName("");
      setProblem("");
      await reload();
    } catch (error) {
      setProblem(message(error));
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(added?.file ?? "");
      setCopied(true);
    } catch {
      setProblem("Your browser blocked copying. Select the text instead.");
    }
  };

  return (
    <>
      <form className="reply" onSubmit={(e) => void add(e)}>
        <input
          aria-label="Name of the computer"
          placeholder="Name, such as Desktop"
          autoComplete="off"
          maxLength={40}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn">Add a computer</button>
      </form>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {added && (
        <div className="card steps">
          <h3>Connect {added.name}</h3>
          <ol>
            <li>
              On that computer, download and build Apollo as in the README.
            </li>
            <li>
              Save this as <code>~/.apollo/companion.toml</code>, and change the
              project to your own.
            </li>
            <li>
              Run <code>npm run companion</code>.
            </li>
          </ol>
          <pre>{added.file}</pre>
          <div className="buttons middle">
            <button className="btn primary" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </button>
            <button className="btn" onClick={() => setAdded(null)}>
              Done
            </button>
            <span className="quiet">The key is only shown this once.</span>
          </div>
        </div>
      )}
    </>
  );
}

function companionFile(hub: string, key: string): string {
  return `hub = "${hub}"
key = "${key}"

# Add one of these for each project.
[[projects]]
name = "Recipes"
folder = "~/code/recipes"
`;
}
