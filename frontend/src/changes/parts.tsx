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
