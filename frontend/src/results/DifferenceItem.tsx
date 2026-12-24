import { useEffect, useRef } from "react";
import type { Difference } from "../api/types";
import { canDecide, decisionFor, isChange, toneOf, type Decision, type Decisions } from "../lib/decisions";
import { change, length, type Units } from "../lib/units";
import { explainText, KIND_TEXT, lowerFirst, placeText, spanText } from "../lib/wording";

interface Props {
  difference: Difference;
  decisions: Decisions;
  selected: boolean;
  units: Units;
  onSelect: (n: number) => void;
  onDecide: (n: number, choice: Decision) => void;
}

const CHOICES: [Decision, string][] = [
  ["use", "Use my line"],
  ["keep", "Keep the route"],
];

/** One row of the list. The selected row opens to explain itself and ask for a decision. */
export function DifferenceItem({ difference: d, decisions, selected, units, onSelect, onDecide }: Props) {
  const item = useRef<HTMLLIElement>(null);
  const decision = decisionFor(d, decisions);

  // The map can select a row that is out of sight.
  useEffect(() => {
    if (selected) item.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  return (
    <li ref={item} className={isChange(d) ? "rk-item rk-item--change" : "rk-item"} data-selected={selected || undefined}>
      <button
        type="button"
        className="rk-item__head"
        id={`difference-${d.n}`}
        aria-pressed={selected}
        onClick={() => onSelect(d.n)}
      >
        <span className="rk-item__number" data-tone={toneOf(d, decisions)}>{d.n}</span>
        {isChange(d) ? (
          <ChangeText d={d} units={units} decided={selected ? undefined : decision} />
        ) : (
          <OtherText d={d} units={units} used={decision === "use"} />
        )}
      </button>
      {selected && (
        <div className="rk-item__body">
          <p>{explainText(d, units)}</p>
          {canDecide(d) && (
            <div className="rk-choices" role="group" aria-label={`Decision for difference ${d.n}`}>
              {CHOICES.map(([choice, text]) => (
                <button
                  key={choice}
                  type="button"
                  className="rk-btn"
                  data-choice={choice}
                  aria-pressed={decision === choice}
                  onClick={() => onDecide(d.n, choice)}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function ChangeText({ d, units, decided }: { d: Difference; units: Units; decided?: Decision }) {
  const { value, unit } = change(d.ride_m - d.route_m, units);
  return (
    <>
      <span className="rk-item__text">
        <strong>{placeText(d.near, units)}</strong>
        <span>
          {spanText(d, units)}
          {decided === "use" && ", using your line"}
          {decided === "keep" && ", keeping the route"}
        </span>
      </span>
      <span className="rk-figure rk-figure--large">
        {value}
        <small> {unit}</small>
      </span>
    </>
  );
}

function OtherText({ d, units, used }: { d: Difference; units: Units; used: boolean }) {
  const { value, unit } = length(d.kind === "gap" ? d.route_m : d.ride_m, units);
  return (
    <>
      <span>
        {KIND_TEXT[d.kind]}
        <span className="rk-dim">, {lowerFirst(placeText(d.near, units))}</span>
      </span>
      <span className="rk-figure" data-used={used || undefined}>
        {used && "+"}
        {value} {unit}
        {used && <span className="rk-hidden">, using your line</span>}
      </span>
    </>
  );
}
