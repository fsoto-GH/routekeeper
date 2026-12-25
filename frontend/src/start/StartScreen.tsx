import { useCallback, useRef, useState, type FormEvent } from "react";
import { LOGIN_URL } from "../api/client";
import type { Comparison, RideSource } from "../api/types";
import { readRouteInput } from "../lib/routeLink";
import type { Units } from "../lib/units";
import { preloadMap } from "../map/importMap";
import { CopyLookup } from "./CopyLookup";
import { rememberRoute } from "./arrival";
import { RideCard, type RideTab } from "./RideCard";
import { RouteCard } from "./RouteCard";
import { useAccount } from "./useAccount";
import { useCompare } from "./useCompare";
import { useRoutePreview } from "./useRoutePreview";
import "./start.css";

interface Props {
  units: Units;
  routeText: string;
  onRouteText: (text: string) => void;
  signInFailed: boolean;
  onCompared: (c: Comparison) => void;
  onOpenCopy: (copyId: string) => void;
  /** The route of a comparison that is still there to go back to. */
  open: string | null;
  onBack: () => void;
}

export function StartScreen({ units, routeText, onRouteText, signInFailed, onCompared, onOpenCopy, open, onBack }: Props) {
  const input = readRouteInput(routeText);
  const routeId = input.kind === "route" ? input.id : null;
  const preview = useRoutePreview(routeId);
  const account = useAccount();
  const [pickedTab, setPickedTab] = useState<RideTab | null>(null);
  const [rideId, setRideId] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const { busy, error, start, cancel, clearError } = useCompare(onCompared, account.check);
  const compareButton = useRef<HTMLButtonElement>(null);

  const { account: known } = account;
  const canUseRwgps = known.status !== "known" || known.connected || known.can_connect;
  const tab = pickedTab ?? (canUseRwgps && known.status !== "unknown" ? "rwgps" : "file");

  const trip = known.status === "known" && known.connected ? rideId : null;
  const ride: RideSource | null = tab === "file" ? (files.length ? { files } : null) : trip ? { trip } : null;
  const hasRoute = routeId !== null && preview.status !== "error";
  const ready = hasRoute && ride !== null;
  const hint = busy
    ? "Comparing. A long ride can take up to a minute, so keep this page open."
    : !hasRoute
      ? "Add a route to continue."
      : !ride
        ? "Add your ride to continue."
        : "The original route is never changed.";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    preloadMap();
    void start(routeId, ride);
  };

  const connect = useCallback(() => {
    rememberRoute(routeText);
    window.location.assign(LOGIN_URL);
  }, [routeText]);

  return (
    <main className="rk-start">
      <form onSubmit={submit}>
        {open !== null && (
          <div className="rk-start__open">
            <p>Your comparison of {open} is still here, until you make another one.</p>
            <button type="button" className="rk-btn" disabled={busy} onClick={onBack}>Back to the comparison</button>
          </div>
        )}
        <fieldset className="rk-start__form" disabled={busy} onChange={clearError}>
          <div className="rk-start__intro">
            <h1>Compare a route with your ride</h1>
            <p className="rk-wide">See where you left the route, and decide which of those changes belong in a new copy.</p>
          </div>
          <div className="rk-start__cards">
            <RouteCard text={routeText} onText={onRouteText} input={input} preview={preview} units={units} />
            <RideCard
              tab={tab}
              onTab={setPickedTab}
              account={account}
              signInFailed={signInFailed}
              onConnect={connect}
              rideId={rideId}
              onRide={setRideId}
              files={files}
              onFiles={setFiles}
              units={units}
            />
          </div>
        </fieldset>
        <div className="rk-start__action">
          {error && <p className="rk-alert" role="alert">{error}</p>}
          <div className="rk-start__buttons">
            <button
              ref={compareButton}
              type="submit"
              className={`rk-btn rk-btn--primary${busy ? " rk-btn--busy" : ""}`}
              disabled={!ready && !busy}
              aria-disabled={busy || undefined}
              aria-describedby="compare-hint"
            >
              {busy ? "Comparing..." : "Compare"}
            </button>
            {busy && (
              <button
                type="button"
                className="rk-btn rk-btn--tall"
                onClick={() => {
                  cancel();
                  compareButton.current?.focus();
                }}
              >
                Cancel
              </button>
            )}
          </div>
          <p id="compare-hint" role="status" className="rk-start__hint" data-busy={busy || undefined}>
            {hint}
          </p>
        </div>
        <CopyLookup units={units} onOpen={onOpenCopy} />
      </form>
    </main>
  );
}
