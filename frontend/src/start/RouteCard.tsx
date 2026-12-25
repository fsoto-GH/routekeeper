import { useRef, useState } from "react";
import { forgetRecentRoutes, recentRoutes } from "../lib/recentRoutes";
import type { RouteInput } from "../lib/routeLink";
import { lengthText, type Units } from "../lib/units";
import { routeFacts } from "../lib/wording";
import { RouteSketch } from "./RouteSketch";
import type { useRoutePreview } from "./useRoutePreview";

interface Props {
  text: string;
  onText: (text: string) => void;
  input: RouteInput;
  preview: ReturnType<typeof useRoutePreview>;
  units: Units;
}

export function RouteCard({ text, onText, input, preview, units }: Props) {
  const [typing, setTyping] = useState(false);
  const [recent, setRecent] = useState(recentRoutes);
  const field = useRef<HTMLInputElement>(null);
  const others = recent.some((r) => input.kind !== "route" || r.id !== input.id);
  const problem =
    input.kind === "ride"
      ? "That is a link to a ride. Paste the link of the route here."
      : input.kind === "invalid" && !typing
        ? "That is not a RideWithGPS route link or number."
        : null;

  return (
    <section className="rk-panel" aria-labelledby="route-title">
      <h2 id="route-title">Route</h2>
      <label className="rk-field">
        RideWithGPS link or route number
        <input
          ref={field}
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="ridewithgps.com/routes/..."
          value={text}
          onChange={(e) => {
            setTyping(true);
            onText(e.target.value);
          }}
          onBlur={() => setTyping(false)}
          aria-invalid={problem !== null || preview.status === "error"}
          aria-describedby="route-message"
        />
      </label>
      {preview.status === "ready" && (
        <div className="rk-preview">
          <RouteSketch route={preview.route} />
          <p className="rk-preview__facts">
            <strong>{preview.route.name}</strong>
            <span>{routeFacts(preview.route, units)}</span>
          </p>
        </div>
      )}
      <div id="route-message" className="rk-note" role="status">
        {problem && <p className="rk-problem">{problem}</p>}
        {preview.status === "loading" && <p>Looking up the route...</p>}
        {preview.status === "error" && <p className="rk-problem">{preview.message}</p>}
        {preview.status === "idle" && !problem && <p>The route itself is never changed.</p>}
      </div>
      {preview.status === "error" && (
        <button type="button" className="rk-link" onClick={preview.retry}>
          Look it up again
        </button>
      )}
      {preview.status === "ready" && others && (
        <button
          type="button"
          className="rk-link"
          onClick={() => {
            onText("");
            field.current?.focus();
          }}
        >
          Choose another route
        </button>
      )}
      {preview.status !== "ready" && preview.status !== "loading" && recent.length > 0 && (
        <section className="rk-recent" aria-labelledby="recent-title">
          <h3 id="recent-title">Recently Compared</h3>
          <ul className="rk-rides">
            {recent.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="rk-ride"
                  onClick={() => {
                    onText(r.id);
                    field.current?.focus(); // this list goes away
                  }}
                >
                  <strong>{r.name}</strong>
                  <span className="rk-figure">{lengthText(r.length_m, units)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="rk-link"
            onClick={() => {
              forgetRecentRoutes();
              setRecent([]);
              field.current?.focus();
            }}
          >
            Clear this list
          </button>
        </section>
      )}
    </section>
  );
}
