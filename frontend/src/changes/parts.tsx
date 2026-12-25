import { useEffect, useRef, type ReactNode } from "react";
import type { Visibility } from "../api/types";

/** Takes the focus, so that a screen reader starts here. */
export function Title({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return <h1 ref={title} tabIndex={-1}>{children}</h1>;
}

/** The copy could not be made public or private, whichever was asked for. */
export const NotAsAsked = ({ wanted }: { wanted: Visibility }) => (
  <p role="alert" className="rk-alert">
    {wanted === "private"
      ? "This copy could not be made private, so others may be able to see it. Change that on RideWithGPS."
      : "This copy could not be made public, so riders may not be able to see it. Change that on RideWithGPS."}
  </p>
);

/** "2 of 3", with a check mark when that is all of them. */
export function Progress({ done, of, what }: { done: number; of: number; what: string }) {
  const all = done === of;
  return (
    <span className="rk-checklist__count" data-done={all || undefined}>
      {done} of {of}<span className="rk-hidden"> {what}</span>{all && <span aria-hidden="true"> ✓</span>}
    </span>
  );
}
