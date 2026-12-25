/**
 * The guide is open while the address ends in #guide or #guide/<section>, so any link can open it.
 * Opening it adds one step to the browser's history, and moving around in it adds none: Back closes it.
 */
import { useCallback, useEffect, useState } from "react";
import { sectionOf, type SectionId } from "./content";

export const guideAddress = (id: SectionId | null) => (id ? `#guide/${id}` : "#guide");

export interface GuidePlace {
  open: boolean;
  /** Null for the overview. */
  section: SectionId | null;
}

export function guideIn(hash: string): GuidePlace {
  const match = /^#guide(?:\/([\w-]*))?$/.exec(hash);
  return { open: match !== null, section: sectionOf(match?.[1] ?? null)?.id ?? null };
}

const MARK = "guide";
const ours = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);
const here = () => guideIn(window.location.hash);
const addressWith = (hash: string) => window.location.pathname + window.location.search + hash;

export function useGuide() {
  const [place, setPlace] = useState(here);

  useEffect(() => {
    const follow = (e: Event) => {
      // A link has added this step. Mark it, so that closing can go back.
      if (e.type === "hashchange" && here().open && !ours()) window.history.replaceState({ ...window.history.state, [MARK]: true }, "", window.location.href);
      setPlace(here());
    };
    window.addEventListener("hashchange", follow);
    window.addEventListener("popstate", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
      window.removeEventListener("popstate", follow);
    };
  }, []);

  const go = useCallback((section: SectionId | null) => {
    const address = addressWith(guideAddress(section));
    if (here().open) window.history.replaceState(window.history.state, "", address);
    else window.history.pushState({ ...window.history.state, [MARK]: true }, "", address);
    setPlace({ open: true, section });
  }, []);

  const close = useCallback(() => {
    if (!here().open) return;
    setPlace({ open: false, section: null });
    if (ours()) window.history.back();
    else window.history.replaceState(window.history.state, "", addressWith(""));
  }, []);

  return { ...place, go, close };
}
