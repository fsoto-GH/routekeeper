import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { CueNote, LatLon, RouteSummary } from "../api/types";
import { isAdded, type AddedCue, type CueDraft, type CueDrafts } from "../lib/cueDrafts";
import { placeAt } from "../lib/onRoute";
import { distance, PER_UNIT, type Units } from "../lib/units";
import { controlChecks, type ControlCheck, isForControl, leaveId } from "../lib/controlCues";
import { PERMANENT_CONTROLS } from "../lib/rusa";
import { isRail, loadText, missingCrossings, nothingText, type RailCue } from "../lib/railCues";
import { HelpLink } from "../guide/HelpLink";
import { useCrossings } from "../roads/useCrossings";
import { CueForm, CueSymbol } from "./CueForm";
import { Progress } from "./parts";

/** The place of a new cue while it is being added. `passes` has more than one entry where the route comes by again. */
export interface Placing {
  m: number | null;
  passes: number[];
  /** The map was clicked too far from the route. */
  missed?: boolean;
}

interface Props {
  copy: RouteSummary;
  cues: CueNote[];
  drafts: CueDrafts;
  locked: boolean;
  units: Units;
  /** The key of the row that the map shows. */
  shown: string | null;
  onShow: (key: string, at: LatLon) => void;
  onDrafts: (changes: [id: string, draft: CueDraft | null][]) => void;
  /** Null when no cue is being placed. */
  placing: Placing | null;
  /** `look` moves the map there. */
  onPlacing: (placing: Placing | null, look?: boolean) => void;
}

/** New cues: what the controls miss, at railroad crossings that have none, or anywhere on the route. */
export function AddCues({ copy, cues, drafts, locked, units, shown, onShow, onDrafts, placing, onPlacing }: Props) {
  const { search, find } = useCrossings(copy);
  const added = Object.entries(drafts).filter((e): e is [string, AddedCue] => isAdded(e[1])).sort((a, b) => a[1].at_m - b[1].at_m);
  const all = Array.isArray(search) ? search : [];
  const missing = missingCrossings(all, cues, drafts);
  const where = (m: number) => `${distance(m, units)} ${units}`;
  const controls = useMemo(() => controlChecks(copy, cues, drafts), [copy, cues, drafts]);
  const controlTitle = useRef<HTMLHeadingElement>(null);
  const fixControl = (id: string, draft: CueDraft | null) => {
    onDrafts([[id, draft]]);
    controlTitle.current?.focus({ preventScroll: true });
  };
  const toDo = controls.open.filter((c) => c.retype || c.missing !== undefined || c.leave).length;
  const railTitle = useRef<HTMLHeadingElement>(null);
  const ownTitle = useRef<HTMLHeadingElement>(null);
  // The row or the form that had the focus goes away.
  const addRails = (rails: RailCue[]) => {
    onDrafts(rails.map(({ id, ...cue }) => [id, { do: "add", ...cue }]));
    railTitle.current?.focus({ preventScroll: true });
  };
  const toOwn = () => ownTitle.current?.focus({ preventScroll: true });

  const byPlace = <T extends { at_m: number }>(rows: T[]) => rows.sort((a, b) => a.at_m - b.at_m);
  const mine = (of: (id: string) => boolean) => added.filter(([id]) => of(id));
  /** A cue that was added stays where it came from until it is saved. */
  const addedRow = ([id, cue]: [string, AddedCue], title: RefObject<HTMLElement>) => ({
    at_m: cue.at_m,
    row: (
      <AddedRow key={id} cue={cue} place={where(cue.at_m)} shown={shown === id} locked={locked} onShow={() => onShow(id, [cue.lat, cue.lon])} onDraft={(d) => {
        onDrafts([[id, d]]);
        title.current?.focus({ preventScroll: true });
      }} />
    ),
  });
  const controlRows = byPlace([
    ...controls.open.map((c) => ({ at_m: c.at_m, row: <ControlRow key={c.id} check={c} place={where(c.at_m)} shown={shown === c.id} locked={locked} onShow={() => onShow(c.id, c.at)} onDraft={fixControl} /> })),
    ...mine(isForControl).map((e) => addedRow(e, controlTitle)),
  ]);
  const railRows = byPlace([
    ...missing.map((c) => ({
      at_m: c.at_m,
      row: (
        <Row key={c.id} cue={c} place={where(c.at_m)} shown={shown === c.id} onShow={() => onShow(c.id, [c.lat, c.lon])}>
          <button type="button" className="rk-btn rk-cue__add" aria-label={`Add: ${where(c.at_m)} ${c.text}`} disabled={locked} onClick={() => addRails([c])}>Add</button>
        </Row>
      ),
    })),
    ...mine(isRail).map((e) => addedRow(e, railTitle)),
  ]);
  const own = mine((id) => !isRail(id) && !isForControl(id));

  return (
    <div className="rk-checklist rk-add">
      <section aria-labelledby="add-controls">
        <div className="rk-checklist__title">
          <h3 id="add-controls" ref={controlTitle} tabIndex={-1}>Controls</h3>
          <HelpLink to="controls" />
          {controls.all > 0 && <Progress done={controls.all - toDo} of={controls.all} what="have the cues they need" />}
        </div>
        <p className="rk-dim" role="status">{controlText(controls.all, toDo, toDo === 0 && controlChecks(copy, cues, {}).open.length > 0)}</p>
        <Rows rows={controlRows} />
      </section>
      <section aria-labelledby="add-rails">
        <div className="rk-checklist__title">
          <h3 id="add-rails" ref={railTitle} tabIndex={-1}>Railroad Crossings</h3>
          <HelpLink to="railroad-crossings" />
          {missing.length > 0 && <span className="rk-checklist__count">{missing.length}</span>}
          {!Array.isArray(search) && (
            <button type="button" className={`rk-btn${search === "busy" ? " rk-btn--busy" : ""}`} aria-label={search === "idle" ? "Find railroad crossings" : undefined} aria-disabled={search === "busy" || undefined} onClick={() => search !== "busy" && find()}>
              {search === "busy" ? "Looking..." : search === "failed" ? "Try again" : "Find"}
            </button>
          )}
          {missing.length > 1 && <button type="button" className="rk-btn" aria-label={`Add all ${missing.length} crossings`} disabled={locked} onClick={() => addRails(missing)}>Add all</button>}
        </div>
        <p className="rk-dim" role="status">{railText(search, all.length, missing.length, copy.length_m)}</p>
        <Rows rows={railRows} />
      </section>
      <section aria-labelledby="add-own">
        <div className="rk-checklist__title">
          <h3 id="add-own" ref={ownTitle} tabIndex={-1}>Custom Cues</h3>
          {own.length > 0 && <span className="rk-checklist__count">{own.length}</span>}
          {!placing && <button type="button" className="rk-btn" aria-label="Add a cue" disabled={locked} onClick={() => onPlacing({ m: null, passes: [] })}>Add</button>}
        </div>
        <p className="rk-dim">Anywhere on the route, such as for a hazard.</p>
        <Rows rows={own.map((e) => addedRow(e, ownTitle))} />
        {placing && (
          <NewCueForm
            copy={copy}
            units={units}
            placing={placing}
            locked={locked}
            onPlacing={(next, look) => {
              onPlacing(next, look);
              if (!next) toOwn();
            }}
            onDone={(cue) => {
              onPlacing(null);
              toOwn();
              onDrafts([[newId(drafts), cue]]);
            }}
          />
        )}
      </section>
    </div>
  );
}

const Rows = ({ rows }: { rows: { row: ReactNode }[] }) => (rows.length ? <ul>{rows.map((r) => r.row)}</ul> : null);

function controlText(all: number, toDo: number, unsaved: boolean): ReactNode {
  if (!all) return "This copy has no controls that routekeeper can find. You can add one under Custom Cues, with the symbol Control.";
  if (toDo) {
    return (
      <>
        <a href={PERMANENT_CONTROLS} target="_blank" rel="noopener">RUSA's rules for permanents</a> ask for a Control cue at each control, and a cue for how to leave it. For brevets, its handbook asks for clear instructions for leaving.
      </>
    );
  }
  if (unsaved) return "Nothing is missing any more once you save the copy.";
  return null; // the count says it
}

interface ControlRowProps {
  check: ControlCheck;
  place: string;
  shown: boolean;
  locked: boolean;
  onShow: () => void;
  onDraft: (id: string, draft: CueDraft | null) => void;
}

function ControlRow({ check, place, shown, locked, onShow, onDraft }: ControlRowProps) {
  const [writing, setWriting] = useState(false);
  const { name, retype, retyped, missing, leave } = check;
  const button = (label: string, act: () => void) => (
    <button type="button" className="rk-btn" aria-label={`${label}: ${place} ${name}`} disabled={locked} onClick={act}>{label}</button>
  );
  return (
    <Row cue={{ text: name, type: "Control" }} place={place} shown={shown} note={retyped && "Will be a Control cue, not saved yet"} onShow={onShow}>
      <div className="rk-cue__body rk-control">
        {retype && <p>It is on the cue sheet, but not as a Control cue.</p>}
        {retype && button("Make it a Control cue", () => onDraft(retype.cue.id, retype.draft))}
        {retyped && button("Undo", () => onDraft(retyped.cue.id, retyped.undo))}
        {missing && <p>It has no Control cue.</p>}
        {missing && button("Add a Control cue", () => onDraft(`control-${Math.round(missing.at_m)}`, missing))}
        {missing === null && <p>It has no Control cue. The route comes by here more than once, so add it under Custom Cues, where you can pick which time.</p>}
        {leave && !writing && <p>No cue says how to leave it.</p>}
        {leave && !writing && button("Add how to leave", () => {
          if (!shown) onShow();
          setWriting(true);
        })}
      </div>
      {leave && writing && (
        <CueForm text="" type="Generic" label={`How to leave ${name}`} done="Add" blocked={locked} onCancel={() => setWriting(false)} onDone={(text, type) => {
          setWriting(false);
          onDraft(leaveId(leave.at_m), { do: "add", ...leave, text, type });
        }}>
          <LeaveIntro />
        </CueForm>
      )}
    </Row>
  );
}

function LeaveIntro() {
  const intro = useRef<HTMLParagraphElement>(null);
  useEffect(() => intro.current?.focus(), []);
  return <p ref={intro} tabIndex={-1}>For example "Left from store" or "Continue on Main St".</p>;
}

function newId(drafts: CueDrafts): string {
  let n = 1;
  while (drafts[`new-${n}`]) n++;
  return `new-${n}`;
}

function railText(search: unknown, all: number, missing: number, length_m: number): string {
  if (search === "busy") return "Reading the map along the whole route...";
  if (search === "failed") return "The map could not be read.";
  if (!Array.isArray(search)) return loadText(length_m);
  if (!missing) return nothingText(all, "a cue");
  const have = all - missing;
  return `${missing === 1 ? "This one has" : "These have"} no cue yet.${have ? ` ${have} other${have === 1 ? " has" : "s have"} one.` : ""} The map can be out of date, so check them. A cue is on the cue sheet, not on the RideWithGPS map.`;
}

interface RowProps {
  cue: { text: string; type: string };
  place: string;
  shown: boolean;
  note?: string;
  onShow: () => void;
  children: ReactNode;
}

function Row({ cue, place, shown, note, onShow, children }: RowProps) {
  return (
    <li data-shown={shown || undefined}>
      <button type="button" className="rk-cue__head" aria-pressed={shown} data-place onClick={onShow}>
        <span className="rk-figure">{place}</span>
        <CueSymbol type={cue.type} />
        <span>
          <span className="rk-cue__text">{cue.text}</span>
          {note && <small className="rk-cue__draft"> {note}</small>}
        </span>
      </button>
      {children}
    </li>
  );
}

interface AddedRowProps {
  cue: AddedCue;
  place: string;
  shown: boolean;
  locked: boolean;
  onShow: () => void;
  onDraft: (draft: CueDraft | null) => void;
}

function AddedRow({ cue, place, shown, locked, onShow, onDraft }: AddedRowProps) {
  const [editing, setEditing] = useState(false);
  const name = `${place} ${cue.text}`;
  return (
    <Row cue={cue} place={place} shown={shown} note="New, not saved yet" onShow={onShow}>
      {editing ? (
        <CueForm
          text={cue.text}
          type={cue.type}
          label={`Edit ${name}`}
          blocked={locked}
          onCancel={() => setEditing(false)}
          onDone={(text, type) => {
            setEditing(false);
            onDraft({ ...cue, text, type });
          }}
        />
      ) : (
        <div className="rk-cue__body rk-cue__actions">
          <button type="button" className="rk-btn" aria-label={`Edit: ${name}`} disabled={locked} onClick={() => setEditing(true)}>Edit</button>
          <button type="button" className="rk-btn" aria-label={`Remove: ${name}`} disabled={locked} onClick={() => onDraft(null)}>Remove</button>
        </div>
      )}
    </Row>
  );
}

interface NewProps {
  copy: RouteSummary;
  units: Units;
  placing: Placing;
  locked: boolean;
  onPlacing: (placing: Placing | null, look?: boolean) => void;
  onDone: (cue: AddedCue) => void;
}

function NewCueForm({ copy, units, placing, locked, onPlacing, onDone }: NewProps) {
  const { m, passes, missed } = placing;
  const [typed, setTyped] = useState("");
  const intro = useRef<HTMLParagraphElement>(null);
  useEffect(() => intro.current?.focus(), []);
  const metres = (text: string) => (text.trim() ? Number(text.replace(",", ".")) * PER_UNIT[units] : NaN);
  // Follows a click on the map, but leaves alone what was typed.
  useEffect(() => {
    if (m !== null) setTyped((t) => (Math.abs(Number(t.replace(",", ".")) * PER_UNIT[units] - m) < 1 ? t : (m / PER_UNIT[units]).toFixed(2)));
  }, [m, units]);
  const look = () => m !== null && !passes.length && onPlacing(placing, true);
  const type = (text: string) => {
    setTyped(text);
    const at = metres(text);
    // The length itself is shown rounded, so typing what it says has to work.
    const rounding = 0.05 * PER_UNIT[units];
    onPlacing({ m: at >= 0 && at <= copy.length_m + rounding ? Math.min(at, copy.length_m) : null, passes: [] });
  };
  const wrong = typed.trim() !== "" && m === null && !missed;
  return (
    <CueForm
      text=""
      type="Danger"
      label="Add a cue"
      done="Add"
      blocked={m === null || locked}
      onCancel={() => onPlacing(null)}
      onDone={(text, kind) => {
        if (m === null) return;
        const [lat, lon] = placeAt(copy.track, copy.length_m, m);
        onDone({ do: "add", at_m: Math.round(m * 10) / 10, lat, lon, text, type: kind });
      }}
    >
      <p ref={intro} tabIndex={-1}>Click the route on the map, or type the distance.</p>
      <label className="rk-field">
        Where ({units})
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={typed}
          aria-invalid={wrong}
          aria-describedby="new-cue-problem"
          onChange={(e) => type(e.target.value)}
          onBlur={look}
          onKeyDown={(e) => e.key === "Enter" && look()}
        />
      </label>
      <p id="new-cue-problem" role="alert" className="rk-note rk-problem">{missed ? "That is not on the route. Click closer to the line." : wrong && `Type a distance from 0 to ${distance(copy.length_m, units)}.`}</p>
      {passes.length > 1 && (
        <fieldset className="rk-passes">
          <legend>The route comes by here {passes.length} times. Pick the one that needs the cue.</legend>
          <div className="rk-cue__actions">
            {passes.map((at) => (
              <button key={at} type="button" className="rk-btn" aria-pressed={at === m} onClick={() => onPlacing({ m: at, passes })}>{distance(at, units)} {units}</button>
            ))}
          </div>
        </fieldset>
      )}
    </CueForm>
  );
}
