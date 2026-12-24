import { useEffect, useMemo, useRef, useState } from "react";
import type { Difference, RouteSummary } from "../api/types";
import { canDecide } from "../lib/decisions";
import { lineLength } from "../lib/geo";
import type { Followed } from "./follow";

/** What the road map had to say about one line. */
export type RoadAnswer = Followed | "unclear" | "failed";

/** A copy can wait for the roads, but not for long. After this the GPS line stays. */
const LONGEST_MS = 20_000;

const tooLong = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error("too slow")), LONGEST_MS));

/** The same line has the same key, also after a side trip was taken out and put back. */
const keyOf = (d: Difference) => `${d.n}:${d.ride_line.length}:${d.ride_m}`;

const MOST_ROOM_M = 20;

/** How far the ends of a change may move along the route without getting into another change. */
export function roomAround(d: Difference, all: Difference[]): [number, number] {
  const clamp = (m: number) => Math.max(0, Math.min(MOST_ROOM_M, m));
  const others = all.filter((x) => x.n !== d.n);
  return [
    clamp(Math.min(Infinity, ...others.filter((x) => x.from_m <= d.from_m).map((x) => d.from_m - x.to_m))),
    clamp(Math.min(Infinity, ...others.filter((x) => x.from_m > d.from_m).map((x) => x.from_m - d.to_m))),
  ];
}

/** The difference with its line on the roads, and the road names for its cues. */
export function onRoads(d: Difference, answer: RoadAnswer | undefined, follow: boolean): Difference {
  if (typeof answer !== "object") return d;
  // The server measures a little differently, so its length sets the scale.
  const scale = d.ride_m / lineLength(d.ride_line) || 1;
  const names = answer.names.map((n) => ({ ...n, from_m: n.from_m * scale, to_m: n.to_m * scale }));
  return follow
    ? { ...d, from_m: d.from_m - answer.early_m, to_m: d.to_m + answer.late_m, ride_line: answer.line, ride_m: lineLength(answer.line) * scale, on_roads: true, road_names: names }
    : { ...d, road_names: names };
}

/** Puts the ride's lines on the roads of the map, unless their number is in `off`. */
export function useRoads(route: RouteSummary, differences: Difference[], off: ReadonlySet<number>) {
  const [answers, setAnswers] = useState<Readonly<Record<string, RoadAnswer>>>({});
  const asked = useRef(new Set<string>());
  const wanted = useMemo(() => differences.filter((d) => canDecide(d) && d.ride_line.length > 1), [differences]);

  useEffect(() => {
    for (const d of wanted) {
      const key = keyOf(d);
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      const lookup = import("./lookup").then(({ followDifference }) => followDifference(route, d, roomAround(d, differences)));
      Promise.race([lookup, tooLong()])
        .then((found): RoadAnswer => found ?? "unclear", (): RoadAnswer => "failed")
        .then((answer) => setAnswers((a) => ({ ...a, [key]: answer })));
    }
  }, [route, wanted, differences]);

  return {
    differences: useMemo(
      () => differences.map((d) => onRoads(d, answers[keyOf(d)], !off.has(d.n))),
      [differences, answers, off],
    ),
    /** By difference number. */
    answers: Object.fromEntries(wanted.map((d) => [d.n, answers[keyOf(d)]])) as Record<number, RoadAnswer | undefined>,
  };
}
