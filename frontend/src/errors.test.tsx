import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { UNUSABLE } from "./api/errors";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { comparison as fixture } from "./test/fixture";
import { answers, json, session, startMockApi } from "./test/mockApi";

vi.mock("./map/RouteMap", () => ({ default: () => null }));
const broken = vi.hoisted(() => ({ results: false }));
vi.mock("./results/DifferenceItem", async (real) => {
  const { DifferenceItem } = await real<typeof import("./results/DifferenceItem")>();
  return {
    DifferenceItem: (props: Parameters<typeof DifferenceItem>[0]) => {
      if (broken.results) throw new Error("boom");
      return DifferenceItem(props);
    },
  };
});

const comparison = { ...fixture, route: { ...fixture.route, id: "12345678" } };
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });

beforeEach(() => {
  broken.results = false;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  startMockApi({
    "/api/session": session({}),
    "/api/routes/12345678": () => json(comparison.route),
    "/api/compare": () => json(comparison),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

async function compare() {
  const { container } = render(<App />);
  fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "12345678" } });
  await screen.findByText("166.2 km, 3 controls", undefined, { timeout: 2000 });
  fireEvent.click(button("GPX or FIT file"));
  fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["ride"], "ride.fit")] } });
  fireEvent.click(button("Compare"));
}

it("an answer from an older server gives a message and keeps the form", async () => {
  // The icons and cues came later than the rest of the comparison.
  answers["/api/compare"] = () => json({ ...comparison, cues: undefined, icons: undefined });
  await compare();
  await screen.findByText(UNUSABLE);
  expect(screen.getByLabelText<HTMLInputElement>(/link or route number/).value).toBe("12345678");
  expect(button("Compare").disabled).toBe(false);
  expect(console.error).toHaveBeenCalledWith("Unexpected answer from /api/compare: cues");
});

it("a page that is not the server's answer gives a message", async () => {
  answers["/api/compare"] = () => new Response("<html>Bad gateway</html>");
  await compare();
  await screen.findByText("Something went wrong. Try again.");
});

it("odd answers on the start page leave it working", async () => {
  answers["/api/session"] = () => json(null);
  answers["/api/routes/12345678"] = () => json({ name: "No track" });
  render(<App />);
  fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "12345678" } });
  await waitFor(() => expect(screen.getAllByText(UNUSABLE).length).toBeGreaterThan(0), { timeout: 2000 });
  expect(button("Compare")).toBeTruthy();
});

it("the page of a copy offers to try again", async () => {
  window.history.replaceState(null, "", "/?changes=777");
  answers["/api/changes/777"] = () => json({ copy: comparison.route });
  render(<App />);
  await screen.findByText(UNUSABLE);
  expect(button("Try again")).toBeTruthy();
});

it("a mistake in one screen keeps the rest of the page, and can be tried again", async () => {
  broken.results = true;
  await compare();
  await screen.findByRole("heading", { name: "This screen stopped working" });
  expect(screen.getByText("Error: boom")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Start over" }).getAttribute("href")).toBe("/");
  broken.results = false;
  fireEvent.click(button("Try again"));
  await screen.findByRole("heading", { name: "Lakes Loop" });
  broken.results = true;
  fireEvent.click(button("mi, Miles"));
  await screen.findByRole("heading", { name: "This screen stopped working" });
  fireEvent.click(button("New comparison"));
  expect(button("Compare")).toBeTruthy();
});

it("a part can have its own fallback", () => {
  const onError = vi.fn();
  const Bad = () => {
    throw new Error("boom");
  };
  render(<><p>Still here</p><ErrorBoundary fallback={null} onError={onError}><Bad /></ErrorBoundary></>);
  expect(screen.getByText("Still here")).toBeTruthy();
  expect(onError).toHaveBeenCalledTimes(1);
});
