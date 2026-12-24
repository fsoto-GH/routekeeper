import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Comparison } from "./api/types";
import { comparison } from "./test/fixture";

vi.mock("./map/RouteMap", () => ({ default: () => null }));

type Answer = () => Response | Promise<Response>;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const session = (s: object) => () => json({ can_connect: true, connected: false, name: null, ...s });
const answers: Record<string, Answer> = {};
const calls: { path: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls.length = 0;
  Object.assign(answers, {
    "/api/session": session({}),
    "/api/routes/12345678": () => json(comparison.route),
    "/api/compare": () => json(comparison),
  });
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    const answer = answers[path];
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      if (answer) Promise.resolve(answer()).then(resolve);
      else reject(new TypeError(`no answer for ${path}`));
    });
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
    expect(button(/^3 1.8 km after Harvard/).getAttribute("aria-pressed")).toBe("true");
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
    fireEvent.click(button(/^5 17.8 km after Woodstock/));
    fireEvent.click(button("Use my line"));
    expect(screen.getByText(/^The copy will be 168.4 km \(now 166.2\)/)).toBeTruthy();
    fireEvent.click(button("Keep the route"));
    expect(screen.getByText(/^The copy will be 166.9 km/)).toBeTruthy();
    fireEvent.click(button("mi, Miles"));
    expect(screen.getByText(/^The copy will be 103.7 mi/)).toBeTruthy();
    expect(button("Create an edited copy").disabled).toBe(true);
  });

  it("lets a spur be used but gives no choice for a gap", async () => {
    await openResults();
    fireEvent.click(button(/^1 Out and back/));
    expect(button("Keep the route").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Use my line"));
    expect(button(/^1 Out and back.*using your line/)).toBeTruthy();
    fireEvent.click(button(/^4 No ride data/));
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
