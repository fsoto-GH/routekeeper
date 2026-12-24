import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import "./dialog.css";

interface Props {
  title: string;
  /** Names what is shown now. When it changes, the title takes the focus. */
  step: string;
  /** While locked, nothing closes the dialog. */
  locked?: boolean;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}

/** A modal dialog, open for as long as it is rendered. */
export function Dialog({ title, step, locked = false, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  useEffect(() => heading.current?.focus(), [step]);

  const close = () => dialog.current?.close(); // gives the focus back, then tells us
  const holdEscape = (e: KeyboardEvent) => {
    if (locked && e.key === "Escape") e.preventDefault();
  };

  return (
    <dialog
      ref={dialog}
      className="rk-dialog"
      aria-labelledby="dialog-title"
      onKeyDown={holdEscape}
      onCancel={(e) => {
        if (locked) e.preventDefault();
      }}
      onClose={() => {
        // A browser may close it anyway, for example with the back gesture.
        if (locked) dialog.current?.showModal();
        else onClose();
      }}
    >
      <h2 id="dialog-title" ref={heading} tabIndex={-1}>{title}</h2>
      {children(close)}
    </dialog>
  );
}
