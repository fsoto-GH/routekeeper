import { useEffect, useRef } from "react";
import type { Copy } from "../../api/types";
import type { CopyState } from "./useCopy";

interface Props {
  state: CopyState;
  /** Everything is decided and there is something to change. */
  ready: boolean;
  status: string;
  likeness: string;
  onShowCopy: (copy: Copy) => void;
}

/** The fixed area under the list: make the copy, or go to the one that was made. */
export function CopyAction({ state, ready, status, likeness, onShowCopy }: Props) {
  const { copy, outdated, canCopy, open, start } = state;
  const reopen = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // The button that opened the dialog may be gone by the time it closes.
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) reopen.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const create = (text: string, main = true) => (
    <button type="button" className={main ? "rk-btn rk-btn--primary" : "rk-btn rk-btn--tall"} disabled={!ready || !canCopy} aria-describedby="copy-status" onClick={start}>
      {text}
    </button>
  );

  return (
    <div className="rk-side__action">
      <p className="rk-likeness">{likeness}</p>
      {copy ? (
        <>
          <div className="rk-copy__buttons">
            <button
              ref={reopen}
              type="button"
              className={outdated ? "rk-btn rk-btn--tall" : "rk-btn rk-btn--primary"}
              onClick={() => onShowCopy(copy)}
            >
              {outdated ? "See the last copy" : "See what changed"}
            </button>
          </div>
          {create("Create another copy", outdated)}
        </>
      ) : (
        create("Create an edited copy")
      )}
      <p id="copy-status" role="status">
        {!canCopy
          ? "This route is not on RideWithGPS, so it cannot be copied."
          : copy && !outdated
            ? "Your copy is ready."
            : status}
      </p>
    </div>
  );
}
