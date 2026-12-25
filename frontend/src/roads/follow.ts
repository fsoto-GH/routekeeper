/**
 * Puts a GPS line on the roads of the map, but only where one road clearly fits.
 * Everywhere else the GPS line stays: off the map, or where two roads fit as well.
 */
import type { LatLon, RoadStretch } from "../api/types";
import { metresBetween } from "../lib/geo";
import { apart, Finder, Line, planeAround, type Hit, type Plane, type XY } from "./flat";

export interface Road {
  points: LatLon[];
  /** 1 or -1 when it may only be ridden with or against the way it was drawn. */
  oneway: 0 | 1 | -1;
  /** A sidewalk or steps: only when nothing else fits. */
  foot: boolean;
}

export interface RoadName {
  points: LatLon[];
  name: string;
}

export interface RoadMap {
  roads: Road[];
  names: RoadName[];
}

export interface Followed {
  line: LatLon[];
  /** How much of it is on a road of the map. */
  road_m: number;
  /** How much was left alone because two roads fit. */
  two_m: number;
  /** In metres along `line`. Before 0 and after its end, these are names on the route it joins. */
  names: RoadStretch[];
  /** It leaves the route this much earlier, and joins it this much later, where the roads meet. */
  early_m: number;
  late_m: number;
}

const STEP_M = 10;
const REACH_M = 18;
const ANGLE = (35 * Math.PI) / 180;
const NO_ROAD = 2; // costs as much as a road 12 m away
const RIVAL_M = 3; // another road that is at most this much further from the GPS line fits as well
const BESIDE_M = 4; // closer together than this is the same road
const NAME_REACH_M = 6;

const cost = (h: Hit, foot: boolean) => 0.5 * (h.away / 6) ** 2 + (foot ? 1.5 : 0);

function stepCost(a: Hit | null, b: Hit | null): number {
  if (!a || !b) return a === b ? 0 : 2.5;
  if (a.line === b.line) {
    const moved = Math.abs(b.m - a.m);
    return moved > 6 * STEP_M ? 8 : Math.min(4, ((moved - STEP_M) / 8) ** 2);
  }
  const gap = apart(a.at, b.at) - STEP_M;
  return gap > 25 ? 8 : 1.5 + Math.max(0, gap) / 5;
}

/** The most likely road at each sample, taking the whole line into account. */
function choose(options: Hit[][], roads: Road[]): (Hit | null)[] {
  let costs: number[] = [];
  const from: number[][] = [];
  const all = options.map((hits): (Hit | null)[] => [null, ...hits]);
  all.forEach((now, i) => {
    const back: number[] = [];
    const next = now.map((b, k) => {
      const own = b ? cost(b, roads[b.line].foot) : NO_ROAD;
      if (!i) return own;
      let [best, at] = [Infinity, 0];
      all[i - 1].forEach((a, j) => {
        const c = costs[j] + stepCost(a, b);
        if (c < best) [best, at] = [c, j];
      });
      back[k] = at;
      return best + own;
    });
    from.push(back);
    costs = next;
  });
  const out: (Hit | null)[] = [];
  let k = costs.indexOf(Math.min(...costs));
  for (let i = all.length - 1; i >= 0; i--) {
    out[i] = all[i][k];
    k = from[i][k];
  }
  return out;
}

/** Takes out a few metres on a sidewalk between two roads: that is a corner that the GPS cut. */
function withoutCrossings(chosen: (Hit | null)[], roads: Road[]): (Hit | null)[] {
  const out = [...chosen];
  const foot = (i: number) => chosen[i] !== null && roads[chosen[i].line].foot;
  const onRoad = (i: number) => Boolean(chosen[i]) && !foot(i);
  for (let i = 0; i < chosen.length; i++) {
    if (!foot(i)) continue;
    let end = i;
    while (end < chosen.length && foot(end)) end++;
    if (end - i <= 2 && onRoad(i - 1) && onRoad(end)) out.fill(null, i, end);
    i = end;
  }
  return out;
}

/** Whether another road fits about as well around each sample. */
function rivals(chosen: (Hit | null)[], options: Hit[][], roads: Road[]): boolean[] {
  const here = chosen.map((c, i) =>
    c !== null && options[i].some((o) => o.line !== c.line && !roads[o.line].foot && apart(o.at, c.at) >= BESIDE_M && o.away < c.away + RIVAL_M));
  return here.map((_, i) => {
    const around = here.slice(Math.max(0, i - 6), i + 7);
    return chosen[i] !== null && around.filter(Boolean).length > around.length / 2;
  });
}

interface Run {
  line: Line;
  way: 1 | -1;
  first: number;
  last: number;
  start: number;
  end: number;
}

function runsOf(chosen: (Hit | null)[], lines: Line[]): Run[] {
  const runs: Run[] = [];
  chosen.forEach((h, i) => {
    if (!h) return;
    const run = runs[runs.length - 1];
    if (run && run.last === i - 1 && run.line === lines[h.line] && (h.m - run.end) * run.way > -STEP_M && Math.abs(h.m - run.end) < 6 * STEP_M) {
      run.last = i;
      run.end = run.way > 0 ? Math.max(run.end, h.m) : Math.min(run.end, h.m);
    } else {
      runs.push({ line: lines[h.line], way: h.way, first: i, last: i, start: h.m, end: h.m });
    }
  });
  return runs;
}

/** Where one road meets the next, near the place where the rider changed over. Moves both ends there. */
function meet(a: Run, b: Run): boolean {
  if (a.line === b.line && a.way !== b.way) {
    b.start = a.end; // turned around
    return true;
  }
  const reach = 45;
  let best: [cost: number, a: number, b: number] = [Infinity, 0, 0];
  const [from, to] = [Math.max(0, a.end - reach), Math.min(a.line.length, a.end + reach)];
  for (let m = from; ; m = Math.min(to, m + 1)) {
    const hit = b.line.nearest(a.line.at(m), Math.max(0, b.start - reach), Math.min(b.line.length, b.start + reach));
    const c = hit.away * 4 + 0.1 * (Math.abs(m - a.end) + Math.abs(hit.m - b.start));
    if (hit.away <= 3 && c < best[0]) best = [c, m, hit.m];
    if (m >= to) break;
  }
  const [found, end, start] = best;
  if (found === Infinity || (end - a.start) * a.way < 0 || (b.end - start) * b.way < 0) return false;
  a.end = end;
  b.start = start;
  return true;
}

interface Part {
  points: XY[];
  road: boolean;
}

function partsOf(chosen: (Hit | null)[], samples: XY[], lines: Line[], two: boolean[]): Part[] {
  const runs = runsOf(chosen, lines);
  const joined = runs.map((run, i) => {
    const next = runs[i + 1];
    if (!next || next.first - run.last > 6 || two.slice(run.last, next.first + 1).some(Boolean)) return false;
    return meet(run, next);
  });
  const parts: Part[] = [];
  let done = 0;
  runs.forEach((run, i) => {
    if (!joined[i - 1] && run.first > done) parts.push({ points: samples.slice(done, run.first), road: false });
    parts.push({ points: run.line.piece(run.start, run.end), road: true });
    done = run.last + 1;
  });
  if (done < samples.length) parts.push({ points: samples.slice(done), road: false });
  return parts;
}

/**
 * `before` and `after` are the route on either side of the line. They show which road it
 * leaves and joins. `room` is how far along the route the two ends may move, so that the
 * line does not pass a corner and come back. Returns null when nothing useful can be done.
 */
export function followRoads(line: LatLon[], before: LatLon[], after: LatLon[], map: RoadMap, room: [number, number] = [0, 0]): Followed | null {
  if (line.length < 2) return null;
  const plane = planeAround(line[0]);
  const flat = (points: LatLon[]) => points.map(plane.toXY);
  const lead = new Line([...flat(before), plane.toXY(line[0])]).length;
  const whole = new Line([...flat(before), ...flat(line), ...flat(after)]);
  const core = new Line(flat(line)).length;
  if (core < STEP_M) return null;
  const roads = map.roads.filter((r) => r.points.length > 1);
  const lines = roads.map((r) => new Line(flat(r.points)));
  const finder = new Finder(lines);

  const places = Array.from({ length: Math.floor(whole.length / STEP_M) + 1 }, (_, i) => i * STEP_M);
  const samples = places.map((m) => whole.at(m));
  const options = places.map((m, i) =>
    finder.near(samples[i], whole.heading(m), REACH_M, ANGLE).filter((h) => !roads[h.line].oneway || roads[h.line].oneway === h.way));
  const chosen = withoutCrossings(choose(options, roads), roads);
  const two = rivals(chosen, options, roads);
  const kept = chosen.map((h, i) => (two[i] ? null : h));

  // Follow the parts, remembering which stretches of the new line are on a road.
  const points: XY[] = [];
  const onRoad: boolean[] = [];
  for (const part of partsOf(kept, samples, lines, two)) {
    part.points.forEach((p, i) => {
      const last = points[points.length - 1];
      if (last && apart(last, p) < 0.5) return;
      points.push(p);
      onRoad.push(part.road && i > 0);
    });
  }
  if (points.length < 2) return null;
  const made = new Line(points);

  // Cut it where the line itself begins and ends.
  // It can pass the same spot twice, so the place that is about as far along wins.
  const cut = (m: number) => {
    const p = whole.at(m);
    const near = (m / whole.length) * made.length;
    let best = [Infinity, 0];
    for (let at = Math.max(0, near - 100); at <= Math.min(made.length, near + 100); at += 2) {
      const c = apart(p, made.at(at)) + 0.1 * Math.abs(at - near);
      if (c < best[0]) best = [c, at];
    }
    return made.nearest(p, Math.max(0, best[1] - 3), Math.min(made.length, best[1] + 3)).m;
  };
  const join = (m: number, way: 1 | -1, furthest: number) => {
    let best: [cost: number, moved: number, at: number] = [Infinity, 0, 0];
    for (let moved = 0; moved <= furthest; moved++) {
      const at = cut(m + way * moved);
      const c = apart(whole.at(m + way * moved), made.at(at)) + 0.1 * moved;
      if (c < best[0]) best = [c, moved, at];
    }
    return best;
  };
  const [, early_m, from] = join(lead, -1, Math.min(room[0], lead));
  const [, late_m, to] = join(lead + core, 1, Math.min(room[1], whole.length - lead - core));
  if (to - from < STEP_M || Math.abs((to - from) / (early_m + core + late_m) - 1) > 0.15) return null;
  const strays = places.some((m, i) => m >= lead && m <= lead + core && made.nearest(samples[i], Math.max(0, from - 5), to + 5).away > 25);
  if (strays) return null;

  let road_m = 0;
  points.forEach((_, i) => {
    if (i && onRoad[i]) road_m += Math.max(0, Math.min(to, made.along[i]) - Math.max(from, made.along[i - 1]));
  });
  const two_m = places.filter((m, i) => two[i] && m >= lead && m <= lead + core).length * STEP_M;
  return { line: made.piece(from, to).map(plane.toLatLon), road_m, two_m, early_m, late_m, names: namesAlong(made, from, map.names, plane) };
}

/** The names of the roads that a line follows. Distances count from `zero`. */
function namesAlong(made: Line, zero: number, names: RoadName[], plane: Plane): RoadStretch[] {
  const known = names.filter((n) => n.points.length > 1);
  const finder = new Finder(known.map((n) => new Line(n.points.map(plane.toXY))));
  // The plane stretches a line that goes far north or south, which would move the names to other turns.
  const real = [0];
  const places = made.points.map(plane.toLatLon);
  places.slice(1).forEach((p, i) => real.push(real[i] + metresBetween(places[i], p)));
  const measure = (m: number) => {
    const i = made.before(m);
    const step = made.along[i + 1] - made.along[i];
    return real[i] + (step ? ((m - made.along[i]) / step) * (real[i + 1] - real[i]) : 0);
  };
  const begin = measure(zero);
  const out: RoadStretch[] = [];
  for (let m = 0; m <= made.length; m += STEP_M) {
    const hits = finder.near(made.at(m), made.heading(m), NAME_REACH_M, ANGLE);
    if (!hits.length) continue;
    const { name } = known[hits.reduce((a, b) => (b.away < a.away ? b : a)).line];
    const last = out[out.length - 1];
    const [from_m, to_m] = [Math.max(0, m - STEP_M / 2), m + STEP_M / 2];
    if (last && last.name === name && from_m - last.to_m < 30) last.to_m = to_m;
    else out.push({ from_m, to_m, name });
  }
  return out.map((n) => ({ ...n, from_m: measure(n.from_m) - begin, to_m: measure(Math.min(made.length, n.to_m)) - begin }));
}

/** The road that a turn at `at` goes onto, if its name is clear. */
export function nameAfter(names: RoadStretch[], at: number): string | null {
  const [from, to] = [at + 10, at + 90];
  const lengths = new Map<string, number>();
  for (const n of names) {
    const m = Math.min(to, n.to_m) - Math.max(from, n.from_m);
    if (m > 0) lengths.set(n.name, (lengths.get(n.name) ?? 0) + m);
  }
  const [best] = [...lengths].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= (to - from) / 2 ? best[0] : null;
}
