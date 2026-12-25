/** Whether the cue sheet has, for each control, a cue of the type Control (RUSA's rules for permanents) and how to leave (also its handbook for brevets). */
import type { Control, CueNote, LatLon, RouteSummary } from "../api/types";
import { turnOf } from "./checks";
import { isAdded, type AddedCue, type CueDraft, type CueDrafts } from "./cueDrafts";
import { distancesOn, metresBetween } from "./geo";
import { passesOf, placeAt } from "./onRoute";

export const CONTROL = "Control";

const SAVED_WITH = ["control-", "leave-"];
/** Whether an added cue belongs to a control. */
export const isForControl = (draftId: string) => SAVED_WITH.some((start) => draftId.startsWith(start));

export const NUMBERED = /^\W*(contr[oô]le?|checkpoint)\s*#?\s*\d+\b/i;
const MENTIONED = /\b(contr[oô]le?|checkpoint)s?\b/i;
const DEPART = /\b(depart|leave|leaving|exit|continue|proceed|return|retrace|turn (left|right|around))\b/i;
const DIRECTION = /\b(left|right|straight|north|south|east|west|back|head|go|follow|u-?turn)\b/i;
/** "Food on left" says where the food is, not where to go. */
const BESIDE = /\b(on|to) (the |your )?(left|right)\b/gi;
const LEAVE_ID = "leave-";

const LEAVE_WITHIN_M = 160; // a tenth of a mile, as exact as a cue sheet is
const ON_SITE_M = 300; // an icon can stand at the building, away from the road
const AT_FINISH_M = 300;
const NEXT_POINT_M = 100;

const isControl = (type: string) => type.toLowerCase() === "control";

export const leaveId = (at_m: number) => `${LEAVE_ID}${Math.round(at_m)}`;

export interface ControlCheck {
  id: string;
  name: string;
  at_m: number;
  at: LatLon;
  /** What is on the cue sheet for it now, in another type. */
  retype?: { cue: CueNote; draft: CueDraft };
  /** That was fixed here, and is not saved yet. */
  retyped?: { cue: CueNote; undo: CueDraft | null };
  /** The cue that is missing. Null when the route comes by more than once, so the visitor has to say which time. */
  missing?: AddedCue | null;
  /** No cue says how to leave. This is where it goes. */
  leave?: Pick<AddedCue, "at_m" | "lat" | "lon">;
}

type Shown = CueNote & { saved?: CueNote };

/** The cue sheet as it will be after saving. */
function cuesAfter(cues: CueNote[], drafts: CueDrafts): Shown[] {
  const kept = cues.flatMap((c): Shown[] => {
    const d = drafts[c.id];
    if (d?.do === "remove") return [];
    return [d?.do === "edit" ? { ...c, text: d.text, type: d.type, saved: c } : { ...c, saved: c }];
  });
  const added = Object.entries(drafts).flatMap(([id, d]): Shown[] => (isAdded(d) ? [{ ...d, id }] : []));
  return [...kept, ...added].sort((a, b) => a.at_m - b.at_m);
}

const saysHowToLeave = (c: CueNote) =>
  c.id.startsWith(LEAVE_ID) || turnOf(c.type) !== undefined ||
  (!isControl(c.type) && c.type !== "Danger" && (DEPART.test(c.text) || (c.type !== "Food" && DIRECTION.test(c.text.replace(BESIDE, "")))));

/** The next point of the line, because cues on one point can come in any order. */
function justAfter({ track, length_m }: RouteSummary, along: number[], at_m: number): Pick<AddedCue, "at_m" | "lat" | "lon"> {
  const next = along.find((m) => m > at_m + 1);
  const m = next !== undefined && next - at_m <= NEXT_POINT_M ? next : at_m;
  const [lat, lon] = placeAt(track, length_m, m);
  return { at_m: Math.round(m * 10) / 10, lat, lon };
}

export function controlChecks(copy: RouteSummary, cues: CueNote[], drafts: CueDrafts): { all: number; open: ControlCheck[] } {
  const now = cuesAfter(cues, drafts);
  const along = distancesOn(copy.track, copy.length_m);
  const near = (c: { at_m: number }, m: number, within: number) => Math.abs(c.at_m - m) <= within;
  const check = (id: string, name: string, cue: Shown | undefined, at_m: number, at: LatLon): ControlCheck => {
    const out: ControlCheck = { id, name, at_m, at };
    if (cue?.saved && !isControl(cue.type)) {
      out.retype = { cue, draft: { do: "edit", text: cue.text, type: CONTROL } };
    } else if (cue?.saved && !isControl(cue.saved.type)) {
      const d = drafts[cue.id];
      out.retyped = { cue, undo: d?.do === "edit" && d.text !== cue.saved.text ? { ...d, type: cue.saved.type } : null };
    }
    const from = cue ? now.indexOf(cue) : -1;
    const leaves = (cue && DEPART.test(cue.text)) || now.some((c, i) => c !== cue && saysHowToLeave(c) && c.at_m <= at_m + LEAVE_WITHIN_M && (cue ? i > from : c.at_m >= at_m));
    if (!leaves && copy.length_m - at_m > AT_FINISH_M) out.leave = justAfter(copy, along, at_m);
    return out;
  };

  const typed = now.filter((c) => isControl(c.type));
  // Not a second cue about a control that has one.
  const byCue = now.filter((c) => isControl(c.type) || (NUMBERED.test(c.text) && !typed.some((t) => near(t, c.at_m, 1000))));
  const all = byCue.map((c) => check(`control-${c.id}`, nameOf(c, copy.controls), c, c.at_m, [c.lat, c.lon]));
  const gone = cues.filter((c) => drafts[c.id]?.do === "remove");
  const isCue = (p: Control, c: CueNote) => near(c, p.at_m, 1000) && metresBetween([p.lat, p.lon], [c.lat, c.lon]) <= 500;
  for (const p of copy.controls) {
    // The visitor took it out, or it is an icon away from the line: the list of missing controls has those.
    if (byCue.some((c) => isCue(p, c)) || gone.some((c) => isCue(p, c))) continue;
    const at = placeAt(copy.track, copy.length_m, p.at_m);
    if (metresBetween([p.lat, p.lon], at) > ON_SITE_M) continue;
    const id = `control-${Math.round(p.at_m)}`;
    const other = now.find((c) => c.saved && near(c, p.at_m, ON_SITE_M) && MENTIONED.test(c.text) && !DEPART.test(c.text));
    if (other) {
      all.push(check(id, p.name, other, other.at_m, [other.lat, other.lon]));
      continue;
    }
    const found = check(id, p.name, undefined, p.at_m, at);
    const once = passesOf(copy.track, copy.length_m, [p.lat, p.lon], ON_SITE_M).length < 2;
    found.missing = once ? { do: "add", at_m: p.at_m, lat: at[0], lon: at[1], text: p.label.slice(0, 500), type: CONTROL } : null;
    if (!once) delete found.leave; // first it has to be clear which time
    all.push(found);
  }
  const open = all.filter((c) => c.retype || c.retyped || c.missing !== undefined || c.leave).sort((a, b) => a.at_m - b.at_m);
  return { all: all.length, open };
}

const SAYS_CONTROL = /^\W*(photo |info |open )?(contr[oô]le?|checkpoint)\b( (photo|info|open)(?=\s*(\W|$)))*\W*/i;

/** What the server calls it, or the start of its text for a cue that is not on the copy yet. Never empty. */
function nameOf(cue: CueNote, controls: Control[]): string {
  const known = controls.find((p) => Math.abs(p.at_m - cue.at_m) <= 1)?.name.trim();
  if (known) return known;
  const short = NUMBERED.exec(cue.text)?.[0] ?? cue.text.replace(SAYS_CONTROL, "").split(/[,;:(]| on (?:left|right)\b/)[0];
  return /[\p{L}\d]/u.test(short) ? short.trim().slice(0, 40) : CONTROL;
}
