import { useState } from "react";
import type { RouteInput } from "../lib/routeLink";
import type { Units } from "../lib/units";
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
    </section>
  );
}
