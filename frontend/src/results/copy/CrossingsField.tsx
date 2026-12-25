import type { Suggestion } from "../../lib/copyCrossings";
import { findText, nothingText } from "../../lib/railCues";
import { distance, type Units } from "../../lib/units";
import { HelpLink } from "../../guide/HelpLink";
import type { CopyCrossings } from "./useCopyCrossings";

const adds = ({ cue, icon }: Suggestion) =>
  cue && icon ? "Adds a cue and a map icon" : cue ? "Adds a cue only, because a control is close by or the icon is there" : "Adds a map icon. The cue is there";

/** Which railroad crossings get a warning on the new copy. */
export function CrossingsField({ crossings, units, disabled }: { crossings: CopyCrossings; units: Units; disabled: boolean }) {
  const { search, find, length_m, missing, ticked, toggle, tickAll } = crossings;
  const found = Array.isArray(search);
  return (
    <fieldset className="rk-see rk-crossings" disabled={disabled}>
      <legend><span className="rk-titled">Railroad crossings <HelpLink to="railroad-crossings" /></span></legend>
      <p role="status">
        {search === "busy"
          ? "Reading the map along the whole route..."
          : search === "failed"
            ? "The map could not be read."
            : !found
              ? findText(length_m)
              : missing.length === 0
                ? nothingText(search.length, "a cue and a map icon")
                : "Tick the ones that should get a warning. Map icons can only be added now, cues also later. The map can be out of date."}
      </p>
      {missing.length > 0 && (
        <div className="rk-crossings__list">
          {missing.map((c) => (
            <label key={c.id}>
              <input type="checkbox" checked={ticked.has(c.id)} onChange={() => toggle(c.id)} />
              <span className="rk-figure">{distance(c.at_m, units)} {units}</span>
              <span>{c.text}<small>{adds(c)}</small></span>
            </label>
          ))}
        </div>
      )}
      {!found && (
        <button type="button" className={`rk-btn${search === "busy" ? " rk-btn--busy" : ""}`} aria-disabled={search === "busy" || undefined} onClick={() => search !== "busy" && find()}>
          {search === "busy" ? "Looking..." : search === "failed" ? "Try again" : "Find railroad crossings"}
        </button>
      )}
      {missing.length > 1 && ticked.size < missing.length && (
        <button type="button" className="rk-btn" onClick={tickAll}>Tick all {missing.length}</button>
      )}
    </fieldset>
  );
}
