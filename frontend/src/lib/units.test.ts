import { describe, expect, it } from "vitest";
import { change, defaultUnits, lengthText, twoLengths, loadUnits, saveUnits, separationText } from "./units";

describe("lengths", () => {
  it("uses one decimal, and metres or feet for short ones", () => {
    expect(lengthText(166191.9, "km")).toBe("166.2 km");
    expect(lengthText(166191.9, "mi")).toBe("103.3 mi");
    expect(lengthText(51.2, "km")).toBe("50 m");
    expect(lengthText(51.2, "mi")).toBe("150 ft");
    expect(lengthText(4, "km")).toBe("4 m");
  });

  it("signs a change, and never shows a signed zero", () => {
    expect(change(1556.7, "km")).toEqual({ value: "+1.6", unit: "km" });
    expect(change(-620, "km")).toEqual({ value: "\u22120.6", unit: "km" });
    expect(change(-17.3, "km")).toEqual({ value: "\u221220", unit: "m" });
    expect(change(-0.2, "km")).toEqual({ value: "0", unit: "m" });
  });

  it("keeps separations in metres or feet until they are long", () => {
    expect(separationText(918, "km")).toBe("920 m");
    expect(separationText(918, "mi")).toBe("3000 ft");
    expect(separationText(3220, "km")).toBe("3.2 km");
    expect(separationText(3220, "mi")).toBe("2.0 mi");
  });
});

describe("chosen units", () => {
  it("starts with miles only for US English", () => {
    expect(defaultUnits("en-US")).toBe("mi");
    expect(defaultUnits("en-GB")).toBe("km");
    expect(defaultUnits(undefined)).toBe("km");
  });

  it("remembers the choice", () => {
    saveUnits("mi");
    expect(loadUnits()).toBe("mi");
    saveUnits("km");
    expect(loadUnits()).toBe("km");
  });
});

it("tells two nearly equal lengths apart", () => {
  expect(twoLengths(950, 1025, "mi")).toEqual(["0.59 mi", "0.64 mi"]);
  expect(twoLengths(1900, 2100, "km")).toEqual(["1.9 km", "2.1 km"]);
  expect(twoLengths(51, 52, "km")).toEqual(["50 m", "50 m"]);
});
