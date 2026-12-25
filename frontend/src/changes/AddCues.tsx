import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CueNote, LatLon, RouteSummary } from "../api/types";
import { isAdded, type AddedCue, type CueDraft, type CueDrafts } from "../lib/cueDrafts";
import { placeAt } from "../lib/onRoute";
import { distance, PER_UNIT, type Units } from "../lib/units";
import { controlChecks, type ControlCheck, leaveId } from "../lib/controlCues";
import { PERMANENT_CONTROLS } from "../lib/rusa";
import { findText, missingCrossings, nothingText, type RailCue } from "../lib/railCues";
import { HelpLink } from "../guide/HelpLink";
import { useCrossings } from "../roads/useCrossings";
import { CueForm, CueSymbol } from "./CueForm";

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

  return (
    <>
      <div className="rk-checklist">
        <div className="rk-checklist__title">
          <h3 ref={controlTitle} tabIndex={-1}>Controls</h3>
          {toDo > 0 && <span className="rk-checklist__count">{toDo}</span>}
          <HelpLink to="controls" />
        </div>
        <p className="rk-dim" role="status">{controlText(controls.all, toDo, toDo === 0 && controlChecks(copy, cues, {}).open.length > 0)}</p>
        {controls.open.length > 0 && (
          <ul>
            {controls.open.map((c) => (
              <ControlRow key={c.id} check={c} place={where(c.at_m)} shown={shown === c.id} locked={locked} onShow={() => onShow(c.id, c.at)} onDraft={fixControl} />
            ))}
          </ul>
        )}
      </div>
      <div className="rk-checklist">
        <div className="rk-checklist__title">
          <h3 ref={railTitle} tabIndex={-1}>Railroad crossings</h3>
          {missing.length > 0 && <span className="rk-checklist__count">{missing.length}</span>}
          <HelpLink to="railroad-crossings" />
        </div>
        <p className="rk-dim" role="status">{railText(search, all.length, missing.length, copy.length_m)}</p>
        {missing.length > 0 && (
          <ul>
            {missing.map((c) => (
              <Row key={c.id} cue={c} place={where(c.at_m)} shown={shown === c.id} onShow={() => onShow(c.id, [c.lat, c.lon])}>
                <button type="button" className="rk-btn rk-cue__add" aria-label={`Add: ${where(c.at_m)} ${c.text}`} disabled={locked} onClick={() => addRails([c])}>Add</button>
              </Row>
            ))}
          </ul>
        )}
        {(!Array.isArray(search) || missing.length > 1) && (
          <div className="rk-checklist__foot">
            {Array.isArray(search) ? (
              <button type="button" className="rk-btn" disabled={locked} onClick={() => addRails(missing)}>Add all {missing.length}</button>
            ) : (
              <button type="button" className={`rk-btn${search === "busy" ? " rk-btn--busy" : ""}`} aria-disabled={search === "busy" || undefined} onClick={() => search !== "busy" && find()}>
                {search === "busy" ? "Looking..." : search === "failed" ? "Try again" : "Find railroad crossings"}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="rk-checklist">
        <div className="rk-checklist__title">
          <h3 ref={ownTitle} tabIndex={-1}>Your own cues</h3>
          {added.length > 0 && <span className="rk-checklist__count">{added.length}</span>}
        </div>
        <p className="rk-dim">{added.length ? "They are added to the copy when you save." : "Add one anywhere on the route, for example for a hazard."}</p>
        {added.length > 0 && (
          <ul>
            {added.map(([id, cue]) => (
              <AddedRow key={id} cue={cue} place={where(cue.at_m)} shown={shown === id} locked={locked} onShow={() => onShow(id, [cue.lat, cue.lon])} onDraft={(d) => {
                onDrafts([[id, d]]);
                toOwn();
              }} />
            ))}
          </ul>
        )}
        {placing ? (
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
        ) : (
          <div className="rk-checklist__foot">
            <button type="button" className="rk-btn" disabled={locked} onClick={() => onPlacing({ m: null, passes: [] })}>Add a cue</button>
          </div>
        )}
      </div>
    </>
  );
}

function controlText(all: number, toDo: number, unsaved: boolean): ReactNode {
  if (!all) return "This copy has no controls that routekeeper can find. To add one, use Add a cue with the symbol Control.";
  if (toDo) {
    return (
      <>
        <a href={PERMANENT_CONTROLS} target="_blank" rel="noopener">RUSA's rules for permanents</a> ask for a Control cue at each control, and a cue for how to leave it. For brevets, its handbook asks for clear instructions for leaving.
      </>
    );
  }
  if (unsaved) return "Nothing is missing any more once you save the copy.";
  return `${all === 1 ? "The control has" : `All ${all} controls have`} a Control cue, and a cue for how to leave where one is needed.`;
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
        {missing === null && <p>It has no Control cue. The route comes by here more than once, so use Add a cue below to pick which time.</p>}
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
  if (!Array.isArray(search)) return findText(length_m);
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
