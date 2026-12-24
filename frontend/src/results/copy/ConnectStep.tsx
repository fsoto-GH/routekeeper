import { LOGIN_TAB_URL } from "../../api/client";
import type { CopyStep } from "./useCopy";

interface Props {
  step: Exclude<CopyStep, { at: "form" }>;
  onSignIn: () => void;
  onCheck: () => void;
  onClose: () => void;
}

/** A copy needs an account. Signing in opens a new tab, because the comparison lives only in this one. */
export function ConnectStep({ step, onSignIn, onCheck, onClose }: Props) {
  return (
    <div className="rk-copy">
      {step.at === "checking" && <p role="status" className="rk-dim">Checking your RideWithGPS connection...</p>}
      {step.at === "unreachable" && <p role="alert" className="rk-alert">{step.message}</p>}
      {step.at === "unavailable" && <p>This server is not set up to connect to RideWithGPS, so it cannot make a copy.</p>}
      {step.at === "connect" && (
        <>
          {step.notice && <p role="alert" className="rk-alert">{step.notice}</p>}
          <p>Connect RideWithGPS to save the copy to your account.</p>
          <p className="rk-dim">It opens in a new tab. Come back here when it is done; your comparison stays open.</p>
        </>
      )}
      <div className="rk-copy__buttons">
        {step.at === "connect" && (
          <a className="rk-btn rk-btn--primary" href={LOGIN_TAB_URL} target="_blank" rel="noopener" onClick={onSignIn}>
            Connect RideWithGPS
          </a>
        )}
        {step.at === "unreachable" && (
          <button type="button" className="rk-btn rk-btn--primary" onClick={onCheck}>Check again</button>
        )}
        <button type="button" className="rk-btn rk-btn--tall" onClick={onClose}>
          {step.at === "unavailable" ? "Close" : "Cancel"}
        </button>
      </div>
      {step.at === "connect" && (
        <button type="button" className="rk-link" onClick={onCheck}>I have connected, check again</button>
      )}
    </div>
  );
}
