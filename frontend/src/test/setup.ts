import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

beforeEach(() => localStorage.setItem("routekeeper.units", "km"));
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
