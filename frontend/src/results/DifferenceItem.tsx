import { useEffect, useRef } from "react";
import type { Difference } from "../api/types";
import { canDecide, decisionFor, isChange, toneOf, type Decision, type Decisions } from "../lib/decisions";
import { change, length, type Units } from "../lib/units";
import { detailText, explainText, roadsText, spanText } from "../lib/wording";
import type { RoadAnswer } from "../roads/useRoads";

interface Props {
  /** With the side trips that are left out already gone. */
  difference: Difference;
  sideTrips: { text: string; leftOut: boolean }[];
  /** What the road map said about the line, once it is known. */
  roads: RoadAnswer | undefined;
  followsRoads: boolean;
  decisions: Decisions;
  selected: boolean;
  units: Units;
  /** The next one to decide, once this one is. */
  next: Difference | null;
  onSelect: (n: number) => void;
  onNext: (n: number) => void;
  onDecide: (n: number, choice: Decision) => void;
  onSideTrip: (n: number, trip: number) => void;
  onRoads: (n: number) => void;
  /** Look at the road map again, after that failed. */
  onRetry: (n: number) => void;
}

const CHOICES: [Decision, string][] = [
  ["use", "Use my line"],
  ["keep", "Keep the route"],
];

/** One row of the list. The selected row opens to explain itself and ask for a decision. */
export function DifferenceItem({ difference: d, sideTrips, roads, followsRoads, decisions, selected, units, next, onSelect, onNext, onDecide, onSideTrip, onRoads, onRetry }: Props) {
  const item = useRef<HTMLLIElement>(null);
  const decision = decisionFor(d, decisions);

  // The map can select a row that is out of sight, and the way to the next one makes it longer.
  const hasNext = next !== null;
  useEffect(() => {
    if (selected) item.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected, hasNext]);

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
        <RowText
          d={d}
          units={units}
          used={decision === "use" && !(selected && isChange(d))}
          kept={decision === "keep" && !selected && isChange(d)}
        />
        <Figure d={d} units={units} used={decision === "use"} />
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
          {canDecide(d) && decision !== "keep" && sideTrips.map(({ text, leftOut }, i) => (
            <label key={i} className="rk-check">
              <input type="checkbox" checked={leftOut} onChange={() => onSideTrip(d.n, i)} />
              {text}
            </label>
          ))}
          {canDecide(d) && decision !== "keep" && typeof roads === "object" && (
            <label className="rk-check">
              <input type="checkbox" checked={followsRoads} onChange={() => onRoads(d.n)} />
              Follow the roads on the map
            </label>
          )}
          {canDecide(d) && decision !== "keep" && <RoadsNote text={roadsText(d, roads, followsRoads, units)} onRetry={roads === "failed" ? () => onRetry(d.n) : undefined} />}
          {next && (
            <button type="button" className="rk-link rk-item__next" onClick={() => onNext(next.n)}>
              Next to decide: {spanText(next, units)}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const RoadsNote = ({ text, onRetry }: { text: string | null; onRetry?: () => void }) => text && (
  <>
    <p>{text}</p>
    {onRetry && <button type="button" className="rk-btn" onClick={onRetry}>Try the road map again</button>}
  </>
);

function RowText({ d, units, used, kept }: { d: Difference; units: Units; used: boolean; kept: boolean }) {
  return (
    <span className="rk-item__text">
      <strong>{spanText(d, units)}</strong>
      <span>
        {detailText(d, units)}
        {used && ", using your line"}
        {kept && ", keeping the route"}
      </span>
    </span>
  );
}

function Figure({ d, units, used }: { d: Difference; units: Units; used: boolean }) {
  if (isChange(d)) {
    const { value, unit } = change(d.ride_m - d.route_m, units);
    return (
      <span className="rk-figure rk-figure--large">
        {value}
        <small> {unit}</small>
      </span>
    );
  }
  const { value, unit } = length(d.kind === "gap" ? d.route_m : d.ride_m, units);
  return (
    <span className="rk-figure" data-used={used || undefined}>
      {used && "+"}
      {value} {unit}
    </span>
  );
}
