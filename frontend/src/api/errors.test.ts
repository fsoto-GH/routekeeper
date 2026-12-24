import { expect, it } from "vitest";
import { errorMessage, retryText, UNEXPECTED } from "./errors";

it("shows the server's sentence", () => {
  expect(errorMessage({ detail: "That route has no track." }, null)).toBe("That route has no track.");
});

it("has a sentence when the answer is not ours", () => {
  expect(errorMessage(null, null)).toBe(UNEXPECTED);
  expect(errorMessage({ detail: [{ msg: "x" }] }, null)).toBe(UNEXPECTED);
});

it("says how long to wait", () => {
  expect(retryText("1")).toBe("Try again in 1 second.");
  expect(retryText("40")).toBe("Try again in 40 seconds.");
  expect(retryText("60")).toBe("Try again in 1 minute.");
  expect(retryText("301")).toBe("Try again in 6 minutes.");
  expect(retryText(null)).toBeNull();
  expect(retryText("0")).toBeNull();
  expect(retryText("Wed, 21 Oct 2026 07:28:00 GMT")).toBeNull();
});

it("replaces a vague wait with the exact one", () => {
  expect(errorMessage({ detail: "Too many requests. Wait a little and try again." }, "420")).toBe(
    "Too many requests. Try again in 7 minutes.",
  );
  expect(errorMessage(null, "30")).toBe("The server is busy. Try again in 30 seconds.");
});
