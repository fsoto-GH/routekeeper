import { useEffect, useMemo, useRef, useState } from "react";
import type { Comparison, Difference } from "../api/types";
import { isChange, toggleDecision, undecided, type Decision, type Decisions } from "../lib/decisions";
import type { Units } from "../lib/units";
import { copyStatus, KIND_TEXT, lowerFirst, mapLabel, placeText, rideSummary } from "../lib/wording";
import { MapPane } from "../map/MapPane";
import { DifferenceItem } from "./DifferenceItem";
import "./results.css";

interface Props {
  comparison: Comparison;
  units: Units;
}

export function ResultsScreen({ comparison, units }: Props) {
  const { route, differences } = comparison;
  const [decisions, setDecisions] = useState<Decisions>({});
  const [selected, setSelected] = useState<number | null>(() => undecided(differences, {})[0]?.n ?? null);
  const [viewKey, setViewKey] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => title.current?.focus(), []);

  const select = (n: number) => {
    setSelected(n);
    setViewKey((k) => k + 1); // back to it, even when it was already selected
  };
  const showWhole = () => {
    // The button goes away, so put the focus somewhere useful.
    const row = selected === null ? title.current : document.getElementById(`difference-${selected}`);
    row?.focus({ preventScroll: true });
    setSelected(null);
    setViewKey((k) => k + 1);
  };
  const decide = (n: number, choice: Decision) => setDecisions((d) => toggleDecision(d, n, choice));

  const markLabels = useMemo(
    () =>
      Object.fromEntries(
        differences.map((d) => [d.n, `Difference ${d.n}: ${lowerFirst(KIND_TEXT[d.kind])}, ${lowerFirst(placeText(d.near, units))}`]),
      ),
    [differences, units],
  );
  const summary = rideSummary(comparison);

  const list = (items: Difference[]) => (
    <ul className="rk-items">
      {items.map((d) => (
        <DifferenceItem
          key={d.n}
          difference={d}
          decisions={decisions}
          selected={d.n === selected}
          units={units}
          onSelect={select}
          onDecide={decide}
        />
      ))}
    </ul>
  );
  const changes = differences.filter(isChange);
  const others = differences.filter((d) => !isChange(d));

  return (
    <main className="rk-results">
      <div className="rk-side">
        <div className="rk-side__scroll">
          <div className="rk-side__title">
            <h1 ref={title} tabIndex={-1}>{route.name}</h1>
            <p className="rk-wide">{summary.long}</p>
            <p className="rk-narrow">{summary.short}</p>
          </div>
          {differences.length === 0 && <p>No differences found. Your ride followed the route.</p>}
          {differences.length > 0 && (
            <section aria-labelledby="changes-title">
              <h2 id="changes-title">Possible route changes</h2>
              {changes.length ? list(changes) : <p className="rk-dim">None found.</p>}
            </section>
          )}
          {others.length > 0 && (
            <section aria-labelledby="others-title" className="rk-side__others">
              <h2 id="others-title">Other differences</h2>
              {list(others)}
            </section>
          )}
        </div>
        <div className="rk-side__action">
          <button type="button" className="rk-btn rk-btn--primary" disabled aria-describedby="copy-status">
            Create an edited copy
          </button>
          <p id="copy-status" role="status">{copyStatus(comparison, decisions, units)}</p>
        </div>
      </div>
      <MapPane
        comparison={comparison}
        decisions={decisions}
        selected={selected}
        markLabels={markLabels}
        label={mapLabel(differences, selected)}
        viewKey={viewKey}
        onSelect={select}
        onShowWhole={showWhole}
      />
    </main>
  );
}
