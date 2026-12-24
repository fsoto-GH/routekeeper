import type { StyleSpecification } from "maplibre-gl";
import { expect, it } from "vitest";
import { liftColor, liftLevel, lightenStyle, parseColor } from "./tone";

const color = (...c: number[]) => `${"rgba"}(${c.join(",")})`;
const grey = (v: number, a = 1) => color(v, v, v, a);

it("follows the curve and interpolates between its points", () => {
  expect([12, 20, 40, 80, 120].map(liftLevel)).toEqual([38, 54, 94, 150, 155]);
  expect(liftLevel(30)).toBe(74);
  expect(liftLevel(0)).toBe(14);
  expect(liftLevel(255)).toBe(255);
});

it("never makes a lighter grey darker than a darker one", () => {
  for (let v = 1; v < 256; v++) expect(liftLevel(v)).toBeGreaterThanOrEqual(liftLevel(v - 1));
});

it("reads the colour forms of map styles", () => {
  expect(parseColor(grey(12))).toEqual([12, 12, 12, 1]);
  expect(parseColor(`${"rgb"}(27 ,27 ,29)`)).toEqual([27, 27, 29, 1]);
  expect(parseColor("#" + "181818")).toEqual([24, 24, 24, 1]);
  expect(parseColor("#" + "fff")).toEqual([255, 255, 255, 1]);
  expect(parseColor("hsla(0,0%,50%,0.7)")).toEqual([127.5, 127.5, 127.5, 0.7]);
  expect(parseColor("hsl(120, 100%, 50%)")!.map(Math.round)).toEqual([0, 255, 0, 1]);
  expect(parseColor("linear")).toBeNull();
});

it("keeps transparency, and leaves other text alone", () => {
  expect(liftColor(grey(20, 0.7))).toBe(grey(54, 0.7));
  expect(liftColor("interpolate")).toBe("interpolate");
});

it("changes only colours in a style, also inside expressions", () => {
  const style = {
    version: 8,
    sources: {},
    layers: [
      { id: "a", type: "background", paint: { "background-color": grey(12), "background-opacity": 0.5 } },
      {
        id: "b", type: "line", source: "s",
        paint: { "line-color": ["interpolate", ["linear"], ["zoom"], 5, grey(20), 9, grey(40)], "line-width": 2 },
      },
      { id: "c", type: "symbol", source: "s", layout: { "text-field": "black" } },
    ],
  } as unknown as StyleSpecification;
  const before = JSON.stringify(style);
  const [a, b, c] = lightenStyle(style).layers;
  expect(a.paint).toEqual({ "background-color": grey(38), "background-opacity": 0.5 });
  expect(b.paint).toEqual({
    "line-color": ["interpolate", ["linear"], ["zoom"], 5, grey(54), 9, grey(94)],
    "line-width": 2,
  });
  expect(c).toEqual(style.layers[2]);
  expect(JSON.stringify(style)).toBe(before);
});
