import { useMemo, useState, type ReactNode } from "react";
import { LOGIN_TAB_URL } from "../api/client";
import type { Changes, LatLon, Section, Visibility } from "../api/types";
import { checkLists } from "../lib/checks";
import type { CopyRef } from "../lib/copyAddress";
import { boundsOf } from "../lib/geo";
import { passesOf, placeAt } from "../lib/onRoute";
import { change, lengthText, type Units } from "../lib/units";
import { placeText, sectionText, spanText } from "../lib/wording";
import { aroundPlace, changesDrawing, type MapBase } from "../map/mapData";
import { HelpLink } from "../guide/HelpLink";
import { SideResizer } from "../components/SideResizer";
import { MapPane, type LegendItem } from "../map/MapPane";
import { useNameHints } from "../roads/useNameHints";
import { AddCues, type Placing } from "./AddCues";
import { CueCard } from "./CueCard";
import { NotAsAsked, Title } from "./parts";
import { useCueEdits } from "./useCueEdits";

interface Props {
  copyRef: CopyRef;
  changes: Changes;
  onChanges: (changes: Changes) => void;
  /** The copy was made a moment ago. */
  made: boolean;
  /** What it could not be made just now. */
  failed: Visibility | null;
  units: Units;
  busy: boolean;
  problem: string | null;
  onReload: () => void;
  back: ReactNode;
}

/** By number and key, because reading the copy again makes new objects. */
type Shown = { section: number } | { item: string } | { place: string; at: LatLon } | null;

/** The place of the cue that is being added, as something the map shows. */
const PLACING = "placing";

export function ChangesView({ copyRef, changes, onChanges, made, failed, units, busy, problem, onReload, back }: Props) {
  const { copy, original, sections } = changes;
  const [shown, setShown] = useState<Shown>(null);
  const [viewKey, setViewKey] = useState(0);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const edits = useCueEdits(copyRef, changes, onChanges, onReload);
  const hints = useNameHints(copy, changes.new_cues);
  const lists = useMemo(() => checkLists(changes, units, hints), [changes, units, hints]);
  const base = useMemo<MapBase>(() => ({ route: copy, rideLines: [] }), [copy]);
  const drawing = useMemo(() => changesDrawing(copy, sections), [copy, sections]);
  const section = (shown && "section" in shown && sections.find((s) => s.n === shown.section)) || null;
  const item = (shown && "item" in shown && lists.flatMap((l) => l.items).find((i) => i.key === shown.item)) || null;
  const looked: LatLon | null = item?.at ?? (shown && "place" in shown ? shown.at : null);
  const at_m = placing?.m ?? null;
  const placed = useMemo(() => (at_m === null ? null : placeAt(copy.track, copy.length_m, at_m)), [copy, at_m]);
  const spot = placed ?? looked;
  const view = useMemo(() => {
    if (looked) return aroundPlace(looked);
    return section ? boundsOf(section.line, section.original_line) : boundsOf(copy.track, original.track);
  }, [looked, section, copy, original]);

  const show = (next: Shown) => {
    setShown(next);
    setViewKey((k) => k + 1);
  };
  const place = (next: Placing | null, look = false) => {
    setPlacing(next);
    if (look && next?.m != null) show({ place: PLACING, at: placeAt(copy.track, copy.length_m, next.m) });
    else if (!next && shown && "place" in shown && shown.place === PLACING) setShown(null);
  };
  // The map stays where it is: the visitor is looking at the place already.
  const placeOnMap = (at: LatLon, reach_m: number) => {
    const passes = passesOf(copy.track, copy.length_m, at, reach_m);
    setPlacing((now) => (passes.length ? { m: passes[0], passes } : { m: null, passes: [], ...now, missed: true }));
  };
  const legend: LegendItem[] = [["route", "Same as the original"]];
  if (sections.length) legend.push(["use", "New in the copy"], ["removed", "Only on the original"]);
  const cueLists = changes.no_cues ? [] : lists;

  return (
    <main className="rk-results">
      <div className="rk-side">
        <div className="rk-side__scroll">
          <div className="rk-side__title">
            <Title>{copy.name}</Title>
            <p className="rk-changes__facts">
              <span className="rk-figure">{lengthText(copy.length_m, units)}</span>
              {changes.visibility && <span className="rk-copy__seen" data-visibility={changes.visibility}>{changes.visibility === "public" ? "Public" : "Private"}</span>}
            </p>
            <p>
              {made ? "Your copy is ready. The original is " : "Compared with "}
              <a href={original.url ?? undefined} target="_blank" rel="noopener">{original.name}</a>, {lengthText(original.length_m, units)}.
            </p>
          </div>
          {failed && changes.visibility !== failed && <NotAsAsked wanted={failed} />}
          {changes.no_cues && (
            <p role="alert" className="rk-alert">This copy has no cue sheet. Add the cues on RideWithGPS.</p>
          )}
          <section aria-labelledby="sections-title">
            <div className="rk-titled"><h2 id="sections-title">What changed</h2><HelpLink to="checking" /></div>
            {sections.length === 0 && <p className="rk-dim">The line is the same as the original.</p>}
            <ul className="rk-items">
              {sections.map((s) => (
                <SectionRow key={s.n} s={s} selected={s === section} units={units} onSelect={() => show({ section: s.n })} />
              ))}
            </ul>
          </section>
          {cueLists.length > 0 && (
            <section aria-labelledby="checks-title">
              <div className="rk-titled"><h2 id="checks-title">{cueLists.some((l) => l.open) ? "Check before you share it" : "Cues"}</h2><HelpLink to="cues" /></div>
              {cueLists.map((list) => (
                <CueCard
                  key={list.title}
                  list={list}
                  shown={item?.key ?? null}
                  drafts={edits.drafts}
                  locked={edits.saving}
                  onShow={(i) => show({ item: i.key })}
                  onDraft={edits.set}
                />
              ))}
              {!changes.editable && <p className="rk-dim">Cues can only be edited here on a copy that routekeeper made.</p>}
            </section>
          )}
          {changes.editable && !changes.no_cues && (
            <section aria-labelledby="add-title">
              <div className="rk-titled"><h2 id="add-title">Add cues</h2><HelpLink to="adding-cues" /></div>
              <AddCues
                copy={copy}
                cues={changes.cues}
                drafts={edits.drafts}
                locked={edits.saving}
                units={units}
                shown={shown && "place" in shown ? shown.place : null}
                onShow={(place, at) => show({ place, at })}
                onDrafts={edits.setAll}
                placing={placing}
                onPlacing={place}
              />
            </section>
          )}
        </div>
        <div className="rk-side__action">
          <div className="rk-copy__buttons">
            {edits.count > 0 ? (
              <button type="button" className={`rk-btn rk-btn--primary${edits.saving ? " rk-btn--busy" : ""}`} aria-disabled={edits.saving || undefined} onClick={() => void edits.save()}>
                {edits.saving ? "Saving..." : `Save ${edits.count} cue change${edits.count === 1 ? "" : "s"} to the copy`}
              </button>
            ) : (
              <a className="rk-btn rk-btn--primary" href={copy.url ?? undefined} target="_blank" rel="noopener">Open it on RideWithGPS</a>
            )}
            {back}
          </div>
          {edits.count > 0 && !edits.saving && <p>Nothing changes on RideWithGPS until you save. The original stays as it is.</p>}
          {edits.problem?.signIn && <a href={LOGIN_TAB_URL} target="_blank" rel="noopener">Connect RideWithGPS, then save again</a>}
          {edits.problem && <p role="alert" className="rk-problem">{edits.problem.message}</p>}
          <p role="status" className="rk-note">{edits.notice}</p>
          <button type="button" className="rk-link" aria-disabled={busy || undefined} onClick={() => !busy && onReload()}>
            {busy ? "Reading it again..." : "Edited it there? Read it again"}
          </button>
          <p role="status" className="rk-problem">{problem}</p>
        </div>
      </div>
      <SideResizer />
      <MapPane
        base={base}
        drawing={drawing}
        legend={legend}
        selected={section?.n ?? null}
        view={view}
        spot={spot}
        markLabels={Object.fromEntries(sections.map((s) => [s.n, `Change ${s.n}: ${spanText(s, units)}`]))}
        label={section ? `Map of change ${section.n}` : item ? `Map of ${[item.place, item.text].filter(Boolean).join(" ")}` : spot ? "Map of a place on the copy" : "Map of the whole copy"}
        units={units}
        viewKey={viewKey}
        placing={placing !== null && !edits.saving}
        onSelect={(n) => show({ section: n })}
        onPlace={placeOnMap}
        onShowWhole={() => show(null)}
      />
    </main>
  );
}

function SectionRow({ s, selected, units, onSelect }: { s: Section; selected: boolean; units: Units; onSelect: () => void }) {
  const { value, unit } = change(s.to_m - s.from_m - (s.original_to_m - s.original_from_m), units);
  return (
    <li className="rk-item rk-item--change" data-selected={selected || undefined}>
      <button type="button" className="rk-item__head" aria-pressed={selected} onClick={onSelect}>
        <span className="rk-item__number" data-tone="use">{s.n}</span>
        <span className="rk-item__text">
          <strong>{spanText(s, units)}</strong>
          <span>{placeText(s.near, units)}</span>
        </span>
        <span className="rk-figure rk-figure--large">{value}<small> {unit}</small></span>
      </button>
      {selected && <div className="rk-item__body"><p>{sectionText(s, units)}</p></div>}
    </li>
  );
}
