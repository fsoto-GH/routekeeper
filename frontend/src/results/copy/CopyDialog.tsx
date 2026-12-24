import { Dialog } from "../../components/Dialog";
import { ConnectStep } from "./ConnectStep";
import { CopyForm } from "./CopyForm";
import type { CopyState } from "./useCopy";
import "./copy.css";

interface Props {
  state: CopyState;
  /** "168.4 km (now 166.2), 2 changes" */
  facts: string;
  onRestart: () => void;
}

export function CopyDialog({ state, facts, onRestart }: Props) {
  const { open, step, busy } = state;
  if (!open) return null;

  return (
    <Dialog title="Create an edited copy" step={step.at} locked={busy} onClose={state.close}>
      {(close) =>
        step.at === "form" ? (
          <CopyForm state={state} account={step.account} facts={facts} onCancel={close} onRestart={onRestart} />
        ) : (
          <ConnectStep step={step} onSignIn={state.signingIn} onCheck={state.checkAgain} onClose={close} />
        )
      }
    </Dialog>
  );
}
