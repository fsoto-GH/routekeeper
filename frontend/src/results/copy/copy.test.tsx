import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Comparison, Copy, CopyRequest } from "../../api/types";
import { comparison, difference } from "../../test/fixture";
import { answers, calls, json, session, startMockApi } from "../../test/mockApi";
import type { RideMapEvents, RideMapState } from "../../map/rideMap";
import { ResultsScreen } from "../ResultsScreen";

const map = vi.hoisted(() => ({ last: null as unknown }));
vi.mock("../../map/RouteMap", () => ({ default: (props: unknown) => ((map.last = props), null) }));
const lookup = vi.hoisted(() => ({ followDifference: vi.fn(() => Promise.resolve(null)), crossingsOn: vi.fn() }));
vi.mock("../../roads/lookup", () => lookup);

const made: Copy = {
  id: "99", url: "https://ridewithgps.com/routes/99", name: "Lakes Loop (edited)", length_m: 168400,
  visibility: "public", visibility_ok: true, cues_ok: true,
};
const onRestart = vi.fn();
const onShowCopy = vi.fn();
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const sent = () => calls.filter((c) => c.path === "/api/copy");
const dialog = () => screen.queryByRole("dialog");

beforeEach(() => {
  onRestart.mockReset();
  onShowCopy.mockReset();
  startMockApi({ "/api/session": session({ connected: true, name: "Ana" }), "/api/copy": () => json(made) });
});

function show(changes: Partial<Comparison> = {}) {
  const c = { ...comparison, route: { ...comparison.route, id: "12345678" }, ...changes };
  render(<ResultsScreen comparison={c} units="km" onRestart={onRestart} onShowCopy={onShowCopy} />);
}

/** It waits until the lines are on the roads. */
const ready = () => waitFor(() => expect(button("Create an edited copy").disabled).toBe(false));

async function decideAll() {
  fireEvent.click(button("Use my line"));
  fireEvent.click(button(/^5 137.5/));
  fireEvent.click(button("Keep the route"));
  await ready();
}

async function openForm() {
  show();
  await decideAll();
  fireEvent.click(button("Create an edited copy"));
  return screen.findByLabelText<HTMLInputElement>("Name of the copy");
}

describe("when a copy can be made", () => {
  it("needs every change decided and at least one used", async () => {
    show();
    const create = button("Create an edited copy");
    expect(create.disabled).toBe(true);
    await decideAll();
    fireEvent.click(button(/^3 101.5/));
    fireEvent.click(button("Keep the route"));
    expect(create.disabled).toBe(true);
  });

  it("does not wait for a change through the start, nor offers to use it", async () => {
    show({ differences: [difference(3), difference(5, { crosses_start: true })] });
    fireEvent.click(button("Use my line"));
    await ready();
    fireEvent.click(button(/^5 /));
    expect(screen.getByText(/has to be changed by hand on RideWithGPS/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use my line" })).toBeNull();
  });
});

describe("creating it", () => {
  it("sends the name and the chosen differences, and shows what changed", async () => {
    const name = await openForm();
    expect(name.value).toBe("Lakes Loop (edited)");
    expect(screen.getByText("166.9 km (now 166.2), 1 change")).toBeTruthy();
    expect(screen.getByText(/account \(Ana\)/)).toBeTruthy();
    fireEvent.change(name, { target: { value: " Lakes Loop 2 " } });
    fireEvent.click(button("Create the copy"));
    await waitFor(() => expect(onShowCopy).toHaveBeenCalledWith(made));
    expect(dialog()).toBeNull();
    const body = JSON.parse(String(sent()[0].init!.body)) as CopyRequest;
    const { from_m, to_m, ride_line } = difference(3);
    expect(body).toEqual({
      route: "12345678", length_m: comparison.route.length_m, name: "Lakes Loop 2", private: false, changes: [{ from_m, to_m, ride_line, on_roads: false, names: [] }],
      crossings: [], control_icons: comparison.route.controls.map(({ name: text, lat, lon }) => ({ lat, lon, text })),
      attempt: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
    });
  });

  it("sends once for a double click, and cannot be closed or left meanwhile", async () => {
    let finish: (r: Response) => void = () => undefined;
    answers["/api/copy"] = () => new Promise<Response>((resolve) => (finish = resolve));
    await openForm();
    const create = button("Create the copy");
    act(() => {
      create.click();
      create.click();
    });
    fireEvent.click(button("Creating the copy..."));
    expect(sent()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(fireEvent.keyDown(dialog()!, { key: "Escape" })).toBe(false);
    expect(fireEvent(dialog()!, new Event("cancel", { cancelable: true }))).toBe(false);
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    finish(json(made));
    await waitFor(() => expect(onShowCopy).toHaveBeenCalledOnce());
    const later = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it("is public unless the visitor picks private", async () => {
    await openForm();
    const seen = (name: RegExp) => screen.getByRole<HTMLInputElement>("radio", { name });
    expect([seen(/^Public/).checked, seen(/^Private/).checked]).toEqual([true, false]);
    fireEvent.click(seen(/^Private/));
    fireEvent.click(button("Create the copy"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect((JSON.parse(String(sent()[0].init!.body)) as CopyRequest).private).toBe(true);
  });

  it("asks for a name", async () => {
    fireEvent.change(await openForm(), { target: { value: "  " } });
    fireEvent.click(button("Create the copy"));
    expect(screen.getByText("Give the copy a name.")).toBeTruthy();
    expect(sent()).toHaveLength(0);
  });
});

describe("controls without a map icon", () => {
  it("are named before the copy is made, and sent", async () => {
    const [lat, lon] = comparison.route.track[0];
    const bare = (name: string, at_m: number, k: number) => ({ name, label: `${name}: Cafe`, lat: comparison.route.track[k][0], lon: comparison.route.track[k][1], at_m });
    show({ icons: [], route: { ...comparison.route, id: "12345678", controls: [bare("Control 1", 0, 0)] } });
    await decideAll();
    fireEvent.click(button("Create an edited copy"));
    await screen.findByText("This control has no icon on the RideWithGPS map, and will get one in the copy: Control 1 (0.0 km).");
    fireEvent.click(button("Create the copy"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect((JSON.parse(String(sent()[0].init!.body)) as CopyRequest).control_icons).toEqual([{ lat, lon, text: "Control 1: Cafe" }]);
  });
});

describe("railroad crossings", () => {
  const { track } = comparison.route;
  const crossing = (at_m: number, k: number, diagonal = false) => ({ at_m, at: track[k], diagonal });
  const boxes = () => screen.queryAllByRole<HTMLInputElement>("checkbox", { name: /^Warn about it/ });
  const find = async () => {
    fireEvent.click(button("Find railroad crossings"));
    await waitFor(() => expect(boxes().length).toBeGreaterThan(0));
  };
  const places = () => (map.last as RideMapState).places!.map((p) => [p.label, p.on]);
  beforeEach(() => lookup.crossingsOn.mockReset());

  it("can be looked at on the map, and get a cue and an icon when ticked", async () => {
    lookup.crossingsOn.mockResolvedValue([crossing(12_000, 700), crossing(20_000, 1200, true)]);
    show();
    await decideAll();
    expect(lookup.crossingsOn).not.toHaveBeenCalled();
    await find();
    expect(boxes().map((b) => [b.closest("li")!.textContent, b.checked])).toEqual([
      ["12.0 kmRailroad tracks Adds a cue and a map icon", false],
      ["20.0 kmDiagonal railroad tracks! Adds a cue and a map icon", false],
    ]);
    fireEvent.click(button(/^20.0 km/));
    expect((map.last as RideMapState).spot).toEqual(track[1200]);
    expect(button(/^20.0 km/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(boxes()[1]);
    expect(places()).toEqual([["Railroad crossing, 12.0 km", false], ["Railroad crossing, 20.0 km", true]]);
    act(() => (map.last as RideMapEvents).onPick((map.last as RideMapState).places![0].key));
    expect(button(/^12.0 km/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button(/^5 137.5/));
    expect((map.last as RideMapState).spot).toBeNull();

    fireEvent.click(button("Create an edited copy"));
    await screen.findByText("Warnings at 1 railroad crossing, 1 not ticked.");
    fireEvent.click(button("Create the copy"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    const [lat, lon] = track[1200];
    expect((JSON.parse(String(sent()[0].init!.body)) as CopyRequest).crossings).toEqual([
      { at_m: 20_000, lat, lon, text: "Diagonal railroad tracks!", cue: true, icon: true },
    ]);
  });

  it("are looked for again when the line changes, and keep their ticks", async () => {
    lookup.crossingsOn.mockResolvedValue([crossing(12_000, 700), crossing(20_000, 1200)]);
    show();
    await decideAll();
    await find();
    fireEvent.click(boxes()[1]);
    const [line] = lookup.crossingsOn.mock.calls[0] as [{ length_m: number }];
    const longer = line.length_m - comparison.route.length_m;
    expect(longer > 500 && longer < 1000).toBe(true); // the raw GPS line, so a bit more than ride_m

    let answer: (found: unknown) => void = () => undefined;
    lookup.crossingsOn.mockReturnValue(new Promise((r) => (answer = r)));
    fireEvent.click(button(/^5 137.5/));
    fireEvent.click(button("Use my line"));
    await screen.findByText("Looking for railroad crossings on the new line...");
    expect(button("Create an edited copy").disabled).toBe(true); // or the ticked one would be left out
    await act(async () => answer([crossing(12_000, 700), crossing(20_900, 1200)]));
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
    await ready();
  });

  it("are pointed out before the copy is made", async () => {
    lookup.crossingsOn.mockResolvedValue([crossing(12_000, 700)]);
    await openForm();
    expect(screen.getByText(/^No railroad crossings were looked up/)).toBeTruthy();
    fireEvent.click(button("Look for crossings first"));
    expect(dialog()).toBeNull();
    await waitFor(() => expect(boxes()).toHaveLength(1));
    await waitFor(() => expect(document.activeElement?.id).toBe("rails-title"));
    fireEvent.click(button("Create an edited copy"));
    await screen.findByText("The railroad crossing without a warning is not ticked.");
  });

  it("can fail and be tried again", async () => {
    lookup.crossingsOn.mockRejectedValueOnce(new Error("tiles")).mockResolvedValueOnce([]);
    show();
    fireEvent.click(button("Find railroad crossings"));
    await screen.findByText("The map could not be read.");
    fireEvent.click(button("Try again"));
    await screen.findByText(/no tracks that the route crosses/);
  });
});

describe("when creating fails", () => {
  it.each([
    ["no connection", undefined],
    ["a proxy that gave up", () => new Response("<html>", { status: 504 })],
    ["an unreadable answer", () => new Response("{", { status: 200 })],
  ])("says the copy may exist after %s, also when reopened", async (_, answer) => {
    if (answer) answers["/api/copy"] = answer;
    else delete answers["/api/copy"];
    await openForm();
    fireEvent.click(button("Create the copy"));
    await screen.findByText(/the copy may have been made/);
    fireEvent.click(button("Cancel"));
    expect(dialog()).toBeNull();
    fireEvent.click(button("Create an edited copy"));
    await screen.findByLabelText("Name of the copy");
    expect(screen.getByText(/the copy may have been made/)).toBeTruthy();
  });

  it.each([500, 504])("keeps the server's own words when it does not know, and makes the next try a new one (%i)", async (status) => {
    answers["/api/copy"] = () => json({ detail: "RideWithGPS took too long, so the copy may exist." }, status);
    await openForm();
    fireEvent.click(button("Create the copy"));
    await screen.findByText("RideWithGPS took too long, so the copy may exist.");
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Create an edited copy"));
    await screen.findByLabelText("Name of the copy");
    expect(screen.getByText("RideWithGPS took too long, so the copy may exist.")).toBeTruthy();
    fireEvent.click(within(dialog()!).getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    const [a, b] = sent().map((c) => (JSON.parse(String(c.init!.body)) as CopyRequest).attempt);
    expect(a).not.toBe(b);
  });

  it("shows the server's sentence and keeps the name", async () => {
    answers["/api/copy"] = () => json({ detail: "RideWithGPS did not take the route." }, 502);
    fireEvent.change(await openForm(), { target: { value: "Mine" } });
    fireEvent.click(button("Create the copy"));
    await screen.findByText("RideWithGPS did not take the route.");
    expect(screen.getByLabelText<HTMLInputElement>("Name of the copy").value).toBe("Mine");
  });

  it("offers a new comparison when the route has changed", async () => {
    answers["/api/copy"] = () => json({ detail: "The route has changed since you compared it." }, 409);
    await openForm();
    fireEvent.click(button("Create the copy"));
    await screen.findByText("The route has changed since you compared it.");
    expect(screen.queryByRole("button", { name: "Create the copy" })).toBeNull();
    fireEvent.click(button("New comparison"));
    expect(onRestart).toHaveBeenCalledOnce();
  });

  it("goes back to connecting when the sign-in has expired", async () => {
    answers["/api/copy"] = () => json({ detail: "Your RideWithGPS connection has expired." }, 401);
    await openForm();
    fireEvent.click(button("Create the copy"));
    await screen.findByText("Your RideWithGPS connection has expired.");
    const checks = calls.length;
    fireEvent.focus(window);
    expect(calls).toHaveLength(checks); // the old session would only fail again
    const link = screen.getByRole("link", { name: "Connect RideWithGPS" });
    link.parentElement!.addEventListener("click", (e) => e.preventDefault()); // no real tab in a test
    fireEvent.click(link);
    fireEvent.focus(window);
    expect(await screen.findByLabelText("Name of the copy")).toBeTruthy();
  });
});

describe("signing in", () => {
  it("happens in another tab, and carries on with the name kept", async () => {
    fireEvent.change(await openForm(), { target: { value: "Mine" } });
    fireEvent.click(button("Cancel"));
    answers["/api/session"] = session({});
    fireEvent.click(button("Create an edited copy"));
    const link = await screen.findByRole("link", { name: "Connect RideWithGPS" });
    expect(link.getAttribute("href")).toBe("/api/rwgps/login?tab=1");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
    answers["/api/session"] = session({ connected: true });
    fireEvent.focus(window);
    expect((await screen.findByLabelText<HTMLInputElement>("Name of the copy")).value).toBe("Mine");
  });

  it("says when the server cannot connect at all", async () => {
    answers["/api/session"] = session({ can_connect: false });
    show();
    await decideAll();
    fireEvent.click(button("Create an edited copy"));
    expect(await screen.findByText(/not set up to connect to RideWithGPS/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Connect RideWithGPS" })).toBeNull();
  });
});

it("keeps the finished copy at hand, and can make another", async () => {
  await openForm();
  fireEvent.click(button("Create the copy"));
  fireEvent.click(await screen.findByRole("button", { name: "See what changed" }));
  expect(onShowCopy).toHaveBeenCalledTimes(2);
  expect(button("Create another copy").className).not.toContain("primary"); // only once decisions change
  fireEvent.click(button("Use my line"));
  fireEvent.click(button("See the last copy"));
  expect(onShowCopy).toHaveBeenLastCalledWith(made);
  expect(button("Create another copy").className).toContain("primary");
  fireEvent.click(button("Create another copy"));
  fireEvent.click(await screen.findByRole("button", { name: "Create the copy" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
});
