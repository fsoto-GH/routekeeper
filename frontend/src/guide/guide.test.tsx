import { readdirSync, readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { session, startMockApi } from "../test/mockApi";
import { sectionOf, SECTIONS } from "./content";
import { parseBlocks, parseInline, plainText } from "./markdown";
import { guideIn } from "./useGuide";

vi.mock("../map/RouteMap", () => ({ default: () => null }));

const inlines = SECTIONS.flatMap((s) =>
  parseBlocks(s.body).flatMap((b) => ("items" in b ? b.items : [b.text])).flatMap((t) => parseInline(t).map((i) => ({ ...i, in: s.id }))));

describe("what the guide says", () => {
  it("has one section for each id", () => {
    expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(SECTIONS.length);
  });

  it("only links to its own sections and to RUSA", () => {
    const links = inlines.flatMap((i) => (i.kind === "link" ? [i.href] : []));
    expect(links.length).toBeGreaterThan(5);
    expect(links.filter((href) => !guideIn(href).section && !href.startsWith("https://rusa.org/"))).toEqual([]);
  });

  it("names buttons and lists the way the page does", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" });
    const page = files.filter((f) => /\.tsx?$/.test(f) && !/test|guide/.test(f)).map((f) => readFileSync(`src/${f}`, "utf8")).join("\n");
    expect(inlines.filter((i) => i.kind === "bold" && !page.includes(i.text)).map((i) => `${i.in}: ${i.text}`)).toEqual([]);
  });

  it("reads its little Markdown", () => {
    expect(parseBlocks("\nOne **two**\n\n#### Three\n- a\n- b\n\n1. c\n")).toEqual([
      { kind: "paragraph", text: "One **two**" }, { kind: "heading", text: "Three" },
      { kind: "bullets", items: ["a", "b"] }, { kind: "steps", items: ["c"] },
    ]);
    expect(plainText("- See [it](#guide) **now**.")).toBe("See it now.");
  });
});

describe("the guide", () => {
  const guide = () => screen.queryByRole("dialog", { name: "Guide" });
  const button = (name: string | RegExp) => within(guide()!).getByRole("button", { name });
  const title = () => guide()!.querySelector("article h3")?.textContent;

  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    startMockApi({ "/api/session": session({}) });
  });

  it("opens over the page, goes through its topics and closes", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/link or route number/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Guide" }));
    expect([title(), window.location.hash]).toEqual(["Overview", "#guide"]);
    const steps = window.history.length;
    fireEvent.click(within(guide()!.querySelector("nav")!).getByRole("button", { name: "Railroad crossings" }));
    expect([title(), window.location.hash]).toEqual(["Railroad crossings", "#guide/railroad-crossings"]);
    fireEvent.click(button("Previous: Creating the copy"));
    expect(title()).toBe("Creating the copy");
    expect(window.history.length).toBe(steps); // Back closes it
    fireEvent.click(button("Close"));
    await waitFor(() => expect(guide()).toBeNull());
    expect(screen.getByLabelText<HTMLInputElement>(/link or route number/).value).toBe("x");
  });

  it("opens at the section in the address, and follows its links", () => {
    window.history.replaceState(null, "", "/#guide/checking");
    render(<App />);
    expect(title()).toBe("Checking the copy");
    fireEvent.click(within(guide()!).getByRole("link", { name: "Checking cues" }));
    expect([title(), window.location.hash]).toEqual(["Checking cues", "#guide/cues"]);
    fireEvent.click(within(guide()!.querySelector("nav")!).getByRole("button", { name: "Controls on the cue sheet" }));
    const rusa = within(guide()!).getByRole("link", { name: "RUSA's rules for permanents" });
    expect([rusa.getAttribute("href"), rusa.getAttribute("target")]).toEqual([expect.stringMatching(/^https:\/\/rusa\.org\/node\/549#/), "_blank"]);
    expect(guideIn("#guide/nope")).toEqual({ open: true, section: null });
    expect(guideIn("#other").open).toBe(false);
  });

  it("finds topics by any word", () => {
    window.history.replaceState(null, "", "/#guide");
    render(<App />);
    const find = (value: string) => fireEvent.change(screen.getByLabelText("Search the guide"), { target: { value } });
    find("train  ICON");
    expect(screen.getByText("1 topic found")).toBeTruthy();
    find("zzz");
    expect(screen.getByText(/Nothing found/)).toBeTruthy();
    find("train");
    fireEvent.click(within(guide()!.querySelector(".rk-guide__page")!).getByRole("button", { name: /^Railroad crossings/ }));
    expect(title()).toBe(sectionOf("railroad-crossings")!.title);
    expect(screen.getByLabelText<HTMLInputElement>("Search the guide").value).toBe("");
  });
});
