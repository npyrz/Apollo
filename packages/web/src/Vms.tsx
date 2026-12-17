import type { Vm } from "@apollo-hub/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { call, message } from "./api.js";

const SAYS: Record<Vm["state"], string> = {
  up: "Running",
  setup: "Waiting to be set up",
  off: "Asleep, off or out of reach",
  other: "Something answers there, but not vm-it",
  unchecked: "Can't check. It uses its own certificate",
};

const DOTS: Record<Vm["state"], string> = {
  up: "ok",
  setup: "need",
  off: "",
  other: "need",
  unchecked: "",
};

function useVms() {
  const [vms, setVms] = useState<Vm[] | null>(null);
  const load = useCallback(async () => {
    try {
      setVms(await call<Vm[]>("GET", "/vms"));
    } catch {
      // Keep the last list. The next look, or the page itself, will say more.
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => clearInterval(timer);
  }, [load]);
  return { vms, load };
}

function Rows({ vms, remove }: { vms: Vm[]; remove?: (vm: Vm) => void }) {
  return (
    <ul className="rows">
      {vms.map((vm) => (
        <li key={vm.id} className="row">
          <i className={`dot ${DOTS[vm.state]}`} />
          <span className="row-text">
            {vm.name}
            <small>{SAYS[vm.state]}</small>
          </span>
          {remove ? (
            <button className="btn" onClick={() => remove(vm)}>
              Remove
            </button>
          ) : (
            <a
              className="btn"
              href={vm.address}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${vm.name}`}
            >
              Open
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** On the Agents page. Nothing until you've added one. */
export function VmPanel() {
  const { vms } = useVms();
  if (!vms?.length) return null;
  return (
    <section className="panel">
      <h2>VMs</h2>
      <Rows vms={vms} />
    </section>
  );
}

/** On the System page, where you add and remove them. */
export function VmSettings() {
  const { vms, load } = useVms();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState("");

  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setProblem("");
    } catch (e) {
      setProblem(message(e));
      return false;
    }
    await load();
    return true;
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!(await attempt(() => call("POST", "/vms", { name, address })))) return;
    setName("");
    setAddress("");
  };

  return (
    <section className="panel">
      <h2>VMs</h2>
      <p className="quiet">
        Spare computers you look after with{" "}
        <a
          className="link"
          href="https://github.com/npyrz/vm-it"
          target="_blank"
          rel="noreferrer"
        >
          vm-it
        </a>
        . They show on the Agents page, and open in vm-it.
      </p>
      <Rows
        vms={vms ?? []}
        remove={(vm) => {
          if (confirm(`Remove ${vm.name} from Apollo? vm-it stays on it.`))
            void attempt(() => call("DELETE", `/vms/${vm.id}`));
        }}
      />
      <form className="reply vm-form" onSubmit={(e) => void add(e)}>
        <input
          aria-label="Name of the VM"
          placeholder="Name"
          autoComplete="off"
          maxLength={40}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label="Its vm-it address"
          placeholder="Address, such as old-laptop"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={200}
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <button className="btn">Add</button>
      </form>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
