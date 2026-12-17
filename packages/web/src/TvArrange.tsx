import {
  tvBoxes,
  tvWidgets,
  usualTvLayout,
  type TvLayout,
  type TvWidget,
} from "@apollo-hub/shared";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { call, message } from "./api.js";
import { move, takeOff, type Spot } from "./arrange.js";

const NAMES: Record<TvWidget, string> = {
  weather: "Weather",
  ai: "AI usage",
  scores: "Scores",
  today: "To-dos",
  agents: "Agents",
  stocks: "Stocks and crypto",
  bets: "Bets and odds",
  news: "Top news",
  tech: "Tech and sports news",
};
const OFF = "off";
/** Less than this is a tap with an unsteady finger. */
const DRAG_PIXELS = 6;

const at = (box: (typeof tvBoxes)[number]): CSSProperties => ({
  left: `${(box.x / 1920) * 100}%`,
  top: `${(box.y / 1080) * 100}%`,
  width: `${(box.w / 1920) * 100}%`,
  height: `${(box.h / 1080) * 100}%`,
});

/** What's under a finger or the mouse: a box, the widgets beside the TV, or neither. */
function under(x: number, y: number): number | typeof OFF | null {
  const spot = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-spot]")?.dataset["spot"];
  if (spot === undefined) return null;
  return spot === OFF ? OFF : Number(spot);
}

/**
 * The TV in small. Tap a widget and then a place, or drag it there: HTML's own
 * drag and drop doesn't work on phones, so this follows the pointer itself.
 */
export function TvArrange({
  saved,
  cardsOn,
  onSaved,
  onClose,
}: {
  saved: TvLayout;
  cardsOn: boolean;
  onSaved: (layout: TvLayout) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [layout, setLayout] = useState(saved);
  const [picked, setPicked] = useState<Spot | null>(null);
  const [drag, setDrag] = useState<{
    from: Spot;
    x: number;
    y: number;
    over: number | typeof OFF | null;
  } | null>(null);
  const start = useRef<{ from: Spot; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const outside = tvWidgets.filter((widget) => !layout.includes(widget));
  const widgetAt = (spot: Spot) =>
    typeof spot === "number" ? layout[spot] || null : spot;
  const nameAt = (spot: Spot) => {
    const widget = widgetAt(spot);
    return widget ? NAMES[widget] : "Empty";
  };

  const apply = (next: TvLayout, words: string) => {
    setLayout(next);
    setPicked(null);
    setSaid(words);
  };
  const moveTo = (from: Spot, to: Spot) => {
    // Picking an empty box first means "bring something here".
    const [widget, box] =
      typeof to === "number" && widgetAt(from) ? [from, to] : [to, from];
    const place = typeof box === "number" ? tvBoxes[box]?.name : undefined;
    apply(move(layout, from, to), `${nameAt(widget)}: ${place ?? ""}.`);
  };
  const remove = (box: number) =>
    apply(takeOff(layout, box), `${nameAt(box)} taken off.`);

  const tap = (spot: Spot, event: MouseEvent) => {
    // A drag ends in a click as well. The keyboard's clicks have no detail.
    if (dragged.current && event.detail > 0) return;
    if (picked === null) setPicked(spot);
    else if (picked === spot) setPicked(null);
    else if (typeof picked === "string" && typeof spot === "string")
      setPicked(spot);
    else if (!widgetAt(picked) && !widgetAt(spot)) setPicked(spot);
    else moveTo(picked, spot);
  };

  const handlers = (spot: Spot) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      dragged.current = false;
      if (event.button !== 0 || !widgetAt(spot)) return;
      start.current = { from: spot, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: ({ clientX: x, clientY: y }: PointerEvent) => {
      const from = start.current;
      if (!from) return;
      if (!drag && Math.hypot(x - from.x, y - from.y) < DRAG_PIXELS) return;
      dragged.current = true;
      setPicked(null);
      setDrag({ from: from.from, x, y, over: under(x, y) });
    },
    onPointerUp: ({ clientX: x, clientY: y }: PointerEvent) => {
      start.current = null;
      if (!drag) return;
      setDrag(null);
      const to = under(x, y);
      if (to === null || to === drag.from) return;
      if (to !== OFF) moveTo(drag.from, to);
      else if (typeof drag.from === "number") remove(drag.from);
    },
    onPointerCancel: () => {
      start.current = null;
      setDrag(null);
    },
  });

  const save = async () => {
    setSaving(true);
    setProblem("");
    try {
      const reply = await call<{ layout: TvLayout }>(
        "PUT",
        "/system/tv/layout",
        { layout },
      );
      dialog.current?.close(); // gives the keyboard back to the Arrange button
      onSaved(reply.layout);
    } catch (error) {
      setProblem(message(error));
      setSaving(false);
    }
  };

  const hint =
    picked === null
      ? said || "Drag a widget, or tap it and then tap where it goes."
      : widgetAt(picked)
        ? `${nameAt(picked)}: now tap where it goes.`
        : "Empty box: now tap the widget to put there.";

  return (
    <dialog
      ref={dialog}
      className="arrange"
      aria-labelledby="arrange-title"
      onClose={onClose}
    >
      <h2 id="arrange-title">Arrange the TV</h2>
      <p className="quiet" aria-live="polite">
        {hint}
      </p>
      <div className="tv">
        <span className="tv-clock" aria-hidden="true">
          10:30
        </span>
        {tvBoxes.map((box, n) => (
          <div
            key={box.name}
            className="tv-box"
            style={at(box)}
            data-spot={n}
            data-over={drag?.over === n || undefined}
            data-from={drag?.from === n || undefined}
          >
            <button
              className="tv-widget"
              aria-pressed={picked === n}
              aria-label={`${box.name}: ${nameAt(n)}`}
              data-empty={!layout[n] || undefined}
              onClick={(event) => tap(n, event)}
              {...handlers(n)}
            >
              {nameAt(n)}
            </button>
            {layout[n] && (
              <button
                className="tv-off"
                aria-label={`Remove ${nameAt(n)}`}
                title="Take off the TV"
                onClick={() => remove(n)}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      <div
        className="tv-outside"
        data-spot={OFF}
        data-over={drag?.over === OFF || undefined}
      >
        <h3>Not on the TV</h3>
        {outside.length === 0 && <p className="quiet">Everything is on it.</p>}
        {outside.map((widget) => (
          <button
            key={widget}
            className="tv-widget"
            aria-pressed={picked === widget}
            onClick={(event) => tap(widget, event)}
            {...handlers(widget)}
          >
            {NAMES[widget]}
          </button>
        ))}
        {typeof picked === "number" && layout[picked] && (
          <button className="btn primary" onClick={() => remove(picked)}>
            Take {nameAt(picked)} off the TV
          </button>
        )}
      </div>
      {!cardsOn && (
        <p className="quiet">
          To-dos and Agents show news until you turn them on.
        </p>
      )}
      {layout.includes("") && (
        <p className="quiet">
          An empty box stays a blank pane of glass on the TV.
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="buttons">
        <button
          className="btn primary"
          disabled={saving}
          onClick={() => void save()}
        >
          Save
        </button>
        <button className="btn" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
        <button
          className="btn plain"
          onClick={() => apply(usualTvLayout, "Back to the usual arrangement.")}
        >
          Reset
        </button>
      </div>
      {drag && (
        <span
          className="tv-widget tv-dragged"
          style={{ left: drag.x, top: drag.y }}
          aria-hidden="true"
        >
          {nameAt(drag.from)}
        </span>
      )}
    </dialog>
  );
}
