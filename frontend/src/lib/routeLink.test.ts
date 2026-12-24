import { expect, it } from "vitest";
import { readRouteInput } from "./routeLink";

it.each(["12345678", " 12345678 ", "ridewithgps.com/routes/12345678", "https://ridewithgps.com/routes/12345678?units=metric"])(
  "finds the route in %s",
  (text) => expect(readRouteInput(text)).toEqual({ kind: "route", id: "12345678" }),
);

it("tells a ride link from other text", () => {
  expect(readRouteInput("https://ridewithgps.com/trips/123").kind).toBe("ride");
  expect(readRouteInput("ridewithgps.com/routes/").kind).toBe("invalid");
  expect(readRouteInput("12 34").kind).toBe("invalid");
  expect(readRouteInput("  ").kind).toBe("empty");
});
