/** The roads of the background map, read from the same tiles that the map is drawn with. */
import { VectorTile, type VectorTileLayer } from "@mapbox/vector-tile";
import Pbf from "pbf";
import type { LatLon } from "../api/types";
import type { MappedRoad, Rail } from "./crossings";
import type { RoadName } from "./follow";

const TILES = "https://tiles.openfreemap.org/planet";
const ZOOM = 14;
const ACROSS = 2 ** ZOOM;
const MOST_TILES = 200;
const AT_ONCE = 4; // the most that OpenFreeMap's terms allow, for the whole page together: https://openfreemap.org/tos/

const column = (lon: number) => ((lon + 180) / 360) * ACROSS;
const row = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * ACROSS;
const lonAt = (x: number) => (x / ACROSS) * 360 - 180;
const latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / ACROSS))) * 180) / Math.PI;

/** The tiles that a line passes through or close to. */
export function tilesAlong(line: LatLon[], margin = 0.02): string[] {
  const found = new Set<string>();
  line.forEach((p, i) => {
    const [x1, y1] = [column(p[1]), row(p[0])];
    const [x0, y0] = i ? [column(line[i - 1][1]), row(line[i - 1][0])] : [x1, y1];
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.05) || 1;
    for (let k = i ? 1 : steps; k <= steps; k++) {
      const [x, y] = [x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps];
      for (const dx of [-margin, margin]) for (const dy of [-margin, margin]) found.add(`${Math.floor(x + dx)}/${Math.floor(y + dy)}`);
    }
  });
  return [...found];
}

export interface TileMap {
  roads: MappedRoad[];
  names: RoadName[];
  rails: Rail[];
}

const RIDEABLE = new Set(["trunk", "primary", "secondary", "tertiary", "minor", "service", "track", "path", "busway", "raceway"]);
const ON_FOOT = new Set(["footway", "steps", "corridor", "platform", "pedestrian"]);

function linesOf(layer: VectorTileLayer | undefined, x: number, y: number, read: (p: Record<string, unknown>, points: LatLon[]) => void): void {
  for (let i = 0; layer && i < layer.length; i++) {
    const feature = layer.feature(i);
    if (feature.type !== 2) continue;
    for (const line of feature.loadGeometry()) {
      read(feature.properties, line.map((p) => [latAt(y + p.y / layer.extent), lonAt(x + p.x / layer.extent)]));
    }
  }
}

/** "US 14" and "I 90" are how the signs say it; a bare number says nothing. */
function nameOf(p: Record<string, unknown>): string | null {
  const name = p["name:latin"] ?? p.name;
  if (typeof name === "string" && name.trim()) return name.trim();
  const ref = typeof p.ref === "string" ? p.ref.trim() : "";
  if (!ref) return null;
  if (/[a-z]/i.test(ref)) return ref;
  return p.network === "us-highway" ? `US ${ref}` : p.network === "us-state" ? `State Highway ${ref}` : null;
}

export function readTile(data: ArrayBuffer, x: number, y: number): TileMap {
  const { layers } = new VectorTile(new Pbf(new Uint8Array(data)));
  const roads: MappedRoad[] = [];
  const rails: Rail[] = [];
  const names: RoadName[] = [];
  linesOf(layers.transportation, x, y, (p, points) => {
    const apart = p.brunnel === "bridge" || p.brunnel === "tunnel";
    if (p.class === "rail" || p.class === "transit") rails.push({ points, apart });
    if (!RIDEABLE.has(String(p.class)) || p.bicycle === "no") return;
    const oneway = Number(p.oneway);
    roads.push({ points, oneway: oneway === 1 || oneway === -1 ? oneway : 0, foot: ON_FOOT.has(String(p.subclass)) && p.bicycle !== "yes", apart });
  });
  linesOf(layers.transportation_name, x, y, (p, points) => {
    const name = nameOf(p);
    if (name && RIDEABLE.has(String(p.class))) names.push({ points, name });
  });
  return { roads, names, rails };
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`tiles ${response.status}`);
  return response;
}

/** Forgets a failure, so that the next try asks again. */
function remember<T>(store: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let value = store.get(key);
  if (!value) {
    value = load();
    store.set(key, value);
    value.catch(() => store.delete(key));
  }
  return value;
}

let busy = 0;
const waiting: (() => void)[] = [];

/** Every lookup takes its turn here, however many there are. */
export async function inTurn<T>(load: () => Promise<T>): Promise<T> {
  if (busy < AT_ONCE) busy++;
  else await new Promise<void>((go) => waiting.push(go));
  try {
    return await load();
  } finally {
    const next = waiting.shift();
    if (next) next(); // it takes over this place
    else busy--;
  }
}

const address = new Map<string, Promise<string>>();
const tiles = new Map<string, Promise<TileMap>>();

async function loadTile(key: string): Promise<TileMap> {
  const url = await remember(address, "", async () => ((await (await get(TILES)).json()) as { tiles: string[] }).tiles[0]);
  const [x, y] = key.split("/").map(Number);
  const response = await get(url.replace("{z}", String(ZOOM)).replace("{x}", String(x)).replace("{y}", String(y)));
  return readTile(await response.arrayBuffer(), x, y);
}

/** Every road and railway near a line. */
export async function roadsNear(line: LatLon[], most = MOST_TILES): Promise<TileMap> {
  const wanted = tilesAlong(line);
  if (wanted.length > most) throw new Error("too long to look up");
  const found: TileMap[] = [];
  const queue = [...wanted];
  const work = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const k = key;
      found.push(await remember(tiles, k, () => inTurn(() => loadTile(k))));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { roads: found.flatMap((t) => t.roads), names: found.flatMap((t) => t.names), rails: found.flatMap((t) => t.rails) };
}
