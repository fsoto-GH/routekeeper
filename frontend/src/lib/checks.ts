import type { Changes, CueNote, LatLon } from "../api/types";
import { metresBetween } from "./geo";
import { distance, type Units } from "./units";

export interface CheckItem {
  /** The same item gets the same key when the page is opened again. */
  key: string;
  text: string;
  /** What the cue said before. */
  was?: string;
  place?: string;
  /** What kind of cue it is, such as "Left" or "Danger". */
  type?: string;
  /** What the map calls the road, for a turn without a name. */
  hint?: string;
  /** Given when it can be changed on the copy. */
  cue?: Pick<CueNote, "id" | "text" | "type">;
  /** The text to start editing with, when it is better than the text it has. */
  suggestion?: string;
  at: LatLon;
}

export interface CheckList {
  /** What is the matter with them, before the title. */
  tag: "Missing" | "New" | "Check" | "Reworded" | "Removed";
  title: "Controls" | "Cues" | "Map Icons";
  hint: string;
  /** Something to look at, so it starts open. */
  open: boolean;
  /** Each cue has to be kept, edited or removed. */
  decide: boolean;
  items: CheckItem[];
}

const TURNS: Record<string, number> = {
  Straight: 0, "Slight Right": 45, Right: 90, "Sharp Right": 135, "Slight Left": -45, Left: -90, "Sharp Left": -135,
};

/** The way a turn goes, in degrees clockwise from straight on. Undefined for anything that is not a turn. */
export const turnOf = (type: string): number | undefined => TURNS[type];

const PHRASES: Record<string, string> = {
  Straight: "Continue", "Slight Right": "Slight right", Right: "Turn right", "Sharp Right": "Turn sharp right",
  "Slight Left": "Slight left", Left: "Turn left", "Sharp Left": "Turn sharp left",
};

/** The symbols to choose from. A cue with another kind can keep it. */
export function symbolsFor(type: string): [value: string, label: string][] {
  const arrows = Object.keys(TURNS).map((t): [string, string] => [t, t[0] + t.slice(1).toLowerCase()]);
  const all: [string, string][] = [...arrows, ["Danger", "Warning"], ["Control", "Control"], ["Food", "Food"], ["Generic", "Note"]];
  return all.some(([t]) => t === type) ? all : [[type, type], ...all];
}

/** What our own cues say until someone adds the name. */
const NO_NAME = / \(check road names?\)$/;
const FROM_MAP = "Names that were filled in for you come from the map, so check them.";
export const needsName = (c: CueNote) => NO_NAME.test(c.text);

function notes(list: string, cues: (CueNote & { was?: string })[], units: Units, canEdit: boolean, hints: Readonly<Record<number, string>> = {}): CheckItem[] {
  const seen = new Map<string, number>();
  const keyOf = (c: CueNote) => {
    const key = `${list}|${c.type}|${c.text}|${Math.round(c.at_m / 100)}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return `${key}|${seen.get(key)}`;
  };
  return cues.map((c) => ({
    key: keyOf(c),
    text: c.text.replace(NO_NAME, ""),
    was: c.was === c.text ? undefined : c.was, // only its symbol is another one
    place: `${distance(c.at_m, units)} ${units}`,
    type: c.type,
    hint: needsName(c) ? hints[c.at_m] : undefined,
    cue: canEdit ? { id: c.id, text: c.text, type: c.type } : undefined,
    suggestion: needsName(c) && hints[c.at_m] && PHRASES[c.type] ? `${PHRASES[c.type]} onto ${hints[c.at_m]}` : undefined,
    at: [c.lat, c.lon],
  }));
}

function namesHint(cues: CueNote[]): string {
  const left = cues.filter(needsName).length;
  if (!cues.some((c) => c.type in TURNS || needsName(c))) return "";
  if (!left) return FROM_MAP;
  if (left === cues.length) return "Add the road names.";
  return `${left} still need${left === 1 ? "s" : ""} a road name. ${FROM_MAP}`;
}

/** What the organizer has to look at on the copy. Only the lists that have something in them. */
export function checkLists(c: Changes, units: Units, hints?: Readonly<Record<number, string>>): CheckList[] {
  const pick = c.editable ? " Pick a cue to edit or remove it." : "";
  const lists: CheckList[] = [
    {
      tag: "Missing",
      title: "Controls",
      hint: `They are no longer on the cue sheet. If riders need them, ${c.editable ? "add them under Custom Cues, with the symbol Control. Their map icon can only be added" : "add them"} on RideWithGPS.`,
      open: true,
      decide: false,
      items: c.lost_controls.map(({ text, lat, lon }): CheckItem => ({ key: `control|${text}`, text, at: [lat, lon] })),
    },
    { tag: "New", title: "Cues", hint: `${namesHint(c.new_cues)}${pick}`.trim(), open: true, decide: false, items: notes("new", c.new_cues, units, c.editable, hints) },
    {
      tag: "New",
      title: "Map Icons",
      hint: "They are on the map of RideWithGPS. To remove or change one, edit the route there.",
      open: true,
      decide: false,
      items: c.new_icons.map((p): CheckItem => ({
        key: `icon|${p.lat}|${p.lon}|${p.text}`,
        text: p.text || "No name",
        place: `${distance(p.at_m, units)} ${units}`,
        type: p.type === "caution" ? "Danger" : "Generic",
        at: [p.lat, p.lon],
      })),
    },
    {
      tag: "Check",
      title: "Cues",
      hint: "The route changes right by these, so they may be wrong now. They are still in your copy.",
      open: true,
      decide: c.editable,
      items: notes("check", c.check_cues, units, c.editable),
    },
    { tag: "Reworded", title: "Cues", hint: "They are not the same as on the original." + pick, open: false, decide: false, items: notes("edited", c.edited_cues, units, c.editable) },
    {
      tag: "Removed",
      title: "Cues",
      hint: "They are not on the copy. Distances are on the original route.",
      open: false,
      decide: false,
      items: notes("removed", c.removed_cues, units, false),
    },
  ];
  return lists.filter((list) => list.items.length > 0);
}

/** The new warnings, to mark on the map. A cue and an icon at one place are one mark, and the cue can be edited. */
export function newWarnings(lists: CheckList[]): CheckItem[] {
  const of = (title: CheckList["title"]) => lists.find((l) => l.tag === "New" && l.title === title)?.items.filter((i) => i.type === "Danger") ?? [];
  const cues = of("Cues");
  return [...cues, ...of("Map Icons").filter((i) => !cues.some((c) => metresBetween(c.at, i.at) < 30))];
}
