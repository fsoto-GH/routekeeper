import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MapPane } from "./MapPane";

const map = vi.hoisted(() => ({ fails: "import" as "import" | "start" | "render" }));
vi.mock("./importMap", async (real) => {
  const actual = await real<typeof import("./importMap")>();
  return {
    ...actual,
    importMap: async () => {
      if (map.fails === "import") throw new actual.MapNotLoaded();
      return {
        default: ({ onStatus }: { onStatus: (s: string) => void }) => {
          if (map.fails === "render") throw new Error("boom");
          queueMicrotask(() => onStatus("failed"));
          return null;
        },
      };
    },
  };
});

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function show() {
  const { MapPane: Fresh } = (await import("./MapPane")) as { MapPane: typeof MapPane };
  const props = { selected: null, spot: null, viewKey: 1, legend: [["route", "Route"]], onShowWhole: () => undefined, reloadNote: "You will need to compare again." };
  render(<Fresh {...(props as unknown as Parameters<typeof MapPane>[0])} />);
}

it("says that routekeeper may be newer when the map's file is gone, and offers to reload", async () => {
  map.fails = "import";
  await show();
  await screen.findByText(/^The map could not be loaded\. routekeeper may have been updated/);
  expect(screen.getByText("You will need to compare again.")).toBeTruthy();
  expect(screen.queryByText("Route")).toBeNull();
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
  expect(reload).not.toHaveBeenCalled(); // never by itself: that would lose the decisions
  fireEvent.click(screen.getByRole("button", { name: "Reload the page" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

it.each(["start", "render"] as const)("does not offer to reload when the browser cannot show the map (%s)", async (fails) => {
  map.fails = fails;
  await show();
  await screen.findByText(/^The map cannot be shown here/);
  expect(screen.queryByRole("button", { name: "Reload the page" })).toBeNull();
});
