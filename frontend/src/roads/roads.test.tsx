import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { CopyRequest, Difference } from "../api/types";
import { lineLength } from "../lib/geo";
import { ResultsScreen } from "../results/ResultsScreen";
import { comparison, difference } from "../test/fixture";
import { calls, json, session, startMockApi } from "../test/mockApi";
import type { Followed } from "./follow";
import { roomAround } from "./useRoads";

const lookup = vi.hoisted(() => ({ followDifference: vi.fn(), roadAfterTurn: vi.fn() }));
vi.mock("./lookup", () => lookup);
vi.mock("../map/RouteMap", () => ({ default: () => null }));

const d = difference(3);
const line = [d.ride_line[0], d.ride_line[d.ride_line.length - 1]];
const answer = (more: Partial<Followed> = {}): Followed => ({
  line, road_m: d.ride_m, two_m: 0, early_m: 0, late_m: 0, names: [{ from_m: -50, to_m: 100, name: "Oak St" }], ...more,
});
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const box = () => screen.queryByRole<HTMLInputElement>("checkbox", { name: "Follow the roads on the map" });
const create = () => button("Create an edited copy");

beforeEach(() => startMockApi({
  "/api/session": session({ connected: true }),
  "/api/copy": () => json({ id: "99", url: "", name: "x", length_m: 1, visibility: "public", visibility_ok: true, cues_ok: true }),
}));

function show(found: () => Promise<Followed | null>) {
  lookup.followDifference.mockImplementation((_: unknown, x: Difference) => (x.n === 3 ? found() : Promise.resolve(null)));
  const c = { ...comparison, route: { ...comparison.route, id: "12" }, differences: [d] };
  render(<ResultsScreen comparison={c} units="km" onRestart={vi.fn()} onShowCopy={vi.fn()} />);
  fireEvent.click(button("Use my line"));
}

async function sentChange() {
  await waitFor(() => expect(create().disabled).toBe(false));
  fireEvent.click(create());
  fireEvent.click(await screen.findByRole("button", { name: "Create the copy" }));
  await waitFor(() => expect(calls.some((c) => c.path === "/api/copy")).toBe(true));
  return (JSON.parse(String(calls.find((c) => c.path === "/api/copy")!.init!.body)) as CopyRequest).changes[0];
}

it("waits for the roads, then sends the line on them with the names", async () => {
  let finish: (f: Followed) => void = () => undefined;
  show(() => new Promise((resolve) => (finish = resolve)));
  await waitFor(() => expect(lookup.followDifference).toHaveBeenCalled());
  expect(create().disabled).toBe(true);
  expect(screen.getByText("Putting your line on the roads...")).toBeTruthy();
  act(() => finish(answer({ early_m: 5, late_m: 8 })));
  await waitFor(() => expect(box()?.checked).toBe(true));
  const sent = await sentChange();
  expect(sent.ride_line).toEqual(line);
  expect([sent.from_m, sent.to_m]).toEqual([d.from_m - 5, d.to_m + 8]);
  expect(sent.on_roads).toBe(true);
  // The names are measured along the line that is sent, so nothing is scaled.
  expect(sent.names).toEqual([{ from_m: -50, to_m: 100, name: "Oak St" }]);
});

it("can go back to the GPS line, and still sends the names", async () => {
  show(() => Promise.resolve(answer({ early_m: 5, late_m: 8 })));
  fireEvent.click(await screen.findByRole("checkbox", { name: "Follow the roads on the map" }));
  expect(box()!.checked).toBe(false);
  const sent = await sentChange();
  expect(sent.ride_line).toEqual(d.ride_line);
  expect(sent.on_roads).toBe(false);
  // From where the GPS line starts, and in the metres of that line.
  const scale = lineLength(d.ride_line) / (lineLength(line) - 13);
  expect(sent.names).toEqual([{ from_m: -55 * scale, to_m: 95 * scale, name: "Oak St" }]);
});

it("says where two roads fit, and what is not on a road", async () => {
  show(() => Promise.resolve(answer({ two_m: 200 })));
  expect(await screen.findByText(/^Two roads fit along 0.2 km, so that part stays on your GPS line/)).toBeTruthy();
});

it.each([
  ["the map cannot be loaded", () => Promise.reject(new Error("offline")), /^The road map could not be loaded/],
  ["no road fits", () => Promise.resolve(null), /^No road on the map clearly fits/],
])("keeps the GPS line when %s", async (_, found, text) => {
  show(found);
  expect(await screen.findByText(text)).toBeTruthy();
  expect(box()).toBeNull();
  expect((await sentChange()).ride_line).toEqual(d.ride_line);
});

it("does not move the ends of a change into the next one", () => {
  const at = (n: number, from_m: number, to_m: number) => ({ ...d, n, from_m, to_m });
  const all = [at(1, 0, 990), at(2, 1000, 2000), at(3, 1980, 3000), at(4, 9000, 9100)];
  expect(all.map((x) => roomAround(x, all))).toEqual([[20, 10], [10, 0], [0, 20], [20, 20]]);
});

it("does not wait forever for a slow map", async () => {
  vi.useFakeTimers();
  try {
    show(() => new Promise(() => undefined));
    await act(() => vi.advanceTimersByTimeAsync(21_000));
    expect(screen.getByText(/^The road map could not be loaded/)).toBeTruthy();
    expect(create().disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("can look at the road map again after it failed", async () => {
  let works = false;
  show(() => (works ? Promise.resolve(answer()) : Promise.reject(new Error("offline"))));
  const again = await screen.findByRole("button", { name: "Try the road map again" });
  works = true;
  fireEvent.click(again);
  await waitFor(() => expect(box()?.checked).toBe(true));
  expect(screen.queryByText(/could not be loaded/)).toBeNull();
  expect((await sentChange()).on_roads).toBe(true);
});
