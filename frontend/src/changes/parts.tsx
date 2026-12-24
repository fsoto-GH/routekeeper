import { useEffect, useRef, type ReactNode } from "react";

/** Takes the focus, so that a screen reader starts here. */
export function Title({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return <h1 ref={title} tabIndex={-1}>{children}</h1>;
}

export const NotPrivate = () => (
  <p role="alert" className="rk-alert">
    This copy could not be made private, so others may be able to see it. Change that on RideWithGPS.
  </p>
);
