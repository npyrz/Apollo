import { MIN_PASSWORD_LENGTH } from "@apollo-hub/shared";
import { useState, type FormEvent } from "react";
import { call, message } from "./api.js";
import { Mark } from "./Icons.js";

export function SignIn({
  setUp,
  onDone,
}: {
  setUp: boolean;
  onDone: () => void;
}) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await (setUp
        ? call("POST", "/sign-in", { password })
        : call("POST", "/setup", { code, password }));
      onDone();
    } catch (error) {
      setProblem(message(error));
    }
    setBusy(false);
  };

  return (
    <main className="gate">
      <div className="panel">
        <Mark />
        <h1>{setUp ? "Sign in to Apollo" : "Set up Apollo"}</h1>
        {!setUp && (
          <p>
            Enter the code shown in the window where the hub is running, then
            choose a password.
          </p>
        )}
        <form onSubmit={(e) => void submit(e)}>
          {/* Lets a password manager file it under a name. */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="Apollo"
            readOnly
            hidden
          />
          {!setUp && (
            <label>
              Setup code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
                autoFocus
              />
            </label>
          )}
          <label>
            {setUp ? "Password" : "New password"}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={setUp ? "current-password" : "new-password"}
              minLength={setUp ? undefined : MIN_PASSWORD_LENGTH}
              aria-describedby={setUp ? undefined : "password-rule"}
              required
              autoFocus={setUp}
            />
          </label>
          {!setUp && (
            <p id="password-rule" className="quiet">
              At least {MIN_PASSWORD_LENGTH} characters.
            </p>
          )}
          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {setUp ? "Sign in" : "Set password"}
          </button>
        </form>
      </div>
    </main>
  );
}
