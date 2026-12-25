import { expect, it } from "vitest";
import { comparison, difference } from "../test/fixture";
import { copyRequest, defaultCopyName, MAX_NAME, newAttempt } from "./copyRequest";

it("suggests a name that fits", () => {
  expect(defaultCopyName("Lakes Loop")).toBe("Lakes Loop (edited)");
  const long = defaultCopyName("x".repeat(200));
  expect(long).toHaveLength(MAX_NAME);
  expect(long.endsWith("x (edited)")).toBe(true);
  // Not through the middle of an emoji, which the server would refuse.
  expect(defaultCopyName("🚲".repeat(200))).toBe(`${"🚲".repeat(MAX_NAME - 9)} (edited)`);
  expect(copyRequest("12", comparison.route, "🚲".repeat(200), [], "ab").name).toBe("🚲".repeat(MAX_NAME));
});

it("makes a new attempt id each time", () => {
  expect(newAttempt()).toMatch(/^[0-9a-f]{32}$/);
  expect(newAttempt()).not.toBe(newAttempt());
});

it("leaves out a road name that the server would refuse", () => {
  const names = ["Oak St", "x".repeat(MAX_NAME + 1)].map((name) => ({ from_m: 0, to_m: 9, name }));
  const { changes } = copyRequest("12", comparison.route, "a", [difference(5, { road_names: names })], "ab");
  expect(changes[0].names.map((n) => n.name)).toEqual(["Oak St"]);
});

it("sends the chosen differences as they came", () => {
  const d = difference(5);
  expect(copyRequest("12", comparison.route, "  New name ", [d], "ab")).toEqual({
    route: "12",
    length_m: comparison.route.length_m,
    name: "New name",
    private: false,
    attempt: "ab",
    changes: [{ from_m: d.from_m, to_m: d.to_m, ride_line: d.ride_line, on_roads: false, names: [] }],
    crossings: [],
    control_icons: [],
  });
});

it("shortens the text of a control icon to what the server takes", () => {
  const icon = { name: "A", at_m: 5, lat: 1, lon: 2, text: "x".repeat(200) };
  expect(copyRequest("12", comparison.route, "N", [], "ab", "public", [], [icon]).control_icons).toEqual([{ lat: 1, lon: 2, text: "x".repeat(128) }]);
});
