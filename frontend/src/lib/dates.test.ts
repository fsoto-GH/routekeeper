import { expect, it } from "vitest";
import { longDate, rideDay } from "./dates";

it("reads the date as a local day", () => {
  expect(longDate("2026-04-11", "en-US")).toBe("April 11, 2026");
  expect(longDate(null)).toBeNull();
  expect(longDate("soon")).toBeNull();
});

it("leaves out the year when it is this one", () => {
  expect(rideDay("2026-04-11", new Date(2026, 5, 1), "en-US")).toBe("April 11");
  expect(rideDay("2025-04-11", new Date(2026, 5, 1), "en-US")).toBe("April 11, 2025");
});
