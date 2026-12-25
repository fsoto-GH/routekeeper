import type { Comparison, Difference, DifferenceKind, Near, RouteSummary, Section } from "../api/types";
import type { RoadAnswer } from "../roads/useRoads";
import { rideDay } from "./dates";
import { byHand, chosenDifferences, copyLength, isChange, needsDecision, undecided, type Decisions } from "./decisions";
import { riddenShare, sameShare } from "./likeness";
import { distance, lengthText, separationText, twoLengths, type Units } from "./units";

const AT_CONTROL_M = 300;
/** Less than this is only the join between two roads. */
const SHORT_M = 100;
const NOTABLE_M = 40;

const KIND_TEXT: Record<DifferenceKind, string> = {
  detour: "Left the route",
  skip: "Skipped part of the route",
  spur: "Out and back",
  controle: "Stop at a control",
  gap: "No ride data",
};

export const kindText = (d: Difference) => (d.repeat ? "Route doubles back" : KIND_TEXT[d.kind]);

/** What the server calls a control that has no name of its own. */
const UNNAMED = /^(control|checkpoint)?$/i;

/** Where a difference is: "1.7 km after Harvard", "At Harvard control", "At the start", "1.7 km after the previous control". */
export function placeText(near: Near, units: Units): string {
  if (UNNAMED.test(near.name.trim())) {
    if (Math.abs(near.offset_m) < AT_CONTROL_M) return "At a control";
    return `${lengthText(Math.abs(near.offset_m), units)} ${near.offset_m > 0 ? "after the previous" : "before the next"} control`;
  }
  const isEnd = near.name === "Start" || near.name === "Finish";
  const name = isEnd ? `the ${near.name.toLowerCase()}` : near.name;
  if (Math.abs(near.offset_m) < AT_CONTROL_M) {
    return isEnd || /\bcontrole?\b/i.test(name) ? `At ${name}` : `At ${name} control`;
  }
  return `${lengthText(Math.abs(near.offset_m), units)} ${near.offset_m > 0 ? "after" : "before"} ${name}`;
}

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Where it is along the route: "101.5 to 101.7 km". */
export function spanText(d: Pick<Difference, "from_m" | "to_m">, units: Units): string {
  const from = distance(d.from_m, units);
  const to = distance(d.to_m, units);
  return `${from}${from === to ? "" : ` to ${to}`} ${units}`;
}

/** The line under that: "24.7 mi after Control 2". Smaller differences also say what they are. */
export function detailText(d: Difference, units: Units): string {
  const place = placeText(d.near, units);
  return isChange(d) ? place : `${kindText(d)}, ${lowerFirst(place)}`;
}

/** What happened there, in a sentence or two. */
export function explainText(d: Difference, units: Units): string {
  const text = [mainText(d, units)];
  if (d.crosses_start && d.kind !== "gap") {
    text.push("This one runs through the start, so it has to be changed by hand on RideWithGPS.");
  }
  if (d.incomplete) text.push("Some ride data is missing here, so your line may not be complete.");
  return text.join(" ");
}

function mainText(d: Difference, units: Units): string {
  const staysOut = d.crosses_start ? "" : " It stays out of the copy unless you use it.";
  const [routeText, rideText] = twoLengths(d.route_m, d.ride_m, units);
  switch (d.kind) {
    case "detour":
      return `The route takes ${routeText} here. Your line takes ${rideText} and gets up to ${separationText(d.max_sep_m, units)} away from it.`;
    case "skip": {
      const choices = d.crosses_start ? "" : ' "Use my line" leaves it out of the copy and "Keep the route" leaves it in.';
      if (d.repeat) {
        return `The route goes back and forth over the same stretch here, ${lengthText(d.route_m - d.ride_m, units)} more than you rode. This is often a drawing mistake.${choices}`;
      }
      return `The route has ${lengthText(d.route_m, units)} here that you did not ride.${choices}`;
    }
    case "spur":
      return `You left the route and came back to the same place.${staysOut}`;
    case "controle":
      return `This looks like a normal stop.${staysOut}`;
    case "gap":
      return "Your ride has no points along this part of the route, so it was not checked.";
  }
}

/** What did not go onto a road, or why nothing did. */
export function roadsText(d: Difference, roads: RoadAnswer | undefined, follows: boolean, units: Units): string | null {
  if (d.ride_m < SHORT_M) return null; // hardly a line, such as the join after a skipped part
  if (roads === "failed") return "The road map could not be loaded, so this stays on your GPS line.";
  if (roads === "unclear") return "No road on the map clearly fits, so this stays on your GPS line.";
  if (!roads || !follows) return null;
  if (roads.two_m >= NOTABLE_M) {
    return `Two roads fit along ${lengthText(roads.two_m, units)}, so that part stays on your GPS line. Check it on the map.`;
  }
  const rest = d.ride_m - roads.road_m;
  return rest >= NOTABLE_M ? `${lengthText(rest, units)} is not on a road of the map, so it stays on your GPS line.` : null;
}

/** What one change in a copy did. */
export function sectionText(s: Section, units: Units): string {
  const [before, after] = [s.original_to_m - s.original_from_m, s.to_m - s.from_m];
  if (after < SHORT_M) return `The original has ${lengthText(before, units)} here that the copy leaves out.`;
  if (before < SHORT_M) return `The copy adds ${lengthText(after, units)} here.`;
  const [was, now] = twoLengths(before, after, units);
  const place = spanText({ from_m: s.original_from_m, to_m: s.original_to_m }, units);
  return `The copy takes ${now} here. The original takes ${was}, from ${place}.`;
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

/** A share as a percentage. It only says 100% or 0% when that is exact. */
const shareText = (share: number) => {
  const tenths = share * 1000;
  return `${(share > 0.5 ? Math.floor(tenths + 1e-6) : Math.ceil(tenths - 1e-6)) / 10}%`;
};

/** How alike the copy, the original and the ride are with the choices made so far. */
export function likenessText(c: Comparison, decisions: Decisions): string {
  const chosen = chosenDifferences(c.differences, decisions);
  const ridden = shareText(riddenShare(c, chosen));
  if (!chosen.length) return `You rode ${ridden} of the route.`;
  return `The copy is ${shareText(sameShare(c.route.length_m, chosen))} the same as the original, and you rode ${ridden} of it.`;
}

/** What creating the copy would do right now. */
export function copyStatus(c: Comparison, decisions: Decisions, units: Units): string {
  const left = undecided(c.differences, decisions).length;
  if (left) {
    return `${left} of ${c.differences.filter(needsDecision).length} left to decide. The original stays as it is.`;
  }
  const chosen = chosenDifferences(c.differences, decisions);
  if (!chosen.length) {
    return c.differences.some(byHand)
      ? "Nothing to put in a copy. The change through the start has to be made by hand on RideWithGPS."
      : "No changes to make, so there is nothing to copy.";
  }
  return `The copy will be ${newLengthText(c.route.length_m, chosen, units)}. The original stays as it is.`;
}

/** "168.4 km (now 166.2)" */
function newLengthText(routeLength: number, chosen: Difference[], units: Units): string {
  return `${distance(copyLength(routeLength, chosen), units)} ${units} (now ${distance(routeLength, units)})`;
}

/** "168.4 km (now 166.2), 2 changes" */
export function copyFacts(routeLength: number, chosen: Difference[], units: Units): string {
  const n = chosen.length;
  return `${newLengthText(routeLength, chosen, units)}, ${n} change${n === 1 ? "" : "s"}`;
}

export function mapLabel(differences: Difference[], selected: number | null): string {
  if (selected !== null) return `Map of difference ${selected}`;
  const n = differences.length;
  if (!n) return "Map of the whole route";
  return `Map of the whole route with ${n} numbered difference${n === 1 ? "" : "s"}`;
}
