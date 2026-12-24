export type Units = "km" | "mi";

export interface Amount {
  value: string;
  unit: string;
}

export const PER_UNIT = { km: 1000, mi: 1609.344 };
const FEET_PER_M = 3.28084;
const MINUS = "\u2212";
const STORAGE_KEY = "routekeeper.units";

/** One decimal, in whole units: "101.5". */
export function distance(m: number, units: Units): string {
  return (m / PER_UNIT[units]).toFixed(1);
}

/** Metres or feet, rounded to what a GPS track can support. */
export function shortDistance(m: number, units: Units): Amount {
  const n = units === "km" ? m : m * FEET_PER_M;
  const step = n < 10 ? 1 : units === "mi" && n >= 100 ? 50 : 10;
  return { value: String(Math.round(n / step) * step), unit: units === "km" ? "m" : "ft" };
}

/** Kilometres or miles, or metres or feet below a tenth of one. */
export function length(m: number, units: Units): Amount {
  return m < PER_UNIT[units] / 10 ? shortDistance(m, units) : { value: distance(m, units), unit: units };
}

export function lengthText(m: number, units: Units): string {
  const { value, unit } = length(m, units);
  return `${value} ${unit}`;
}

/** Two lengths side by side, with a second decimal when they would otherwise look the same. */
export function twoLengths(a: number, b: number, units: Units): [string, string] {
  const [x, y] = [lengthText(a, units), lengthText(b, units)];
  if (x !== y || !x.endsWith(units)) return [x, y];
  const finer = (m: number) => `${(m / PER_UNIT[units]).toFixed(2)} ${units}`;
  return [finer(a), finer(b)];
}

/** How much longer (+) or shorter the ride was. */
export function change(m: number, units: Units): Amount {
  const { value, unit } = length(Math.abs(m), units);
  return { value: Number(value) === 0 ? "0" : (m < 0 ? MINUS : "+") + value, unit };
}

/** How far apart two lines get: metres or feet up to a full kilometre or mile. */
export function separationText(m: number, units: Units): string {
  if (m >= PER_UNIT[units]) return `${distance(m, units)} ${units}`;
  const { value, unit } = shortDistance(m, units);
  return `${value} ${unit}`;
}

export function defaultUnits(locale: string | undefined): Units {
  return locale?.toLowerCase() === "en-us" ? "mi" : "km";
}

export function loadUnits(): Units {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "km" || saved === "mi") return saved;
  } catch {
    // Storage can be blocked; the locale is a fine default.
  }
  return defaultUnits(navigator.language);
}

export function saveUnits(units: Units): void {
  try {
    localStorage.setItem(STORAGE_KEY, units);
  } catch {
    // Not remembered, which is harmless.
  }
}
