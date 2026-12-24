import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { SideResizer } from "./SideResizer";

const width = () => document.documentElement.style.getPropertyValue("--rk-side-width");
const bar = () => screen.getByRole("separator", { name: "Width of the list" });

/** Nothing has a size in these tests, so the list says the width that was set, or 400. */
function show() {
  render(<main><div data-testid="list" /><SideResizer /></main>);
  screen.getByTestId("list").getBoundingClientRect = () => ({ width: parseFloat(width()) || 400 }) as DOMRect;
}

beforeEach(() => {
  document.documentElement.style.removeProperty("--rk-side-width");
  Object.assign(window, { innerWidth: 1600 });
  show();
});

it("follows a drag, and remembers it", () => {
  const drag = (to: number) => fireEvent.pointerMove(bar(), { clientX: to, pointerId: 1 });
  bar().setPointerCapture = () => undefined;
  drag(900);
  expect(width()).toBe(""); // only passing over it
  fireEvent.pointerDown(bar(), { clientX: 400, button: 0, pointerId: 1 });
  drag(650);
  expect(width()).toBe("650px");
  drag(5000);
  expect(width()).toBe("1240px"); // the map keeps 360
  drag(600);
  fireEvent.pointerUp(bar(), { clientX: 600, pointerId: 1 });
  drag(900);
  expect(width()).toBe("600px");
  cleanup();
  document.documentElement.style.removeProperty("--rk-side-width");
  show();
  expect(width()).toBe("600px");
  fireEvent.doubleClick(bar());
  expect([width(), localStorage.getItem("routekeeper.side")]).toEqual(["", null]);
});

it("can be moved with the keyboard", () => {
  fireEvent.keyDown(bar(), { key: "ArrowRight" });
  expect([width(), bar().getAttribute("aria-valuenow")]).toEqual(["424px", "424"]);
  fireEvent.keyDown(bar(), { key: "Home" });
  fireEvent.keyDown(bar(), { key: "ArrowLeft" });
  expect(width()).toBe("340px");
  fireEvent.keyDown(bar(), { key: "End" });
  expect(width()).toBe("1240px");
});
