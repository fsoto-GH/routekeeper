import { useEffect, useMemo, useRef, useState } from "react";
import type { Comparison, Copy, Difference } from "../api/types";
import { chosenDifferences, isChange, toggleDecision, toneOf, undecided, type Decision, type Decisions } from "../lib/decisions";
import { sideTripText, toggleSideTrip, withoutSideTrips, type LeftOut } from "../lib/sideTrips";
import type { Units } from "../lib/units";
import { copyFacts, copyStatus, kindText, likenessText, lowerFirst, mapLabel, rideSummary, spanText } from "../lib/wording";
import { comparisonDrawing, viewBounds, type MapBase } from "../map/mapData";
import { HelpLink } from "../guide/HelpLink";
import { SideResizer } from "../components/SideResizer";
import { MapPane, type LegendItem } from "../map/MapPane";
import { useRoads } from "../roads/useRoads";
import { CopyAction } from "./copy/CopyAction";
import { CopyDialog } from "./copy/CopyDialog";
import { useCopy } from "./copy/useCopy";
import { DifferenceItem } from "./DifferenceItem";
import "./results.css";

interface Props {
  comparison: Comparison;
  units: Units;
  onRestart: () => void;
  /** Show what changed in a copy, right after it is made or later. */
  onShowCopy: (copy: Copy) => void;
}

export function ResultsScreen({ comparison, units, onRestart, onShowCopy }: Props) {
  const { route } = comparison;
  const [leftOut, setLeftOut] = useState<LeftOut>({});
  const [offRoads, setOffRoads] = useState<ReadonlySet<number>>(new Set());
  const trimmed = useMemo(
    () => comparison.differences.map((d) => withoutSideTrips(d, leftOut[d.n])),
    [comparison, leftOut],
  );
  const { differences, answers } = useRoads(route, trimmed, offRoads);
  const current = { ...comparison, differences };
  const [decisions, setDecisions] = useState<Decisions>({});
  const [selected, setSelected] = useState<number | null>(() => undecided(differences, {})[0]?.n ?? null);
  const [viewKey, setViewKey] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const chosen = chosenDifferences(differences, decisions);
  const matching = chosen.some((d) => !answers[d.n]);
  const copy = useCopy(comparison, chosen, onShowCopy);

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

  const switchSideTrip = (n: number, trip: number) => setLeftOut((l) => toggleSideTrip(l, n, trip));
  const switchRoads = (n: number) =>
    setOffRoads((off) => {
      const next = new Set(off);
      if (!next.delete(n)) next.add(n);
      return next;
    });
  const sideTripsOf = (n: number) => {
    const d = comparison.differences.find((x) => x.n === n)!;
    return d.side_trips.map((t, i) => ({ text: sideTripText(d, t, units), leftOut: leftOut[n]?.includes(i) ?? false }));
  };

  const markLabels = useMemo(
    () =>
      Object.fromEntries(
        differences.map((d) => [d.n, `Difference ${d.n}: ${lowerFirst(kindText(d))}, ${spanText(d, units)}`]),
      ),
    [differences, units],
  );
  const summary = rideSummary(comparison);
  const base = useMemo<MapBase>(() => ({ route, rideLines: comparison.ride.lines }), [comparison, route]);
  const drawing = useMemo(() => comparisonDrawing(route, differences, decisions), [route, differences, decisions]);
  const view = useMemo(() => viewBounds({ ...comparison, differences }, selected), [comparison, differences, selected]);

  const list = (items: Difference[]) => (
    <ul className="rk-items">
      {items.map((d) => (
        <DifferenceItem
          key={d.n}
          difference={d}
          sideTrips={sideTripsOf(d.n)}
          roads={answers[d.n]}
          followsRoads={!offRoads.has(d.n)}
          decisions={decisions}
          selected={d.n === selected}
          units={units}
          onSelect={select}
          onDecide={decide}
          onSideTrip={switchSideTrip}
          onRoads={switchRoads}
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
              <div className="rk-titled"><h2 id="changes-title">Possible route changes</h2><HelpLink to="differences" /></div>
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
        <CopyAction
          state={copy}
          onShowCopy={onShowCopy}
          ready={chosen.length > 0 && undecided(differences, decisions).length === 0 && !matching}
          status={matching && !undecided(differences, decisions).length ? "Putting your line on the roads..." : copyStatus(current, decisions, units)}
          likeness={likenessText(current, decisions)}
        />
      </div>
      <SideResizer />
      <MapPane
        base={base}
        drawing={drawing}
        legend={legendFor(differences, decisions)}
        selected={selected}
        view={view}
        spot={null}
        markLabels={markLabels}
        label={mapLabel(differences, selected)}
        units={units}
        viewKey={viewKey}
        onSelect={select}
        onShowWhole={showWhole}
      />
      <CopyDialog state={copy} units={units} facts={copyFacts(route.length_m, chosen, units)} onRestart={onRestart} />
    </main>
  );
}

/** Only the colours that are on the map now. */
function legendFor(differences: Difference[], decisions: Decisions): LegendItem[] {
  const tones = new Set(differences.map((d) => toneOf(d, decisions)));
  const items: LegendItem[] = [["route", "Route"], ["ride", "Your ride"]];
  if (tones.has("review")) items.push(["review", "To review"]);
  if (tones.has("use")) items.push(["use", "In the copy"], ["removed", "Left out of the copy"]);
  return items;
}
