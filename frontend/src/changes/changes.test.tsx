import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { Changes, CueNote, CuesRequest } from "../api/types";
import { comparison, difference } from "../test/fixture";
import { answers, calls, json, session, startMockApi } from "../test/mockApi";
import type { RideMapEvents, RideMapState } from "../map/rideMap";

const map = vi.hoisted(() => ({ last: null as unknown }));
vi.mock("../map/RouteMap", () => ({ default: (props: unknown) => ((map.last = props), null) }));
const lookup = vi.hoisted(() => ({ followDifference: vi.fn(), roadAfterTurn: vi.fn(), crossingsOn: vi.fn() }));
vi.mock("../roads/lookup", () => lookup);
const shown = () => map.last as RideMapState & Pick<RideMapEvents, "onPlace" | "onPick"> & { viewKey: number };

const cue = (text: string, type: string, at_m: number): CueNote => ({ id: `${type}-${at_m}`, text, type, at_m, lat: 42.5, lon: -88.5 });
const d = difference(5);
const changes: Changes = {
  copy: { ...comparison.route, id: "777", name: "Lakes Loop (edited)", url: "https://ridewithgps.com/routes/777", length_m: 168_400 },
  original: { ...comparison.route, id: "123", url: "https://ridewithgps.com/routes/123" },
  visibility: "private", editable: true, no_cues: false,
  sections: [{
    n: 1, from_m: 138_000, to_m: 141_000, original_from_m: 137_500, original_to_m: 138_900,
    line: d.ride_line, original_line: d.route_line, near: { name: "Woodstock", offset_m: 2000 },
  }],
  new_cues: [cue("4 turns close together (check road names)", "Generic", 3100), cue("Left (check road name)", "Left", 11_000), cue("Right onto Oak St", "Right", 12_000)],
  edited_cues: [{ ...cue("Right onto Main St", "Right", 20_000), was: "Main St" }],
  cues: [], check_cues: [], removed_cues: [cue("Turn right onto Elm St", "Right", 30_000)],
  new_icons: [], lost_controls: [{ text: "Control 2", lat: 42.4, lon: -88.4 }],
};
const answer = (c: Partial<Changes> = {}) => () => json({ ...changes, ...c });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const card = (title: string) => screen.getByRole("heading", { name: title }).closest("details")!;
const rows = (title: string) => [...card(title).querySelectorAll(".rk-cue__head")].map((b) => b.textContent);

beforeEach(() => {
  lookup.followDifference.mockResolvedValue(null);
  lookup.roadAfterTurn.mockResolvedValue(null);
  window.history.replaceState(null, "", "/?changes=777");
  startMockApi({ "/api/session": session({}), "/api/changes/777": answer() });
});

async function open() {
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Lakes Loop (edited)" });
}

describe("the changes in a copy", () => {
  it("open from their address and show what to check", async () => {
    await open();
    expect(screen.getByText("Private")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lakes Loop" }).getAttribute("href")).toBe("https://ridewithgps.com/routes/123");
    expect(screen.getByRole("link", { name: "Open it on RideWithGPS" }).getAttribute("href")).toBe("https://ridewithgps.com/routes/777");
    expect(button(/^1 138.0 to 141.0 km 2.0 km after Woodstock \+1.6 km/)).toBeTruthy();
    expect(rows("New cues")).toEqual(["3.1 km4 turns close together", "11.0 kmLeft", "12.0 kmRight onto Oak St"]);
    expect(within(card("New cues")).getByText(/^2 still need a road name\. Names that were filled in/)).toBeTruthy();
    expect(rows("Reworded cues")).toEqual(["20.0 kmRight onto Main St was: Main St"]);
    expect([card("Missing controls").open, card("New cues").open, card("Removed cues").open]).toEqual([true, true, false]);
    expect(screen.queryByText("May be wrong now")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the comparison" })).toBeNull();
  });

  it("mark the new warnings on the map, each place once", async () => {
    const rails = cue("Railroad tracks", "Danger", 5000);
    const icon = { text: "Railroad tracks", type: "caution", lat: 42.5, lon: -88.5, at_m: 5000 };
    answers["/api/changes/777"] = answer({ new_cues: [...changes.new_cues, rails], new_icons: [icon, { ...icon, lat: 42.6, at_m: 9000 }] });
    await open();
    expect(rows("New map icons")).toEqual(["5.0 kmRailroad tracks", "9.0 kmRailroad tracks"]);
    await waitFor(() => expect(shown()).toBeTruthy());
    const places = shown().places!;
    expect(places.map((p) => p.label)).toEqual(["New warning, 5.0 km Railroad tracks", "New warning, 9.0 km Railroad tracks"]);
    act(() => shown().onPick(places[0].key));
    expect(within(card("New cues")).getByRole("button", { name: /^5.0 km/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(card("New map icons")).getByRole("button", { name: /^9.0 km/ }));
    expect(shown().spot).toEqual([42.6, -88.5]);
  });

  it("go to a change or a cue on the map", async () => {
    await open();
    await waitFor(() => expect(shown()).toBeTruthy());
    const before = shown().viewKey;
    fireEvent.click(button(/^11.0 km/));
    expect(shown().spot).toEqual([42.5, -88.5]);
    expect(shown().viewKey).toBeGreaterThan(before);
    const [west, south, east, north] = shown().view!;
    expect(west < -88.5 && east > -88.5 && south < 42.5 && north > 42.5 && east - west < 0.01).toBe(true);
    fireEvent.click(button(/^1 138.0/));
    expect([shown().spot, shown().selected]).toEqual([null, 1]);
    expect(screen.getByText("The copy takes 3.0 km here. The original takes 1.4 km, from 137.5 to 138.9 km.")).toBeTruthy();
    fireEvent.click(button(/Show whole route/));
    expect(shown().selected).toBeNull();
  });

  it("say when there are no cues, or no changes", async () => {
    answers["/api/changes/777"] = answer({ no_cues: true, sections: [], visibility: null });
    await open();
    expect(screen.getByRole("alert").textContent).toContain("no cue sheet");
    expect(screen.queryByText("New cues")).toBeNull();
    expect(screen.queryByText("Private")).toBeNull();
    expect(screen.getByText("The line is the same as the original.")).toBeTruthy();
  });
});

describe("changing cues", () => {
  const checked = { ...changes, check_cues: [cue("Turn right onto Burma Rd", "Right", 40_000), cue("Casey's on right", "Food", 41_000)] };
  const posts = () => calls.filter((c) => c.path === "/api/cues").map((c) => JSON.parse(String(c.init!.body)) as CuesRequest);
  const stored = () => JSON.parse(localStorage.getItem("routekeeper.cues") ?? "[]") as unknown;
  const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  beforeEach(() => (answers["/api/changes/777"] = () => json(checked)));

  it("keeps, edits and removes, and only then saves to the copy", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    fireEvent.click(button("Keep: 41.0 km Casey's on right"));
    expect(within(card("May be wrong now")).getByText("1 of 2 decided")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull(); // keeping changes nothing

    fireEvent.click(button("Edit: 40.0 km Turn right onto Burma Rd"));
    expect(shown().spot).toEqual([42.5, -88.5]);
    change("Text", "  Continue   on Burma Rd ");
    change("Symbol", "Straight");
    fireEvent.click(button("Done"));
    expect(rows("May be wrong now")[0]).toBe("40.0 kmContinue on Burma Rd was: Turn right onto Burma Rd Edited, not saved yet");
    fireEvent.click(button(/^12.0 km/));
    fireEvent.click(button("Remove: 12.0 km Right onto Oak St"));
    expect(posts()).toEqual([]);

    answers["/api/cues"] = () => json({ changes: { ...checked, check_cues: [checked.check_cues[1]], new_cues: changes.new_cues.slice(0, 2) } });
    fireEvent.click(button("Save 2 cue changes to the copy"));
    await screen.findByText("2 changes saved to the copy.");
    expect(posts()).toEqual([{
      copy: "777", original: "", attempt: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
      cues: [{ id: "Right-40000", action: "edit", text: "Continue on Burma Rd", type: "Straight" }, { id: "Right-12000", action: "remove" }],
    }]);
    expect(rows("New cues")).toHaveLength(2);
    expect(stored()).toEqual([["777", { "Food-41000": { do: "keep" } }]]);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("can be undone, and unchanged text is no change", async () => {
    await open();
    fireEvent.click(button("Remove: 40.0 km Turn right onto Burma Rd"));
    fireEvent.click(button("Undo: 40.0 km Turn right onto Burma Rd"));
    fireEvent.click(button("Edit: 40.0 km Turn right onto Burma Rd"));
    fireEvent.click(button("Done"));
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    fireEvent.click(button("Edit: 41.0 km Casey's on right"));
    expect(screen.getByLabelText<HTMLSelectElement>("Symbol").value).toBe("Food");
    change("Text", " ");
    expect(button("Done").disabled).toBe(true);
  });

  it("are still there after leaving the page", async () => {
    await open();
    fireEvent.click(button("Remove: 40.0 km Turn right onto Burma Rd"));
    cleanup();
    await open();
    expect(button("Save 1 cue change to the copy")).toBeTruthy();
  });

  it("drops a change to a cue that is not the same any more, and says so", async () => {
    await open();
    fireEvent.click(button("Remove: 40.0 km Turn right onto Burma Rd"));
    fireEvent.click(button("Remove: 41.0 km Casey's on right"));
    answers["/api/cues"] = () => json({ detail: "Some of these cues were changed on RideWithGPS in the meantime, so nothing was saved." }, 409);
    answers["/api/changes/777"] = () => json({ ...checked, check_cues: [checked.check_cues[1]] });
    fireEvent.click(button("Save 2 cue changes to the copy"));
    await screen.findByText(/nothing was saved/);
    await screen.findByText(/^1 cue is not the same on RideWithGPS any more/);
    expect(button("Save 1 cue change to the copy")).toBeTruthy();
  });

  it("keeps them when the visitor has to connect first, or no answer comes", async () => {
    await open();
    fireEvent.click(button("Remove: 40.0 km Turn right onto Burma Rd"));
    answers["/api/cues"] = () => json({ detail: "Connect RideWithGPS to save to the copy." }, 401);
    fireEvent.click(button("Save 1 cue change to the copy"));
    const link = await screen.findByRole("link", { name: "Connect RideWithGPS, then save again" });
    expect(link.getAttribute("target")).toBe("_blank");
    delete answers["/api/cues"];
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText(/may or may not be saved/);
    expect(button("Save 1 cue change to the copy")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Connect/ })).toBeNull();
  });

  it("reads the copy again when the answer has no changes in it", async () => {
    await open();
    fireEvent.click(button("Remove: 40.0 km Turn right onto Burma Rd"));
    answers["/api/cues"] = () => json({ changes: null });
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText("1 change saved to the copy.");
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/changes/777")).toHaveLength(2));
  });

  it("ticks off new turns, also through an edit and its save", async () => {
    const box = (name: string) => screen.queryByRole<HTMLInputElement>("checkbox", { name: `Checked: ${name}` });
    const count = () => card("New cues").querySelector(".rk-checklist__count")!.textContent;
    await open();
    expect(within(card("May be wrong now")).queryByRole("checkbox")).toBeNull();
    fireEvent.click(box("12.0 km Right onto Oak St")!);
    expect([count(), box("12.0 km Right onto Oak St")!.checked]).toEqual(["1 of 3 checked", true]);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull(); // only a note

    fireEvent.click(button(/^11.0 km/));
    fireEvent.click(button("Edit: 11.0 km Left"));
    change("Text", "Left onto Elm St");
    fireEvent.keyDown(screen.getByLabelText("Text"), { key: "Enter" });
    expect([count(), box("11.0 km Left")!.checked]).toEqual(["2 of 3 checked", true]);
    fireEvent.click(box("11.0 km Left")!);
    expect([count(), box("11.0 km Left")!.checked]).toEqual(["1 of 3 checked", false]);
    expect(button("Save 1 cue change to the copy")).toBeTruthy(); // the edit is still there
    fireEvent.click(box("11.0 km Left")!);

    const after = { ...cue("Left onto Elm St", "Left", 11_000), id: "new" };
    answers["/api/cues"] = () => json({ changes: { ...checked, new_cues: [changes.new_cues[0], after, changes.new_cues[2]] } });
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText("1 change saved to the copy.");
    expect([count(), box("11.0 km Left onto Elm St")!.checked]).toEqual(["2 of 3 checked", true]);

    fireEvent.click(button(/^3.1 km/));
    fireEvent.click(button(/^Remove: 3.1 km/));
    expect(box("3.1 km 4 turns close together")).toBeNull();
  });

  it("is not ticked while it is edited, until Done or Cancel", async () => {
    const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Checked: 12.0 km Right onto Oak St" });
    const state = () => [card("New cues").querySelector(".rk-checklist__count")!.textContent, box().checked];
    const edit = () => fireEvent.click(button("Edit: 12.0 km Right onto Oak St"));
    await open();
    fireEvent.click(box());
    fireEvent.click(button(/^12.0 km/));
    edit();
    expect(state()).toEqual(["3", false]);
    change("Text", "Something else");
    fireEvent.click(button("Cancel"));
    expect(state()).toEqual(["1 of 3 checked", true]);
    expect(rows("New cues")[2]).toBe("12.0 kmRight onto Oak St");

    fireEvent.click(box());
    edit();
    fireEvent.click(button("Cancel"));
    expect(state()).toEqual(["3", false]); // it was not checked before either
    edit();
    fireEvent.click(button("Done"));
    expect(state()).toEqual(["1 of 3 checked", true]);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();

    edit();
    change("Text", "Right onto Oak Street");
    fireEvent.click(box()); // the same as Done
    expect(state()).toEqual(["1 of 3 checked", true]);
    expect(button("Save 1 cue change to the copy")).toBeTruthy();
  });

  it("starts with the name from the map", async () => {
    lookup.roadAfterTurn.mockResolvedValue("Orth Road");
    await open();
    await within(card("New cues")).findAllByText("The map says Orth Road");
    fireEvent.click(button(/^11.0 km/));
    fireEvent.click(button("Edit: 11.0 km Left"));
    expect(screen.getByLabelText<HTMLInputElement>("Text").value).toBe("Turn left onto Orth Road");
  });

  it("is not offered for a route that was not made here", async () => {
    answers["/api/changes/777"] = () => json({ ...checked, editable: false });
    await open();
    fireEvent.click(button(/^40.0 km/));
    expect(screen.queryByRole("button", { name: /^(Keep|Edit|Remove): / })).toBeNull();
    expect(screen.queryByText("Add cues")).toBeNull();
    expect(screen.getByText(/only be edited here on a copy that routekeeper made/)).toBeTruthy();
  });
});

describe("adding cues", () => {
  const withCue = { ...changes, cues: [cue("RR tracks", "Danger", 49_900)] };
  const posts = () => calls.filter((c) => c.path === "/api/cues").map((c) => JSON.parse(String(c.init!.body)) as CuesRequest);
  const own = () => screen.getByRole("heading", { name: "Your own cues" }).closest<HTMLElement>(".rk-checklist")!;
  const where = () => screen.getByLabelText<HTMLInputElement>("Where (km)");
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const onLine = (k: number) => comparison.route.track[k];
  const crossing = (at_m: number, diagonal = false) => ({ at_m, at: [42.1, -88.1], diagonal });

  beforeEach(() => {
    answers["/api/changes/777"] = () => json(withCue);
    lookup.crossingsOn.mockReset().mockResolvedValue([crossing(20_000), crossing(50_000), crossing(90_000, true)]);
  });

  it("finds the railroad crossings without a cue, and saves the ones that are added", async () => {
    await open();
    expect(lookup.crossingsOn).not.toHaveBeenCalled(); // it loads a lot
    fireEvent.click(button("Find railroad crossings"));
    await screen.findByText(/^These have no cue yet\. 1 other has one\./);
    fireEvent.click(button(/^20.0 km Railroad tracks/));
    expect(shown().spot).toEqual([42.1, -88.1]);
    fireEvent.click(button("Add: 20.0 km Railroad tracks"));
    expect(within(own()).getByText("New, not saved yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add: 20.0 km Railroad tracks" })).toBeNull();
    fireEvent.click(button("Edit: 20.0 km Railroad tracks"));
    type("Text", "Rough railroad tracks");
    fireEvent.click(button("Done"));
    fireEvent.click(button("Add: 90.0 km Diagonal railroad tracks!"));
    expect(screen.getByText("All 3 crossings on the map have a cue.")).toBeTruthy();
    fireEvent.click(button("Remove: 90.0 km Diagonal railroad tracks!"));
    expect(button("Add: 90.0 km Diagonal railroad tracks!")).toBeTruthy();

    const saved = { ...cue("Rough railroad tracks", "Danger", 19_980), id: "saved" };
    answers["/api/cues"] = () => json({ changes: { ...withCue, cues: [...withCue.cues, saved], new_cues: [saved] } });
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText("1 change saved to the copy.");
    expect(posts()[0].cues).toEqual([{ action: "add", at_m: 20_000, lat: 42.1, lon: -88.1, text: "Rough railroad tracks", type: "Danger" }]);
    expect(rows("New cues")).toEqual(["20.0 kmRough railroad tracks"]);
    expect(within(card("New cues")).getByText("1 of 1 checked")).toBeTruthy(); // whoever wrote it has checked it
    expect(within(own()).queryAllByRole("listitem")).toEqual([]);
  });

  it("keeps the focus where the work is, when a button goes away", async () => {
    await open();
    fireEvent.click(button("Find railroad crossings"));
    fireEvent.click(await screen.findByRole("button", { name: "Add: 20.0 km Railroad tracks" }));
    expect(document.activeElement?.textContent).toBe("Railroad crossings");
    fireEvent.click(button("Remove: 20.0 km Railroad tracks"));
    expect(document.activeElement?.textContent).toBe("Your own cues");
    fireEvent.click(button(/^11.0 km/));
    fireEvent.click(button("Remove: 11.0 km Left"));
    expect(document.activeElement?.textContent).toMatch(/^11.0 km/);
    fireEvent.click(button("Undo: 11.0 km Left"));
    expect(document.activeElement?.textContent).toMatch(/^11.0 km/);
  });

  it("keeps a form that is open while the copy is saved, and the map that is there", async () => {
    await open();
    await waitFor(() => expect(shown()).toBeTruthy());
    const base = (map.last as { base: unknown }).base;
    fireEvent.click(button(/^12.0 km/));
    fireEvent.click(button("Remove: 12.0 km Right onto Oak St"));
    let finish: (r: Response) => void = () => undefined;
    answers["/api/cues"] = () => new Promise<Response>((resolve) => (finish = resolve));
    fireEvent.click(button("Add a cue"));
    type("Where (km)", "42.5");
    type("Text", "Gravel");
    fireEvent.click(button("Save 1 cue change to the copy"));
    expect(button("Add").disabled).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "Add a cue" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Text").value).toBe("Gravel");
    await act(async () => finish(json({ changes: { ...withCue, new_cues: changes.new_cues.slice(0, 2) } })));
    await screen.findByText("1 change saved to the copy.");
    expect((map.last as { base: unknown }).base).toBe(base);
    fireEvent.click(button("Add"));
    expect(within(own()).getByRole("button", { name: /^42.5 km Gravel/ })).toBeTruthy();
  });

  it("takes the length that it shows as a distance", async () => {
    answers["/api/changes/777"] = () => json({ ...withCue, copy: { ...changes.copy, length_m: 168_360 } });
    await open();
    fireEvent.click(button("Add a cue"));
    type("Where (km)", "168.4");
    type("Text", "Finish");
    expect(button("Add").disabled).toBe(false);
  });

  it("can try again when the map does not answer", async () => {
    lookup.crossingsOn.mockRejectedValueOnce(new Error("tiles 500"));
    await open();
    fireEvent.click(button("Find railroad crossings"));
    await screen.findByText("The map could not be read.");
    fireEvent.click(button("Try again"));
    await screen.findByText(/^These have no cue yet/);
  });

  it("puts a cue where the map is clicked", async () => {
    await open();
    await waitFor(() => expect(shown()).toBeTruthy());
    expect(shown().placing).toBe(false);
    fireEvent.click(button("Add a cue"));
    expect(shown().placing).toBe(true);
    expect(button("Add").disabled).toBe(true);
    act(() => shown().onPlace([10, 10], 30));
    expect(screen.getByRole("alert").textContent).toBe("That is not on the route. Click closer to the line.");
    const before = shown().viewKey;
    act(() => shown().onPlace(onLine(1), 30));
    expect(Number(where().value)).toBeGreaterThan(0);
    expect(shown().spot![0]).toBeCloseTo(onLine(1)[0], 4);
    expect(shown().viewKey).toBe(before); // the map stays where the visitor is looking
    act(() => shown().onPlace([10, 10], 30));
    expect(screen.getByRole("alert").textContent).toContain("not on the route");
    expect(shown().spot).not.toBeNull(); // a miss keeps the place that was there
    type("Text", "Loose gravel");
    fireEvent.click(button("Add"));
    expect(shown().placing).toBe(false);
    expect(within(own()).getByRole("button", { name: /km Loose gravel New, not saved yet$/ })).toBeTruthy();
    expect(shown().spot).toBeNull();
  });

  it("puts a cue at a distance, and keeps it when leaving the page", async () => {
    await open();
    fireEvent.click(button("Add a cue"));
    type("Where (km)", "999");
    expect(screen.getByRole("alert").textContent).toBe("Type a distance from 0 to 168.4.");
    type("Where (km)", "42,5");
    fireEvent.blur(where());
    expect([where().value, shown().spot !== null]).toEqual(["42,5", true]);
    type("Text", "Store on left");
    type("Symbol", "Food");
    fireEvent.click(button("Add"));
    cleanup();
    await open();
    expect(within(own()).getByRole("button", { name: /^42.5 km Store on left/ })).toBeTruthy();
    fireEvent.click(button("Remove: 42.5 km Store on left"));
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("does not offer a cue again that was saved without an answer", async () => {
    await open();
    fireEvent.click(button("Add a cue"));
    type("Where (km)", "42.5");
    type("Text", "Gravel");
    fireEvent.click(button("Add"));
    const saved = { ...cue("Gravel", "Danger", 42_490), id: "saved" };
    answers["/api/changes/777"] = () => json({ ...withCue, cues: [...withCue.cues, saved], new_cues: [saved] });
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText(/may or may not be saved/);
    await waitFor(() => expect(rows("New cues")).toEqual(["42.5 kmGravel"]));
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });
});

describe("the controls on the cue sheet", () => {
  const block = () => screen.getByRole("heading", { name: "Controls" }).closest<HTMLElement>(".rk-checklist")!;
  const posts = () => calls.filter((c) => c.path === "/api/cues").map((c) => JSON.parse(String(c.init!.body)) as CuesRequest);
  const spot = (m: number) => ({ at_m: m, lat: 42.5, lon: -88.5 });
  const note: CueNote = { id: "c3", text: "Control 3: photo of the bridge", type: "Generic", ...spot(106_000) };
  const sheet = [note, { id: "go", text: "Continue NW on Smith Rd", type: "Generic", ...spot(106_010) }];
  const only = (cues: CueNote[]) => () => json({ ...changes, copy: { ...changes.copy, controls: [] }, cues });

  it("makes a note a Control cue, which can be undone, and saves it", async () => {
    answers["/api/changes/777"] = only(sheet);
    await open();
    expect(within(block()).getByRole("link", { name: "RUSA's rules for permanents" }).getAttribute("href")).toContain("rusa.org/node/549");
    fireEvent.click(within(block()).getByRole("button", { name: "Make it a Control cue: 106.0 km Control 3" }));
    expect(within(block()).getByText(/Will be a Control cue, not saved yet/)).toBeTruthy();
    fireEvent.click(within(block()).getByRole("button", { name: "Undo: 106.0 km Control 3" }));
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    fireEvent.click(within(block()).getByRole("button", { name: /^Make it a Control cue/ }));
    answers["/api/cues"] = () => json({ changes: { ...changes, copy: { ...changes.copy, controls: [] }, cues: [{ ...note, id: "c3b", type: "Control" }, sheet[1]] } });
    fireEvent.click(button("Save 1 cue change to the copy"));
    await screen.findByText("1 change saved to the copy.");
    expect(posts()[0].cues).toEqual([{ id: "c3", action: "edit", text: note.text, type: "Control" }]);
    expect(within(block()).getByText("The control has a Control cue, and a cue for how to leave where one is needed.")).toBeTruthy();
  });

  it("adds how to leave, right after the control", async () => {
    answers["/api/changes/777"] = only([{ ...note, type: "Control" }]);
    await open();
    fireEvent.click(within(block()).getByRole("button", { name: "Add how to leave: 106.0 km Control 3" }));
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Left from store" } });
    fireEvent.click(button("Add"));
    expect(within(block()).queryAllByRole("listitem")).toEqual([]);
    expect(within(block()).getByText("Nothing is missing any more once you save the copy.")).toBeTruthy();
    const own = screen.getByRole("heading", { name: "Your own cues" }).closest<HTMLElement>(".rk-checklist")!;
    expect(within(own).getByText("Left from store")).toBeTruthy();
    fireEvent.click(within(own).getByRole("button", { name: /^Remove: / }));
    expect(within(block()).getByText("No cue says how to leave it.")).toBeTruthy();
  });
});

describe("when they cannot be shown", () => {
  it("asks for the original if the copy does not name it", async () => {
    answers["/api/changes/777"] = () => json({ detail: "Add the link of the original." }, 422);
    answers["/api/changes/777?original=123"] = answer();
    render(<App />);
    const field = await screen.findByLabelText("Link or number of the original route");
    fireEvent.change(field, { target: { value: "x" } });
    fireEvent.click(button("Show the changes"));
    expect(screen.getByText("That is not a RideWithGPS route link or number.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "https://ridewithgps.com/routes/123" } });
    fireEvent.click(button("Show the changes"));
    await screen.findByRole("heading", { level: 1, name: "Lakes Loop (edited)" });
    expect(window.location.search).toBe("?changes=777&original=123");
  });

  it("offers to connect for a private copy, and tries again", async () => {
    answers["/api/changes/777"] = () => json({ detail: "This account is not allowed to see that route." }, 403);
    render(<App />);
    expect((await screen.findByRole("link", { name: "Connect RideWithGPS" })).getAttribute("href")).toBe("/api/rwgps/login?tab=1");
    answers["/api/changes/777"] = answer();
    fireEvent.click(button("Try again"));
    await screen.findByRole("heading", { level: 1, name: "Lakes Loop (edited)" });
  });
});

describe("from the start screen", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));

  it("opens a copy by its link, and lists it from then on", async () => {
    render(<App />);
    const field = screen.getByLabelText("Link or number of the copy");
    fireEvent.click(button("See the changes"));
    expect(screen.getByText("That is not a RideWithGPS route link or number.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "ridewithgps.com/routes/777" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByRole("heading", { level: 1, name: "Lakes Loop (edited)" });
    expect(window.location.search).toBe("?changes=777");
    fireEvent.click(button("New comparison"));
    expect(window.location.search).toBe("");
    fireEvent.click(await screen.findByRole("button", { name: /^Lakes Loop \(edited\)/ }));
    await screen.findByText("Private");
  });

  it("follows the browser's back button", async () => {
    render(<App />);
    window.history.replaceState(null, "", "/?changes=777");
    fireEvent.popState(window);
    await screen.findByText("Private");
    window.history.replaceState(null, "", "/");
    fireEvent.popState(window);
    expect(screen.getByRole("heading", { level: 1, name: "Compare a route with your ride" })).toBeTruthy();
  });
});

describe("right after making the copy", () => {
  const copy = { id: "777", url: changes.copy.url, name: "Lakes Loop (edited)", length_m: 168_400, visibility: "private", visibility_ok: true, cues_ok: true };

  async function make(answer: object) {
    window.history.replaceState(null, "", "/");
    const route = { ...comparison.route, id: "12345678" };
    Object.assign(answers, {
      "/api/session": session({ connected: true }),
      "/api/routes/12345678": () => json(route),
      "/api/compare": () => json({ ...comparison, route, differences: [difference(3)] }),
      "/api/copy": () => json({ ...copy, ...answer }),
    });
    const { container } = render(<App />);
    fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "12345678" } });
    await screen.findByText("166.2 km, 3 controls", undefined, { timeout: 2000 });
    fireEvent.click(button("GPX or FIT file"));
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["ride"], "ride.fit")] } });
    fireEvent.click(button("Compare"));
    fireEvent.click(await screen.findByRole("button", { name: "Use my line" }));
    fireEvent.click(button("Create an edited copy"));
    fireEvent.click(await screen.findByRole("button", { name: "Create the copy" }));
  }

  it("shows it, and goes back to the comparison with its decisions", async () => {
    await make({});
    await screen.findByText(/Your copy is ready\. The original is/);
    fireEvent.click(button("Back to the comparison"));
    expect(button("Use my line").getAttribute("aria-pressed")).toBe("true");
    expect(button("See what changed")).toBeTruthy();
  });

  it("warns that it is not private, also when the changes cannot be read", async () => {
    answers["/api/changes/777"] = () => json({ detail: "RideWithGPS did not answer." }, 502);
    await make({ visibility_ok: false });
    await screen.findByText("RideWithGPS did not answer.");
    expect(screen.getByText(/could not be made private/)).toBeTruthy();
    answers["/api/changes/777"] = answer({ visibility: "public" });
    fireEvent.click(button("Try again"));
    await screen.findByText(/Your copy is ready\. The original is/);
    expect(screen.getByText(/could not be made private/)).toBeTruthy();
    expect(screen.getByText("Public")).toBeTruthy();
  });
});
