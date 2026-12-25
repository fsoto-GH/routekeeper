import { useEffect, useRef } from "react";

/** Shown instead of a screen after a mistake in the page. */
export function Broken({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <main className="rk-broken">
      <h1 ref={title} tabIndex={-1}>This screen stopped working</h1>
      <p>That is a mistake in routekeeper. If you were creating a copy or saving cues, look on RideWithGPS first to see if it was done.</p>
      <div className="rk-broken__buttons">
        <button type="button" className="rk-btn rk-btn--primary" onClick={onRetry}>Try again</button>
        {/* A real page load, which also brings in a newer version. */}
        <a className="rk-btn rk-btn--tall" href="/">Start over</a>
      </div>
      <details className="rk-note">
        <summary>Details to report</summary>
        <p>{String(error)}</p>
      </details>
    </main>
  );
}
