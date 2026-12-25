import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Comparison } from "./api/types";
import { comparison as fixture } from "./test/fixture";
import { answers, calls, json, session, startMockApi } from "./test/mockApi";

const comparison: Comparison = { ...fixture, route: { ...fixture.route, id: "12345678" } };

vi.mock("./map/RouteMap", () => ({ default: () => null }));

beforeEach(() => {
  startMockApi({
    "/api/session": session({}),
    "/api/routes/12345678": () => json(comparison.route),
    "/api/compare": () => json(comparison),
  });
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });

async function fillForm() {
  const { container } = render(<App />);
  fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "ridewithgps.com/routes/12345678" } });
  await screen.findByText("166.2 km, 3 controls", undefined, { timeout: 2000 });
  fireEvent.click(button("GPX or FIT file"));
  fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["ride"], "ride.fit")] } });
}

async function openResults(answer: Partial<Comparison> = {}) {
  answers["/api/compare"] = () => json({ ...comparison, ...answer });
  await fillForm();
  fireEvent.click(button("Compare"));
  return screen.findByRole("heading", { level: 1, name: "Lakes Loop" });
}

describe("starting a comparison", () => {
  it("sends the route number and the files, then shows the results", async () => {
    const heading = await openResults();
    const body = calls.find((c) => c.path === "/api/compare")!.init!.body as FormData;
    expect(body.get("route")).toBe("12345678");
    expect((body.get("files") as File).name).toBe("ride.fit");
    expect(body.has("trip")).toBe(false);
    await waitFor(() => expect(document.activeElement === heading).toBe(true));
    expect(button(/^3 101.5 to 101.7 km 1.8 km after Harvard/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("2 of 2 left to decide. The original stays as it is.")).toBeTruthy();
  });

  it("shows the server's sentence and keeps the form", async () => {
    answers["/api/compare"] = () => json({ detail: "Too many comparisons are running. Try again in a minute." }, 503, { "Retry-After": "60" });
    await fillForm();
    fireEvent.click(button("Compare"));
    await screen.findByText("Too many comparisons are running. Try again in 1 minute.");
    expect(screen.getByLabelText<HTMLInputElement>(/link or route number/).value).toBe("ridewithgps.com/routes/12345678");
    expect(screen.getByText("ride.fit")).toBeTruthy();
    expect(button("Compare").disabled).toBe(false);
  });

  it("can be cancelled while it runs", async () => {
    answers["/api/compare"] = () => new Promise(() => undefined);
    await fillForm();
    fireEvent.click(button("Compare"));
    expect(screen.getByText(/can take up to a minute/)).toBeTruthy();
    fireEvent.click(button("Cancel"));
    expect(calls.find((c) => c.path === "/api/compare")!.init!.signal!.aborted).toBe(true);
    expect(button("Compare").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("says when a route cannot be read", async () => {
    answers["/api/routes/999"] = () => json({ detail: "No such route on RideWithGPS." }, 404);
    render(<App />);
    fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "999" } });
    await screen.findByText("No such route on RideWithGPS.", undefined, { timeout: 2000 });
    expect(button("Compare").disabled).toBe(true);
  });
});

describe("the RideWithGPS connection", () => {
  it("offers to connect when that is possible", async () => {
    render(<App />);
    expect(await screen.findByRole("button", { name: "Connect RideWithGPS" })).toBeTruthy();
  });

  it("starts with files when it is not set up", async () => {
    answers["/api/session"] = session({ can_connect: false });
    render(<App />);
    expect(await screen.findByText("Choose files")).toBeTruthy();
    fireEvent.click(button("RideWithGPS"));
    expect(screen.getByText(/not set up here/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect RideWithGPS" })).toBeNull();
  });

  it("lists rides, loads more, and sends the chosen one", async () => {
    const ride = (id: string) => ({ id, name: `Ride ${id}`, date: "2026-04-11", length_m: 42300 });
    answers["/api/session"] = session({ connected: true });
    answers["/api/rides?page=1"] = () => json({ rides: [ride("7")], next_page: 2 });
    answers["/api/rides?page=2"] = () => json({ rides: [ride("8")], next_page: null });
    render(<App />);
    await screen.findByText("Ride 7");
    fireEvent.click(button("Show more"));
    fireEvent.click(await screen.findByText("Ride 8"));
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "12345678" } });
    fireEvent.click(button("Compare"));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/compare")).toBe(true));
    const body = calls.find((c) => c.path === "/api/compare")!.init!.body as FormData;
    expect(body.get("trip")).toBe("8");
    expect(body.has("files")).toBe(false);
  });

  it("finds rides by name without starting the comparison", async () => {
    const ride = (id: string) => ({ id, name: `Ride ${id}`, date: "2026-04-11", length_m: 42300 });
    answers["/api/session"] = session({ connected: true });
    answers["/api/rides?page=1"] = () => json({ rides: [ride("7"), ride("8")], next_page: 2 });
    answers["/api/rides?page=1&name=eagles%204"] = () => json({ rides: [ride("9")], next_page: null });
    answers["/api/rides?page=1&name=zzz"] = () => json({ rides: [], next_page: null });
    render(<App />);
    fireEvent.click(await screen.findByText("Ride 7"));
    const box = screen.getByLabelText("Find a ride by name");
    fireEvent.change(box, { target: { value: "eagles" } });
    fireEvent.change(box, { target: { value: "eagles 4 " } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText("Ride 9");
    expect(screen.queryByText("Ride 7")).toBeNull();
    expect(calls.filter((c) => c.path.startsWith("/api/rides"))).toHaveLength(2);
    fireEvent.change(box, { target: { value: "zzz" } });
    await screen.findByText('No ride has "zzz" in its name.');
    fireEvent.change(box, { target: { value: "" } });
    await screen.findByText("Ride 8");
  });

  it("asks to connect again when the connection has expired", async () => {
    answers["/api/session"] = session({ connected: true });
    answers["/api/rides?page=1"] = () => json({ detail: "Your RideWithGPS connection has expired. Connect it again." }, 401);
    render(<App />);
    await screen.findByText(/has expired/);
    expect(button("Connect RideWithGPS")).toBeTruthy();
  });
});

describe("results", () => {
  it("updates the length of the copy with each decision", async () => {
    await openResults();
    fireEvent.click(button("Use my line"));
    expect(screen.getByText("1 of 2 left to decide. The original stays as it is.")).toBeTruthy();
    fireEvent.click(button(/^5 137.5/));
    fireEvent.click(button("Use my line"));
    expect(screen.getByText(/^The copy will be 168.4 km \(now 166.2\)/)).toBeTruthy();
    fireEvent.click(button("Keep the route"));
    expect(screen.getByText(/^The copy will be 166.9 km/)).toBeTruthy();
    fireEvent.click(button("mi, Miles"));
    expect(screen.getByText(/^The copy will be 103.7 mi/)).toBeTruthy();
  });

  it("goes to the next one to decide", async () => {
    await openResults();
    const next = () => screen.queryByRole("button", { name: /^Next to decide/ });
    expect(next()).toBeNull();
    fireEvent.click(button("Keep the route"));
    expect(next()!.textContent).toMatch(/^Next to decide: 137.5 to /);
    fireEvent.click(next()!);
    expect(button(/^5 137.5/).getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement === button(/^5 137.5/)).toBe(true);
    expect(next()).toBeNull();
    fireEvent.click(button("Keep the route"));
    expect(next()).toBeNull(); // nothing left
  });

  it("leaves a side trip out of the line and its length", async () => {
    const differences = comparison.differences.map((d) =>
      d.n === 3 ? { ...d, side_trips: [{ cuts: [[0, 4]] as [number, number][], at_m: 0, length_m: 400, turned_back: false }] } : d,
    );
    await openResults({ differences });
    const box = () => screen.queryByRole<HTMLInputElement>("checkbox", { name: "Leave out the side trip at the start (0.4 km)" });
    fireEvent.click(box()!);
    expect(box()!.checked).toBe(true);
    expect(button(/^3 101.5.*\+0.3 km/)).toBeTruthy();
    fireEvent.click(button("Use my line"));
    fireEvent.click(button(/^5 137.5/));
    expect(box()).toBeNull();
    fireEvent.click(button("Keep the route"));
    expect(await screen.findByText(/^The copy will be 166.5 km/)).toBeTruthy();
    fireEvent.click(button(/^3 101.5/));
    fireEvent.click(box()!);
    expect(await screen.findByText(/^The copy will be 166.9 km/)).toBeTruthy();
    fireEvent.click(button("Keep the route"));
    expect(box()).toBeNull();
  });

  it("leaves out a wrong turn from the start, and can put it back", async () => {
    const trip = { cuts: [[0, 4]] as [number, number][], at_m: 0, length_m: 400, turned_back: true };
    await openResults({ differences: comparison.differences.map((d) => (d.n === 3 ? { ...d, side_trips: [trip] } : d)) });
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "Leave out the side trip at the start (0.4 km)" });
    expect(box.checked).toBe(true);
    expect(button(/^3 101.5.*\+0.3 km/)).toBeTruthy();
    fireEvent.click(button("Use my line"));
    fireEvent.click(button(/^5 137.5/));
    fireEvent.click(button("Keep the route"));
    expect(await screen.findByText(/^The copy will be 166.5 km/)).toBeTruthy();
    fireEvent.click(button(/^3 101.5/));
    fireEvent.click(screen.getByRole("checkbox", { name: /^Leave out the side trip/ }));
    expect(await screen.findByText(/^The copy will be 166.9 km/)).toBeTruthy();
  });

  it("offers the routes compared before", async () => {
    await openResults();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "New comparison" }));
    const field = screen.getByLabelText<HTMLInputElement>(/link or route number/);
    expect(screen.queryByText("Recently compared")).toBeNull(); // its route is still filled in
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(button("Lakes Loop 166.2 km"));
    expect(field.value).toBe("12345678");
    await screen.findByText("166.2 km, 3 controls", undefined, { timeout: 2000 });
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(button("Clear this list"));
    expect(screen.queryByText("Recently compared")).toBeNull();
    expect(localStorage.getItem("routekeeper.routes")).toBeNull();
  });

  it("lets a spur be used but gives no choice for a gap", async () => {
    await openResults();
    fireEvent.click(button(/^1 66.0 km Out and back/));
    expect(button("Keep the route").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Use my line"));
    expect(button(/^1 66.0 km Out and back.*using your line/)).toBeTruthy();
    fireEvent.click(button(/^4 .* km No ride data/));
    expect(screen.getByText(/so it was not checked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use my line" })).toBeNull();
  });

  it("says so when nothing differs", async () => {
    await openResults({ differences: [] });
    expect(screen.getByText("No differences found. Your ride followed the route.")).toBeTruthy();
    expect(screen.queryByText("Possible route changes")).toBeNull();
  });

  it("goes back to the form with the route still filled in", async () => {
    await openResults();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "New comparison" }));
    expect(screen.getByLabelText<HTMLInputElement>(/link or route number/).value).toBe("ridewithgps.com/routes/12345678");
  });
});

describe("the way back to a comparison", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  const header = () => within(screen.getByRole("banner"));
  const decided = () => screen.getByText("1 of 2 left to decide. The original stays as it is.");

  it("keeps the decisions when a new comparison is started", async () => {
    const heading = await openResults();
    fireEvent.click(button("Use my line"));
    fireEvent.click(header().getByRole("button", { name: "New comparison" }));
    expect(button("Compare")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Lakes Loop" })).toBeNull();
    fireEvent.click(button("Back to the comparison"));
    expect(decided()).toBeTruthy();
    expect(document.activeElement === heading).toBe(true);
  });

  it("follows the browser's Back and Forward, also with the guide open", async () => {
    await openResults();
    fireEvent.click(button("Use my line"));
    const results: unknown = window.history.state;
    fireEvent.click(header().getByRole("button", { name: "Guide" }));
    fireEvent.popState(window); // to the guide
    expect(decided()).toBeTruthy();
    window.history.replaceState(null, "", "/");
    fireEvent.popState(window);
    expect(button("Compare")).toBeTruthy();
    window.history.replaceState(results, "", "/");
    fireEvent.popState(window);
    expect(decided()).toBeTruthy();
  });

  it("begins with no decisions when another ride is compared", async () => {
    const { route } = comparison;
    await openResults();
    fireEvent.click(button("Use my line"));
    fireEvent.click(header().getByRole("button", { name: "New comparison" }));
    answers["/api/compare"] = () => json({ ...comparison, route: { ...route, name: "Another ride" } });
    fireEvent.click(button("GPX or FIT file"));
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [new File(["ride"], "b.fit")] } });
    await waitFor(() => expect(button("Compare").disabled).toBe(false));
    fireEvent.click(button("Compare"));
    await screen.findByRole("heading", { level: 1, name: "Another ride" });
    expect(screen.getByText(/^2 of 2 left to decide/)).toBeTruthy();
  });

  it("warns before the page is closed, once something is decided", async () => {
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    await openResults();
    expect(leaving()).toBe(false);
    fireEvent.click(button("Use my line"));
    expect(leaving()).toBe(true);
  });
});

it("offers to connect again when a comparison says the sign-in is gone", async () => {
  answers["/api/session"] = session({ connected: true });
  answers["/api/rides?page=1"] = () => json({ rides: [{ id: "7", name: "Ride 7", date: "2026-04-11", length_m: 42300 }], next_page: null });
  answers["/api/compare"] = () => json({ detail: "Connect RideWithGPS to use one of your rides." }, 401);
  render(<App />);
  fireEvent.click(await screen.findByText("Ride 7"));
  fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "12345678" } });
  answers["/api/session"] = session({});
  fireEvent.click(button("Compare"));
  await screen.findByText("Connect RideWithGPS to use one of your rides.");
  expect(await screen.findByRole("button", { name: "Connect RideWithGPS" })).toBeTruthy();
});

it("only says so in a tab that was opened to sign in", async () => {
  vi.resetModules();
  window.history.replaceState(null, "", "/?signin=done");
  const { default: FreshApp } = await import("./App");
  render(<FreshApp />);
  expect(screen.getByText("RideWithGPS is connected.")).toBeTruthy();
  expect(screen.getByText(/close this tab and go back to your comparison/)).toBeTruthy();
  expect(window.location.search).toBe("");
  expect(calls).toHaveLength(0);
});
