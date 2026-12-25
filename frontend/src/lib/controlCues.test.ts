import { expect, it } from "vitest";
import type { Control, CueNote, LatLon, RouteSummary } from "../api/types";
import { controlChecks } from "./controlCues";
import type { CueDrafts } from "./cueDrafts";

/** Due north from 42 degrees, with a point every 50 m. */
const place = (m: number): LatLon => [42 + m / 111_195, -88];
const LENGTH = 10_000;
const track = Array.from({ length: 201 }, (_, k) => place(k * 50));
const cue = (text: string, type: string, at_m: number): CueNote => ({ id: `${text}@${at_m}`, text, type, at_m, lat: place(at_m)[0], lon: -88 });
const icon = (name: string, at_m: number, east_m = 0): Control => ({ name, label: `${name}, 12 Main St`, at_m, lat: place(at_m)[0], lon: -88 + east_m / 82_600 });
const route = (controls: Control[] = [], line = track, length_m = LENGTH): RouteSummary => ({ id: "1", name: "R", url: null, length_m, loop: false, track: line, controls });
const check = (cues: CueNote[], controls: Control[] = [], drafts: CueDrafts = {}) => {
  const { all, open } = controlChecks(route(controls), cues, drafts);
  return { all, open: open.map((c) => [c.name, ...(c.retype ? ["type"] : []), ...(c.retyped ? ["fixed"] : []), ...(c.missing !== undefined ? ["missing"] : []), ...(c.leave ? ["leave"] : [])]) };
};

const control = cue("Control 2: Walgreen's on right, 2155 Randall Rd", "Control", 5000);

it.each([
  ["Left from store", "Generic", 5000], ["Continue West on Binnie Road", "Generic", 5050], ["Depart control and continue east", "Generic", 5010],
  ["Quick right onto W Main St", "Right", 5100], ["Return the way you came", "Generic", 5000],
])("takes %s as how to leave", (text, type, at) => {
  expect(check([control, cue(text, type, at)])).toEqual({ all: 1, open: [] });
});

it.each([
  ["Food on left", "Food", 5010], ["Restroom on the right", "Generic", 5010], ["Loose gravel, keep left", "Danger", 5010], ["Turn left onto Oak St", "Left", 5300], ["Turn left onto Oak St", "Left", 4950],
])("does not take %s (%s, %i m) as how to leave", (text, type, at) => {
  expect(check([cue(text, type, at), control].sort((a, b) => a.at_m - b.at_m))).toEqual({ all: 1, open: [["Control 2", "leave"]] });
});

it("puts how to leave on the next point, so that it comes after the control", () => {
  const [{ leave }] = controlChecks(route(), [control], {}).open;
  expect(leave).toMatchObject({ at_m: 5050 });
  expect(leave!.lat).toBeCloseTo(place(5050)[0], 6);
});

it("asks nothing of the finish, but does of the start", () => {
  expect(check([cue("Control 1: park", "Control", 0), cue("Control 3: park", "Control", LENGTH - 20)]).open).toEqual([["Control 1", "leave"]]);
});

it("sees a control that is written as another kind of cue", () => {
  const note = cue("Control 3: photo of stone arch bridge to left", "Generic", 5000);
  const go = cue("Continue NW on South Smith Road", "Generic", 5010);
  expect(check([note, go]).open).toEqual([["Control 3", "type"]]);
  expect(check([cue("Checkpoint 3 - bridge", "Food", 5000), go]).open).toEqual([["Checkpoint 3", "type"]]);
  const { retype } = controlChecks(route(), [note, go], {}).open[0];
  expect(retype!.draft).toMatchObject({ do: "edit", text: note.text, type: "Control" });
  expect(check([note, go], [], { [note.id]: retype!.draft }).open).toEqual([["Control 3", "fixed"]]);
  // One that belongs to a real Control cue is only a note.
  expect(check([control, cue("Control 2 is open 24 hours", "Generic", 5000), cue("Exit left", "Generic", 5050)]).open).toEqual([]);
});

it("keeps a reworded text when the kind is undone", () => {
  const note = cue("Control 3", "Generic", 5000);
  const undo = (text: string) => controlChecks(route(), [note], { [note.id]: { do: "edit", text, type: "Control" } }).open[0].retyped!.undo;
  expect(undo("Control 3")).toBeNull();
  expect(undo("Control 3: store")).toMatchObject({ do: "edit", text: "Control 3: store", type: "Generic" });
});

it("offers a cue for a control that is only an icon", () => {
  const found = controlChecks(route([icon("Casey's", 5000, 60)]), [], {}).open[0];
  expect(found.missing).toMatchObject({ do: "add", at_m: 5000, text: "Casey's, 12 Main St", type: "Control" });
  expect(check([], [icon("Casey's", 5000, 60)], { "control-5000": found.missing! }).open).toEqual([["Casey's", "leave"]]);
  expect(check([], [icon("Casey's", 5000, 60)], { "control-5000": found.missing!, "leave-5050": { do: "add", ...found.leave!, text: "To the lake", type: "Generic" } })).toEqual({ all: 1, open: [] });
  expect(check([cue("Photo control at Casey's", "Generic", 5050), cue("Exit left", "Generic", 5100)], [icon("Casey's", 5000)]).open).toEqual([["Casey's", "type"]]);
});

it("leaves out an icon that is far from the line, and one whose cue was taken out", () => {
  expect(check([], [icon("Old store", 5000, 900)])).toEqual({ all: 0, open: [] });
  expect(check([control], [icon("Control 2", 5000)], { [control.id]: { do: "remove" } })).toEqual({ all: 0, open: [] });
  expect(check([control, cue("Exit left", "Generic", 5050)], [icon("Control 2", 5000)])).toEqual({ all: 1, open: [] });
});

it("does not guess which time, where the route comes by more than once", () => {
  const back = [...track, ...track.slice(0, -1).reverse()];
  const [found] = controlChecks(route([icon("Casey's", 5000)], back, 2 * LENGTH), [], {}).open;
  expect([found.missing, found.leave]).toEqual([null, undefined]);
});

it("names a control by its place, and never leaves the name empty", () => {
  const name = (text: string, controls: Control[] = []) => check([cue(text, "Control", 5000)], controls).open[0][0];
  expect(name("Control: Casey's on right, 1301 E Main St")).toBe("Casey's");
  expect(name("Control Photo: Monroe Harbor, 400 E Monroe")).toBe("Monroe Harbor");
  expect(["Control", "Control:", "Control Photo", " - ", ""].map((t) => name(t))).toEqual(Array(5).fill("Control"));
  expect(name("Control", [{ ...icon("BP", 5000) }])).toBe("BP"); // the server knew it from the icon
  expect(name("Control", [{ ...icon("BP", 5000), name: "" }])).toBe("Control");
});
