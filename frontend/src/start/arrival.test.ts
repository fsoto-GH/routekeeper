import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
});

it("restores the route after signing in, once", async () => {
  const { rememberRoute, takeArrival } = await import("./arrival");
  rememberRoute("12345678");
  expect(takeArrival()).toEqual({ routeText: "12345678", signInFailed: false, signInDone: false });
  expect(sessionStorage.length).toBe(0);
});

it("reads a failed sign-in and removes it from the address", async () => {
  window.history.replaceState(null, "", "/?signin=failed&x=1");
  const { takeArrival } = await import("./arrival");
  expect(takeArrival().signInFailed).toBe(true);
  expect(window.location.search).toBe("?x=1");
});
