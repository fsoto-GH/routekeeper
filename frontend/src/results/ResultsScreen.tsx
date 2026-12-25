import { useEffect, useMemo, useRef, useState } from "react";
import type { Comparison, Copy, Difference } from "../api/types";
import { chosenDifferences, isChange, nextToDecide, toggleDecision, toneOf, undecided, type Decision, type Decisions } from "../lib/decisions";
import { sideTripText, toggleSideTrip, withoutSideTrips, wrongTurns, type LeftOut } from "../lib/sideTrips";
import { distance, type Units } from "../lib/units";
import { copyFacts, copyStatus, kindText, likenessText, lowerFirst, mapLabel, rideSummary, spanText } from "../lib/wording";
import { aroundPlace, comparisonDrawing, viewBounds, type MapBase } from "../map/mapData";
import { HelpLink } from "../guide/HelpLink";
import { SideResizer } from "../components/SideResizer";
import { MapPane, type LegendItem } from "../map/MapPane";
import type { MapPlace } from "../map/rideMap";
import { useRoads } from "../roads/useRoads";
import { CopyAction } from "./copy/CopyAction";
import { CopyDialog } from "./copy/CopyDialog";
import { useCopy } from "./copy/useCopy";
import { CrossingsCard } from "./CrossingsCard";
import { DifferenceItem } from "./DifferenceItem";
import "./results.css";

interface Props {
  comparison: Comparison;
  units: Units;
  /** Another screen can be in front of it. */
  visible?: boolean;
  onRestart: () => void;
  /** Show what changed in a copy, right after it is made or later. */
  onShowCopy: (copy: Copy) => void;
}

export function ResultsScreen({ comparison, units, visible = true, onRestart, onShowCopy }: Props) {
  const { route } = comparison;
  const [leftOut, setLeftOut] = useState<LeftOut>(() => wrongTurns(comparison.differences));
  const [offRoads, setOffRoads] = useState<ReadonlySet<number>>(new Set());
  const trimmed = useMemo(
    () => comparison.differences.map((d) => withoutSideTrips(d, leftOut[d.n])),
    [comparison, leftOut],
  );
  const { differences, answers, retry } = useRoads(route, trimmed, offRoads);
  const current = { ...comparison, differences };
  const [decisions, setDecisions] = useState<Decisions>({});
  const [selected, setSelected] = useState<number | null>(() => undecided(differences, {})[0]?.n ?? null);
  /** The railroad crossing that the map shows, instead of a difference. */
  const [railId, setRailId] = useState<string | null>(null);
  const [viewKey, setViewKey] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const chosen = chosenDifferences(differences, decisions);
  const matching = chosen.some((d) => !answers[d.n]);
  const copy = useCopy(comparison, chosen, onShowCopy);
  const { crossings } = copy;
  const rail = crossings.missing.find((c) => c.id === railId) ?? null;
  // Those that were ticked would be left out while the new line is searched.
  const searching = crossings.search === "busy" && crossings.ticked.size > 0;

  useEffect(() => {
    if (visible) title.current?.focus();
  }, [visible]);

  const atStake = Object.keys(decisions).length > 0 && (copy.copy === null || copy.outdated);
  useEffect(() => {
    if (!atStake) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atStake]);

  const select = (n: number) => {
    setSelected(n);
    setRailId(null);
    setViewKey((k) => k + 1); // back to it, even when it was already selected
  };
  const goToNext = (n: number) => {
    select(n);
    document.getElementById(`difference-${n}`)?.focus({ preventScroll: true }); // the button that was pressed goes away
  };
  const showRail = (id: string) => {
    setSelected(null);
    setRailId(id);
    setViewKey((k) => k + 1);
  };
  const goToCrossings = () => {
    copy.close();
    if (crossings.search === "idle" || crossings.search === "failed") crossings.find();
    // The dialog gives the focus back to its button first.
    window.setTimeout(() => {
      const heading = document.getElementById("rails-title");
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: "start" });
    });
  };
  const restart = () => {
    copy.close();
    onRestart();
  };
  const showWhole = () => {
    // The button goes away, so put the focus somewhere useful.
    const row = selected === null ? title.current : document.getElementById(`difference-${selected}`);
    row?.focus({ preventScroll: true });
    setSelected(null);
    setRailId(null);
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
  const view = useMemo(
    () => (rail ? aroundPlace([rail.lat, rail.lon]) : viewBounds({ ...comparison, differences }, selected)),
    [comparison, differences, selected, rail],
  );
  const places = useMemo(
    () => crossings.missing.map((c): MapPlace => ({ key: c.id, at: [c.lat, c.lon], label: `Railroad crossing, ${distance(c.at_m, units)} ${units}`, on: crossings.ticked.has(c.id) })),
    [crossings.missing, crossings.ticked, units],
  );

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
          next={d.n === selected ? nextToDecide(d, differences, decisions) : null}
          onSelect={select}
          onNext={goToNext}
          onDecide={decide}
          onSideTrip={switchSideTrip}
          onRoads={switchRoads}
          onRetry={retry}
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
              <div className="rk-titled"><h2 id="changes-title">Possible Route Changes</h2><HelpLink to="differences" /></div>
              {changes.length ? list(changes) : <p className="rk-dim">None found.</p>}
            </section>
          )}
          {others.length > 0 && (
            <section aria-labelledby="others-title" className="rk-side__others">
              <h2 id="others-title">Other Differences</h2>
              {list(others)}
            </section>
          )}
          {route.id && <CrossingsCard crossings={crossings} units={units} shown={rail?.id ?? null} onShow={showRail} />}
        </div>
        <CopyAction
          state={copy}
          onShowCopy={onShowCopy}
          ready={chosen.length > 0 && undecided(differences, decisions).length === 0 && !matching && !searching}
          status={undecided(differences, decisions).length || !(matching || searching) ? copyStatus(current, decisions, units) : matching ? "Putting your line on the roads..." : "Looking for railroad crossings on the new line..."}
          likeness={likenessText(current, decisions)}
        />
      </div>
      <SideResizer />
      <MapPane
        base={base}
        drawing={drawing}
        legend={legendFor(differences, decisions, places.length > 0)}
        selected={selected}
        view={view}
        spot={rail && [rail.lat, rail.lon]}
        places={places}
        onPick={showRail}
        markLabels={markLabels}
        label={rail ? `Map of a railroad crossing, ${distance(rail.at_m, units)} ${units}` : mapLabel(differences, selected)}
        units={units}
        viewKey={viewKey}
        onSelect={select}
        onShowWhole={showWhole}
        reloadNote="Reload to get the map. You will need to compare again."
      />
      {/* A dialog that is open while its screen is hidden would block the one in front. */}
      {visible && <CopyDialog state={copy} onCrossings={goToCrossings} facts={copyFacts(route.length_m, chosen, units)} units={units} onRestart={restart} />}
    </main>
  );
}

/** Only the colours that are on the map now. */
function legendFor(differences: Difference[], decisions: Decisions, rails: boolean): LegendItem[] {
  const tones = new Set(differences.map((d) => toneOf(d, decisions)));
  const items: LegendItem[] = [["route", "Route"], ["ride", "Your ride"]];
  if (tones.has("review")) items.push(["review", "To review"]);
  if (tones.has("use")) items.push(["use", "In the copy"], ["removed", "Left out of the copy"]);
  if (rails) items.push(["rail", "Railroad crossing"]);
  return items;
}
