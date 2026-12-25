import { useRef, useState, type FormEvent } from "react";
import type { Visibility } from "../../api/types";
import { MAX_NAME } from "../../lib/copyRequest";
import type { CopyState } from "./useCopy";
import type { CopyCrossings } from "./useCopyCrossings";

const SEE: [value: Visibility, label: string, hint: string][] = [
  ["public", "Public", "Anyone can see it right away, before you have checked the cues."],
  ["private", "Private", "Only you, until you change it on RideWithGPS."],
];

interface Props {
  state: CopyState;
  account: string | null;
  facts: string;
  onCancel: () => void;
  /** Go to the list of railroad crossings. */
  onCrossings: () => void;
  onRestart: () => void;
}

export function CopyForm({ state, account, facts, onCancel, onCrossings, onRestart }: Props) {
  const { name, setName, visibility, setVisibility, busy, problem, submit } = state;
  const input = useRef<HTMLInputElement>(null);
  const [nameless, setNameless] = useState(false);
  const changed = problem?.kind === "changed";

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (changed) return;
    if (!name.trim()) {
      setNameless(true);
      input.current?.focus();
      return;
    }
    void submit();
  };

  return (
    <form className="rk-copy" noValidate onSubmit={send}>
      <label className="rk-field">
        Name of the copy
        <input
          ref={input}
          type="text"
          required
          maxLength={MAX_NAME}
          autoComplete="off"
          value={name}
          readOnly={busy}
          aria-invalid={nameless}
          aria-describedby="copy-name-problem"
          onChange={(e) => {
            setNameless(false);
            setName(e.target.value);
          }}
        />
      </label>
      <p id="copy-name-problem" role="alert" className="rk-note rk-problem">
        {nameless && "Give the copy a name."}
      </p>
      <fieldset className="rk-see" disabled={busy}>
        <legend>Who can see it</legend>
        {SEE.map(([value, label, hint]) => (
          <label key={value}>
            <input type="radio" name="visibility" checked={visibility === value} onChange={() => setVisibility(value)} />
            <span>{label}<small>{hint}</small></span>
          </label>
        ))}
      </fieldset>
      <p>{facts}</p>
      <CrossingsNote crossings={state.crossings} locked={busy} onCrossings={onCrossings} />
      <p className="rk-dim">
        It will be a new route on your RideWithGPS account{account && ` (${account})`}. The original stays as it is.
      </p>
      {problem && <p role="alert" className="rk-alert">{problem.message}</p>}
      <div className="rk-copy__buttons">
        {changed ? (
          <button type="button" className="rk-btn rk-btn--primary" onClick={onRestart}>New comparison</button>
        ) : (
          <button
            type="submit"
            className={`rk-btn rk-btn--primary${busy ? " rk-btn--busy" : ""}`}
            aria-disabled={busy || undefined}
          >
            {busy ? "Creating the copy..." : "Create the copy"}
          </button>
        )}
        {!busy && <button type="button" className="rk-btn rk-btn--tall" onClick={onCancel}>Cancel</button>}
      </div>
      <p role="status" className="rk-note">
        {busy && "This can take up to a minute and cannot be stopped. Keep this page open."}
      </p>
    </form>
  );
}

/** What the copy will warn about. Map icons cannot be added later, so this is the last moment to look. */
function CrossingsNote({ crossings: { search, missing, chosen }, locked, onCrossings }: { crossings: CopyCrossings; locked: boolean; onCrossings: () => void }) {
  const searched = Array.isArray(search);
  if (searched && !missing.length) return null;
  const [n, all] = [chosen.length, missing.length];
  const text = !searched
    ? "No railroad crossings were looked up. Map icons for them can only be added now, cues also later."
    : n === 0
      ? `${all === 1 ? "The railroad crossing" : `None of the ${all} railroad crossings`} without a warning ${all === 1 ? "is not" : "is"} ticked.`
      : `Warnings at ${n} railroad crossing${n === 1 ? "" : "s"}${n < all ? `, ${all - n} not ticked` : ""}.`;
  return (
    <div className="rk-copy__rails">
      <p>{text}</p>
      {!locked && n < all + (searched ? 0 : 1) && <button type="button" className="rk-btn" onClick={onCrossings}>{searched ? "See them on the map" : "Look for crossings first"}</button>}
    </div>
  );
}
