import { useState } from "react";
import { HelpLink } from "../guide/HelpLink";
import { recentRoutes } from "../lib/recentRoutes";
import { readRouteInput } from "../lib/routeLink";
import { lengthText, type Units } from "../lib/units";

/** The way back to a copy that was made earlier, here or in another browser. */
export function CopyLookup({ units, onOpen }: { units: Units; onOpen: (copyId: string) => void }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const recent = recentRoutes("copies");
  const open = () => {
    const input = readRouteInput(text);
    if (input.kind === "route") onOpen(input.id);
    else setWrong(true);
  };

  return (
    <section className="rk-panel rk-lookup" aria-labelledby="lookup-title">
      <div className="rk-titled"><h2 id="lookup-title">Already Made a Copy?</h2><HelpLink to="coming-back" /></div>
      <p className="rk-note">See what changed in it, and what is left to check.</p>
      <div className="rk-lookup__row">
        <label className="rk-field">
          Link or number of the copy
          <input
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={text}
            aria-invalid={wrong}
            aria-describedby="lookup-problem"
            onChange={(e) => {
              setWrong(false);
              setText(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // it is inside the form that compares
              open();
            }}
          />
        </label>
        <button type="button" className="rk-btn rk-btn--tall" onClick={open}>See the changes</button>
      </div>
      <p id="lookup-problem" role="alert" className="rk-note rk-problem">{wrong && "That is not a RideWithGPS route link or number."}</p>
      {recent.length > 0 && (
        <ul className="rk-rides" aria-label="Your last copies">
          {recent.map((r) => (
            <li key={r.id}>
              <button type="button" className="rk-ride" onClick={() => onOpen(r.id)}>
                <strong>{r.name}</strong>
                <span className="rk-figure">{lengthText(r.length_m, units)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
