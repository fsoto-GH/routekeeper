import type { Comparison, Difference, DifferenceKind, Near, RouteSummary } from "../api/types";
import { rideDay } from "./dates";
import { chosenDifferences, copyLength, isChange, undecided, type Decisions } from "./decisions";
import { distance, lengthText, separationText, type Units } from "./units";

const AT_CONTROL_M = 300;

export const KIND_TEXT: Record<DifferenceKind, string> = {
  detour: "Left the route",
  skip: "Skipped part of the route",
  spur: "Out and back",
  controle: "Stop at a control",
  gap: "No ride data",
};

/** Where a difference is: "1.7 km after Harvard", "At Harvard control", "At the start". */
export function placeText(near: Near, units: Units): string {
  const isEnd = near.name === "Start" || near.name === "Finish";
  const name = isEnd ? `the ${near.name.toLowerCase()}` : near.name;
  if (Math.abs(near.offset_m) < AT_CONTROL_M) {
    return isEnd || /\bcontrole?\b/i.test(name) ? `At ${name}` : `At ${name} control`;
  }
  return `${lengthText(Math.abs(near.offset_m), units)} ${near.offset_m > 0 ? "after" : "before"} ${name}`;
}

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Where it is along the route: "km 101.5 to 101.7". */
export function spanText(d: Difference, units: Units): string {
  const from = distance(d.from_m, units);
  const to = distance(d.to_m, units);
  return `${units} ${from}${from === to ? "" : ` to ${to}`}`;
}

/** What happened there, in a sentence or two. */
export function explainText(d: Difference, units: Units): string {
  const text = [mainText(d, units)];
  if (d.crosses_start) text.push("This runs through the start and finish.");
  if (d.incomplete) text.push("Some ride data is missing here, so your line may not be complete.");
  return text.join(" ");
}

function mainText(d: Difference, units: Units): string {
  switch (d.kind) {
    case "detour":
      return `The route takes ${lengthText(d.route_m, units)} here. You rode ${lengthText(d.ride_m, units)} and got up to ${separationText(d.max_sep_m, units)} away from it.`;
    case "skip":
      return `The route has ${lengthText(d.route_m, units)} here that you did not ride.`;
    case "spur":
      return "You left the route and came back to the same place. It stays out of the copy unless you use it.";
    case "controle":
      return "This looks like a normal stop. It stays out of the copy unless you use it.";
    case "gap":
      return "Your ride has no points along this part of the route, so it was not checked.";
  }
}

export function percentText(pct: number): string {
  return `${Number(pct.toFixed(1))}%`;
}

/** The line under the route name, in a long form and a short one for phones. */
export function rideSummary(c: Comparison, now = new Date()): { long: string; short: string } {
  const day = rideDay(c.ride.date, now);
  const reverse = c.direction === "reverse";
  const covered = percentText(c.coverage_pct);
  return {
    long: `Compared with your ride${day ? ` on ${day}` : ""}${reverse ? ", ridden in reverse" : ""}. You covered ${covered} of the route.`,
    short: `${day ? `Ride on ${day}` : "Your ride"}${reverse ? ", in reverse" : ""}, ${covered} of the route covered`,
  };
}

export function routeFacts(route: RouteSummary, units: Units): string {
  const n = route.controls.length;
  return `${lengthText(route.length_m, units)}, ${n || "no"} control${n === 1 ? "" : "s"}`;
}

/** What creating the copy would do right now. */
export function copyStatus(c: Comparison, decisions: Decisions, units: Units): string {
  const left = undecided(c.differences, decisions).length;
  if (left) {
    return `${left} of ${c.differences.filter(isChange).length} left to decide. The original stays as it is.`;
  }
  const chosen = chosenDifferences(c.differences, decisions);
  if (!chosen.length) return "No changes to make, so there is nothing to copy.";
  const now = distance(c.route.length_m, units);
  const then = distance(copyLength(c.route.length_m, chosen), units);
  return `The copy will be ${then} ${units} (now ${now}). Creating the copy is coming next. The original stays as it is.`;
}

export function mapLabel(differences: Difference[], selected: number | null): string {
  if (selected !== null) return `Map of difference ${selected}`;
  const n = differences.length;
  if (!n) return "Map of the whole route";
  return `Map of the whole route with ${n} numbered difference${n === 1 ? "" : "s"}`;
}
