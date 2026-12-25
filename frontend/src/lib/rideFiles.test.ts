import { expect, it } from "vitest";
import { addFiles, MAX_FILE_MB, MAX_FILES } from "./rideFiles";

const file = (name: string, size = 10) => {
  const f = new File(["x"], name, { lastModified: 1 });
  Object.defineProperty(f, "size", { value: size });
  return f;
};

it("accepts GPX and FIT files in any case, once each", () => {
  const { files, problems } = addFiles([file("a.gpx")], [file("a.gpx"), file("B.FIT")]);
  expect(files.map((f) => f.name)).toEqual(["a.gpx", "B.FIT"]);
  expect(problems).toEqual([]);
});

it("says why a file was left out", () => {
  const { files, problems } = addFiles([], [file("a.tcx"), file("b.fit", 0), file("c.fit", MAX_FILE_MB * 1e6 + 1)]);
  expect(files).toEqual([]);
  expect(problems).toEqual(["a.tcx is not a GPX or FIT file.", "b.fit is empty.", "c.fit is larger than 15 MB."]);
});

it("knows a way out for a GPX file that is too large", () => {
  expect(addFiles([], [file("a.gpx", MAX_FILE_MB * 1e6 + 1)]).problems).toEqual(["a.gpx is larger than 15 MB. The FIT file of the same ride is much smaller."]);
});

it("stops at the most files the server takes", () => {
  const many = Array.from({ length: MAX_FILES + 2 }, (_, i) => file(`${i}.fit`));
  const { files, problems } = addFiles([], many);
  expect(files).toHaveLength(MAX_FILES);
  expect(problems).toEqual(["You can add up to 5 files."]);
});

it("stops at the total size the server takes", () => {
  const { files, problems } = addFiles([file("a.fit", 14e6)], [file("b.fit", 14e6), file("c.fit", 14e6), file("d.fit", 1e6)]);
  expect(files.map((f) => f.name)).toEqual(["a.fit", "b.fit", "d.fit"]);
  expect(problems).toEqual(["The files can be up to 30 MB together."]);
});
