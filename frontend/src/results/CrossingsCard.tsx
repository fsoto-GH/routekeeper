import { useEffect, useRef } from "react";
import { CueSymbol } from "../changes/CueForm";
import { HelpLink } from "../guide/HelpLink";
import type { Suggestion } from "../lib/copyCrossings";
import { findText, nothingText } from "../lib/railCues";
import { distance, type Units } from "../lib/units";
import type { CopyCrossings } from "./copy/useCopyCrossings";
import "../changes/changes.css";

const adds = ({ cue, icon }: Suggestion) =>
  cue && icon ? "Adds a cue and a map icon" : cue ? "Adds a cue only, because a control is close by or the icon is there" : "Adds a map icon. The cue is there";

interface Props {
  crossings: CopyCrossings;
  units: Units;
  /** The one that the map shows. */
  shown: string | null;
  onShow: (id: string) => void;
}

/** Which railroad crossings get a warning on the new copy. Beside the map, so each can be looked at first. */
export function CrossingsCard({ crossings, units, shown, onShow }: Props) {
  const { search, find, length_m, missing, ticked, toggle, tickAll } = crossings;
  const found = Array.isArray(search);
  const left = missing.filter((c) => !ticked.has(c.id)).length;
  return (
    <section aria-labelledby="rails-title">
      <div className="rk-titled"><h2 id="rails-title" tabIndex={-1}>Railroad crossings</h2><HelpLink to="railroad-crossings" /></div>
      <div className="rk-checklist rk-rails">
        <p className="rk-dim" role="status">
          {search === "busy"
            ? "Reading the map along the whole route..."
            : search === "failed"
              ? "The map could not be read."
              : !found
                ? findText(length_m)
                : missing.length === 0
                  ? nothingText(search.length, "a cue and a map icon")
                  : "Pick one to see it on the map, and tick it to put a warning in the copy. The map can be out of date."}
        </p>
        {missing.length > 0 && (
          <ul>
            {missing.map((c) => (
              <Row key={c.id} c={c} place={`${distance(c.at_m, units)} ${units}`} shown={c.id === shown} ticked={ticked.has(c.id)} onShow={() => onShow(c.id)} onTick={() => toggle(c.id)} />
            ))}
          </ul>
        )}
        {(!found || left > 1) && (
          <div className="rk-checklist__foot">
            {found ? (
              <button type="button" className="rk-btn" onClick={tickAll}>Tick all {missing.length}</button>
            ) : (
              <button type="button" className={`rk-btn${search === "busy" ? " rk-btn--busy" : ""}`} aria-disabled={search === "busy" || undefined} onClick={() => search !== "busy" && find()}>
                {search === "busy" ? "Looking..." : search === "failed" ? "Try again" : "Find railroad crossings"}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

interface RowProps {
  c: Suggestion;
  place: string;
  shown: boolean;
  ticked: boolean;
  onShow: () => void;
  onTick: () => void;
}

function Row({ c, place, shown, ticked, onShow, onTick }: RowProps) {
  const row = useRef<HTMLLIElement>(null);
  // The map can pick a row that is out of sight.
  useEffect(() => {
    if (shown) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [shown]);
  return (
    <li ref={row} data-shown={shown || undefined}>
      <button type="button" className="rk-cue__head" aria-pressed={shown} data-place onClick={onShow}>
        <span className="rk-figure">{place}</span>
        <CueSymbol type="Danger" />
        <span>
          <span className="rk-cue__text">{c.text}</span>
          <small> {adds(c)}</small>
        </span>
      </button>
      <label className="rk-cue__tick" title="Warn about it in the copy">
        <input type="checkbox" aria-label={`Warn about it: ${place} ${c.text}`} checked={ticked} onChange={onTick} />
      </label>
    </li>
  );
}
