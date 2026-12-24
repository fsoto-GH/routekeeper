import { longDate } from "../lib/dates";
import { lengthText, type Units } from "../lib/units";
import type { RideListState, useAccount } from "./useAccount";

interface Props {
  account: ReturnType<typeof useAccount>;
  signInFailed: boolean;
  onConnect: () => void;
  rideId: string | null;
  onRide: (id: string | null) => void;
  units: Units;
}

/** The RideWithGPS tab: connect, or pick one of your rides. */
export function RidePicker({ account: state, signInFailed, onConnect, rideId, onRide, units }: Props) {
  const { account, list, notice, check, loadRides, disconnect } = state;

  if (account.status === "checking") return <p className="rk-note" role="status">Checking your connection...</p>;

  if (account.status === "unknown") {
    return (
      <>
        <p className="rk-problem" role="alert">{account.message}</p>
        <button type="button" className="rk-link" onClick={check}>Check again</button>
      </>
    );
  }

  if (!account.connected) {
    if (!account.can_connect) {
      return <p className="rk-dim">Connecting RideWithGPS is not set up here. Add a GPX or FIT file instead.</p>;
    }
    const problem = notice ?? (signInFailed ? "Signing in to RideWithGPS did not work. Try again, or add a file." : null);
    return (
      <>
        {problem && <p className="rk-alert" role="alert">{problem}</p>}
        <p className="rk-dim">Connect your account to pick one of your rides.</p>
        <button type="button" className="rk-btn rk-btn--tall" onClick={onConnect}>Connect RideWithGPS</button>
      </>
    );
  }

  return (
    <>
      {notice && <p className="rk-alert" role="alert">{notice}</p>}
      <RideList list={list} rideId={rideId} onRide={onRide} onMore={loadRides} units={units} />
      {account.can_connect && (
        <button
          type="button"
          className="rk-link"
          onClick={() => {
            onRide(null);
            void disconnect();
          }}
        >
          Disconnect RideWithGPS
        </button>
      )}
    </>
  );
}

interface ListProps {
  list: RideListState;
  rideId: string | null;
  onRide: (id: string) => void;
  onMore: (page: number) => void;
  units: Units;
}

function RideList({ list, rideId, onRide, onMore, units }: ListProps) {
  const { rides, nextPage, loading, message } = list;
  return (
    <>
      {rides.length > 0 && (
        <ul className="rk-rides" aria-label="Your rides">
          {rides.map((r) => (
            <li key={r.id}>
              <button type="button" className="rk-ride" aria-pressed={r.id === rideId} onClick={() => onRide(r.id)}>
                <span>
                  <strong>{r.name}</strong>
                  {r.date && <span className="rk-ride__date">{longDate(r.date)}</span>}
                </span>
                <span className="rk-figure">{lengthText(r.length_m, units)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div role="status" className="rk-note">
        {loading && <p>Loading your rides...</p>}
        {message && <p className="rk-problem">{message}</p>}
        {!loading && !message && !rides.length && nextPage === null && <p>There are no rides in your account yet.</p>}
      </div>
      {!loading && nextPage !== null && (rides.length > 0 || message) && (
        <button type="button" className="rk-btn" onClick={() => onMore(nextPage)}>
          {message ? "Try again" : "Show more"}
        </button>
      )}
    </>
  );
}
