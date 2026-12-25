import { useState, type FormEvent } from "react";
import { LOGIN_TAB_URL } from "../api/client";
import type { Copy } from "../api/types";
import type { CopyRef } from "../lib/copyAddress";
import { readRouteInput } from "../lib/routeLink";
import type { Units } from "../lib/units";
import { ChangesView } from "./ChangesView";
import { NotAsAsked, Title } from "./parts";
import { useChanges } from "./useChanges";
import "../results/results.css";
import "./changes.css";

interface Props {
  copyRef: CopyRef;
  /** Given when the copy was made just now. */
  made: Copy | null;
  units: Units;
  onOriginal: (id: string) => void;
  /** Given when there is a comparison to go back to. */
  onBack?: () => void;
}

/** What changed in a copy. Everything comes from the two routes on RideWithGPS. */
export function ChangesScreen({ copyRef, made, units, onOriginal, onBack }: Props) {
  const { changes, problem, busy, again, replace } = useChanges(copyRef);
  const url = `https://ridewithgps.com/routes/${copyRef.id}`;
  const failed = made && !made.visibility_ok ? made.visibility : null;
  const back = onBack && <button type="button" className="rk-btn rk-btn--tall" onClick={onBack}>Back to the comparison</button>;

  if (changes) {
    return (
      <ChangesView copyRef={copyRef} changes={changes} onChanges={replace} made={made !== null} cuesLost={made !== null && !made.cues_ok} failed={failed} units={units} busy={busy} problem={problem?.message ?? null} onReload={again} back={back} />
    );
  }
  return (
    <main className="rk-changes-wait">
      <Title>{made ? made.name : "Changes in a Copy"}</Title>
      {made && <p>Your copy is ready on RideWithGPS.</p>}
      {failed && <NotAsAsked wanted={failed} />}
      {busy && <p role="status">Reading the copy and the original...</p>}
      {problem && (
        <>
          <p role="alert" className="rk-alert">{problem.message}</p>
          {problem.askOriginal && <OriginalForm onOriginal={onOriginal} />}
          <div className="rk-copy__buttons">
            {problem.maySignIn && (
              <a className="rk-btn rk-btn--tall" href={LOGIN_TAB_URL} target="_blank" rel="noopener">Connect RideWithGPS</a>
            )}
            {!problem.askOriginal && <button type="button" className="rk-btn rk-btn--tall" onClick={again}>Try again</button>}
            <a className="rk-btn rk-btn--tall" href={url} target="_blank" rel="noopener">Open it on RideWithGPS</a>
            {back}
          </div>
        </>
      )}
    </main>
  );
}

function OriginalForm({ onOriginal }: { onOriginal: (id: string) => void }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const input = readRouteInput(text);
    if (input.kind === "route") onOriginal(input.id);
    else setWrong(true);
  };
  return (
    <form className="rk-changes-original" noValidate onSubmit={send}>
      <label className="rk-field">
        Link or number of the original route
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          value={text}
          aria-invalid={wrong}
          aria-describedby="original-problem"
          onChange={(e) => {
            setWrong(false);
            setText(e.target.value);
          }}
        />
      </label>
      <button type="submit" className="rk-btn rk-btn--primary">Show the changes</button>
      <p id="original-problem" role="alert" className="rk-note rk-problem">{wrong && "That is not a RideWithGPS route link or number."}</p>
    </form>
  );
}
