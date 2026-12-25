import { describe, expect, it } from "vitest";
import { comparison, difference } from "../test/fixture";
import { copyFacts, copyStatus, explainText, kindText, mapLabel, placeText, rideSummary, routeFacts, spanText } from "./wording";

const now = new Date(2026, 5, 1);

describe("places", () => {
  it.each([
    ["Harvard", 1665, "1.7 km after Harvard"],
    ["Woodstock", -2961.7, "3.0 km before Woodstock"],
    ["Harvard", -24.6, "At Harvard control"],
    ["Control 2", 120, "At Control 2"],
    ["Control", 9300, "9.3 km after the previous control"],
    ["Control", -9300, "9.3 km before the next control"],
    ["", -9300, "9.3 km before the next control"],
    ["Control", 20, "At a control"],
    ["Start", 100, "At the start"],
    ["Start", 2000, "2.0 km after the start"],
    ["Finish", -2000, "2.0 km before the finish"],
    ["Finish", 0, "At the finish"],
  ])("%s at %d m", (name, offset_m, text) => expect(placeText({ name, offset_m }, "km")).toBe(text));

  it("follows the units", () => {
    expect(placeText({ name: "Harvard", offset_m: 1765 }, "mi")).toBe("1.1 mi after Harvard");
    expect(spanText(difference(3), "mi")).toBe("63.0 to 63.2 mi");
    expect(spanText(difference(1), "km")).toBe("66.0 km");
  });
});

describe("explanations", () => {
  it("describes a detour and a skipped section", () => {
    expect(explainText(difference(5), "km")).toBe(
      "The route takes 1.4 km here. Your line takes 3.0 km and gets up to 920 m away from it.",
    );
    expect(explainText(difference(5, { kind: "skip", route_m: 670, ride_m: 38 }), "km")).toBe(
      'The route has 0.7 km here that you did not ride. "Use my line" leaves it out of the copy and "Keep the route" leaves it in.',
    );
    expect(explainText(difference(5, { kind: "skip", crosses_start: true }), "km")).not.toContain("Use my line");
  });

  it("tells a route that doubles back from a skipped section", () => {
    const skip = difference(5, { kind: "skip", route_m: 670, ride_m: 210 });
    expect(kindText(skip)).toBe("Skipped part of the route");
    expect(kindText({ ...skip, repeat: true })).toBe("Route doubles back");
    expect(explainText({ ...skip, repeat: true }, "km")).toBe(
      'The route goes back and forth over the same stretch here, 0.5 km more than you rode. This is often a drawing mistake. "Use my line" leaves it out of the copy and "Keep the route" leaves it in.',
    );
    expect(explainText({ ...skip, repeat: true, ride_m: 610 }, "km")).toContain("here, 60 m more than you rode");
  });

  it("adds what else matters", () => {
    const text = explainText(difference(5, { crosses_start: true, incomplete: true }), "km");
    expect(text).toContain("This one runs through the start, so it has to be changed by hand on RideWithGPS.");
    expect(text).toContain("Some ride data is missing here");
  });

  it("does not offer to use what cannot go in a copy", () => {
    expect(explainText(difference(1), "km")).toContain("unless you use it");
    expect(explainText(difference(1, { crosses_start: true }), "km")).not.toContain("unless you use it");
    expect(explainText(difference(4, { crosses_start: true }), "km")).not.toContain("by hand");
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
      "The copy will be 168.4 km (now 166.2). The original stays as it is.",
    );
  });

  it("leaves changes through the start out of the count", () => {
    const differences = [difference(3), difference(5, { crosses_start: true })];
    expect(copyStatus({ ...comparison, differences }, {}, "km")).toMatch(/^1 of 1 left/);
    expect(copyStatus({ ...comparison, differences: [differences[1]] }, {}, "km")).toContain("by hand");
  });

  it("sums up the copy", () => {
    const { length_m } = comparison.route;
    expect(copyFacts(length_m, [difference(3), difference(5)], "km")).toBe("168.4 km (now 166.2), 2 changes");
    expect(copyFacts(length_m, [difference(3)], "km")).toBe("166.9 km (now 166.2), 1 change");
  });

  it("labels the map", () => {
    expect(mapLabel(comparison.differences, 3)).toBe("Map of difference 3");
    expect(mapLabel(comparison.differences, null)).toBe("Map of the whole route with 5 numbered differences");
    expect(mapLabel([], null)).toBe("Map of the whole route");
  });
});
