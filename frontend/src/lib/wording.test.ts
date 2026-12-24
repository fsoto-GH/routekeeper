import { describe, expect, it } from "vitest";
import { comparison, difference } from "../test/fixture";
import { copyStatus, explainText, mapLabel, placeText, rideSummary, routeFacts, spanText } from "./wording";

const now = new Date(2026, 5, 1);

describe("places", () => {
  it.each([
    ["Harvard", 1665, "1.7 km after Harvard"],
    ["Woodstock", -2961.7, "3.0 km before Woodstock"],
    ["Harvard", -24.6, "At Harvard control"],
    ["Control 2", 120, "At Control 2"],
    ["Start", 100, "At the start"],
    ["Start", 2000, "2.0 km after the start"],
    ["Finish", -2000, "2.0 km before the finish"],
    ["Finish", 0, "At the finish"],
  ])("%s at %d m", (name, offset_m, text) => expect(placeText({ name, offset_m }, "km")).toBe(text));

  it("follows the units", () => {
    expect(placeText({ name: "Harvard", offset_m: 1765 }, "mi")).toBe("1.1 mi after Harvard");
    expect(spanText(difference(3), "mi")).toBe("mi 63.0 to 63.2");
    expect(spanText(difference(1), "km")).toBe("km 66.0");
  });
});

describe("explanations", () => {
  it("describes a detour and a skipped section", () => {
    expect(explainText(difference(5), "km")).toBe(
      "The route takes 1.4 km here. You rode 3.0 km and got up to 920 m away from it.",
    );
    expect(explainText(difference(5, { kind: "skip", route_m: 670, ride_m: 38 }), "km")).toBe(
      "The route has 0.7 km here that you did not ride.",
    );
  });

  it("adds what else matters", () => {
    const text = explainText(difference(5, { crosses_start: true, incomplete: true }), "km");
    expect(text).toContain("through the start and finish");
    expect(text).toContain("Some ride data is missing here");
  });
});

describe("summaries", () => {
  it("names the ride, its direction and coverage", () => {
    expect(rideSummary(comparison, now).long).toBe("Compared with your ride on April 11. You covered 96.5% of the route.");
    const reverse = { ...comparison, direction: "reverse" as const, coverage_pct: 100, ride: { ...comparison.ride, date: null } };
    expect(rideSummary(reverse, now).long).toBe("Compared with your ride, ridden in reverse. You covered 100% of the route.");
    expect(rideSummary(reverse, now).short).toBe("Your ride, in reverse, 100% of the route covered");
  });

  it("counts controls", () => {
    expect(routeFacts(comparison.route, "km")).toBe("166.2 km, 3 controls");
    expect(routeFacts({ ...comparison.route, controls: [] }, "km")).toBe("166.2 km, no controls");
    expect(routeFacts({ ...comparison.route, controls: comparison.route.controls.slice(1, 2) }, "km")).toBe("166.2 km, 1 control");
  });

  it("says what the copy would be", () => {
    expect(copyStatus(comparison, { 1: "use" }, "km")).toBe("2 of 2 left to decide. The original stays as it is.");
    expect(copyStatus(comparison, { 3: "keep", 5: "keep" }, "km")).toBe("No changes to make, so there is nothing to copy.");
    expect(copyStatus(comparison, { 3: "use", 5: "use" }, "km")).toBe(
      "The copy will be 168.4 km (now 166.2). Creating the copy is coming next. The original stays as it is.",
    );
  });

  it("labels the map", () => {
    expect(mapLabel(comparison.differences, 3)).toBe("Map of difference 3");
    expect(mapLabel(comparison.differences, null)).toBe("Map of the whole route with 5 numbered differences");
    expect(mapLabel([], null)).toBe("Map of the whole route");
  });
});
