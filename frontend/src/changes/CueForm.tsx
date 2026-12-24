import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { symbolsFor, turnOf } from "../lib/checks";

interface Props {
  text: string;
  type: string;
  /** What it is about, for a screen reader. */
  label: string;
  /** What the main button says. */
  done?: string;
  /** Something else is still missing. */
  blocked?: boolean;
  form?: RefObject<HTMLFormElement>;
  /** Fields that come first. The text only takes the focus when there are none. */
  children?: ReactNode;
  onCancel: () => void;
  onDone: (text: string, type: string) => void;
}

export function CueForm({ text: startText, type: startType, label, done = "Done", blocked = false, form, children, onCancel, onDone }: Props) {
  const [text, setText] = useState(startText);
  const [type, setType] = useState(startType);
  const field = useRef<HTMLTextAreaElement>(null);
  const first = !children;
  useEffect(() => {
    if (!first) return;
    const end = field.current?.value.length ?? 0;
    field.current?.focus();
    field.current?.setSelectionRange(end, end); // mostly it is the road name that needs a fix
  }, [first]);
  const clean = text.replace(/\s+/g, " ").trim();
  const finish = () => clean && !blocked && onDone(clean, type);
  const send = (e: FormEvent) => {
    e.preventDefault();
    finish();
  };
  // A cue is one line, however long it looks here.
  const press = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    finish();
  };
  return (
    <form ref={form} className="rk-cue__body rk-cue__form" aria-label={label} noValidate onSubmit={send} onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      {children}
      <label className="rk-field">
        Text
        <textarea ref={field} rows={2} autoComplete="off" enterKeyHint="done" maxLength={500} value={text} onKeyDown={press} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className="rk-field">
        Symbol
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {symbolsFor(startType).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      <div className="rk-cue__actions">
        <button type="submit" className="rk-btn" disabled={!clean || blocked}>{done}</button>
        <button type="button" className="rk-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** The symbol of a cue. The text beside it says the same, so it is only for the eye. */
export function CueSymbol({ type }: { type?: string }) {
  const turn = turnOf(type ?? "");
  // The road in stands to one side and bends later the sharper the turn, so the head never lands on it.
  const x = 10 - 5 * Math.sign(turn ?? 0);
  const y = { 0: 12, 45: 11, 90: 8 }[Math.abs(turn ?? 0)] ?? 4;
  return (
    <svg className="rk-turn" viewBox="0 0 20 20" aria-hidden="true" data-type={type}>
      {type === "Danger" ? (
        <path d="M10 3L18 17H2ZM10 8V12M10 14.4V14.5" />
      ) : turn === undefined ? (
        <circle cx="10" cy="10" r="2.5" />
      ) : (
        <>
          <path d={`M${x} 18V${y}`} />
          <path d="M0 0V-9.5M-3.5 -6L0 -9.5L3.5 -6" transform={`translate(${x} ${y}) rotate(${turn})`} />
        </>
      )}
    </svg>
  );
}
