import {
  LIGHT_COLORS,
  type LightColor,
  type LightControl,
  type LightState,
} from "@apollo-hub/shared";
import { useCallback, useEffect, useState } from "react";
import { call, message } from "./api.js";

const SWATCH: Record<LightColor, string> = {
  red: "#e23b3b",
  orange: "#f2851f",
  yellow: "#e8d44d",
  green: "#3ecf6f",
  cyan: "#2cc5d6",
  blue: "#3f7df0",
  purple: "#9a5de2",
  magenta: "#d650c8",
  pink: "#f58bb4",
  white: "#f2f2ee",
};

export function LightsPanel() {
  const [lights, setLights] = useState<LightState | null>(null);
  const [brightness, setBrightness] = useState(75);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    try {
      const state = await call<LightState>("GET", "/lights");
      setLights(state);
      if (state.brightness !== null) setBrightness(state.brightness);
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
  }, []);

  useEffect(() => void load(), [load]);

  const send = async (control: LightControl) => {
    setBusy(true);
    try {
      const state = await call<LightState>("POST", "/lights/control", control);
      setLights(state);
      if (state.brightness !== null) setBrightness(state.brightness);
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };

  const setAccess = async (publicAccess: boolean) => {
    setBusy(true);
    try {
      setLights(
        await call<LightState>("POST", "/lights/access", { publicAccess }),
      );
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>Lights</h2>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {!lights ? (
        <p className="quiet">Looking for the lights…</p>
      ) : !lights.configured ? (
        <>
          <p>{lights.problem}</p>
          <p className="quiet">
            The default is a Tuya strip, with the settings discord-lights uses.
            The guide is <code>docs/lights.md</code> in the Apollo repo.
          </p>
        </>
      ) : (
        <>
          <label className="tv-setting">
            <span>
              Lights
              <small>
                {lights.on === null
                  ? "Apollo can't tell yet"
                  : lights.on
                    ? `On${lights.color ? `, ${lights.color}` : ""}${lights.brightness !== null ? `, ${lights.brightness}%` : ""}`
                    : "Off"}
                {` · by ${lights.provider}`}
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Lights power"
              className="tv-switch"
              checked={lights.on === true}
              disabled={busy}
              onChange={(event) =>
                void send({ power: event.currentTarget.checked })
              }
            />
          </label>
          {lights.problem && (
            <p className="problem" role="alert">
              {lights.problem}
            </p>
          )}
          <div className="lights-colours" role="group" aria-label="Colour">
            {LIGHT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`lights-swatch${lights.color === color ? " lights-swatch-on" : ""}`}
                style={{ background: SWATCH[color] }}
                aria-label={`Set lights to ${color}`}
                aria-pressed={lights.color === color}
                disabled={busy}
                onClick={() => void send({ color })}
              />
            ))}
          </div>
          <div className="row lights-brightness">
            <span className="row-text">
              Brightness
              <small>{brightness}%</small>
            </span>
            <input
              type="range"
              min={1}
              max={100}
              value={brightness}
              disabled={busy}
              aria-label="Brightness"
              onChange={(event) =>
                setBrightness(Number(event.currentTarget.value))
              }
            />
            <button
              className="btn"
              disabled={busy}
              onClick={() => void send({ brightness })}
            >
              Set
            </button>
          </div>
          <label className="tv-setting">
            <span>
              Anyone by voice or Discord
              <small>
                Off locks Alexa and discord-lights. You, signed in here, can
                still change the lights and unlock them.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Anyone by voice or Discord"
              className="tv-switch"
              checked={lights.publicAccess}
              disabled={busy}
              onChange={(event) => void setAccess(event.currentTarget.checked)}
            />
          </label>
          <div className="row">
            <span className="row-text">
              <small>
                Or say “Alexa, ask Apollo Desk to turn the lights on”.
              </small>
            </span>
            <button className="btn" disabled={busy} onClick={() => void load()}>
              Refresh
            </button>
          </div>
        </>
      )}
    </section>
  );
}
