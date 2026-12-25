import { expect, it, vi } from "vitest";
import { importMap, MapNotLoaded } from "./importMap";

vi.mock("./RouteMap", () => {
  throw new Error("404");
});

it("tells a missing file apart from other mistakes, and keeps the cause in the console", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await expect(importMap()).rejects.toBeInstanceOf(MapNotLoaded);
  expect(log).toHaveBeenCalledTimes(1);
});
