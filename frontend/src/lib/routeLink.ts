export type RouteInput =
  | { kind: "empty" }
  | { kind: "route"; id: string }
  | { kind: "ride" }
  | { kind: "invalid" };

/** Read what was typed or pasted in the route field: a route number or a RideWithGPS link. */
export function readRouteInput(text: string): RouteInput {
  const t = text.trim();
  if (!t) return { kind: "empty" };
  const id = /^\d{1,12}$/.exec(t)?.[0] ?? /ridewithgps\.com\/routes\/(\d{1,12})(?!\d)/i.exec(t)?.[1];
  if (id) return { kind: "route", id };
  return /ridewithgps\.com\/trips\//i.test(t) ? { kind: "ride" } : { kind: "invalid" };
}
