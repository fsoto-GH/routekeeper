import { useEffect, useRef, useState, type FormEvent } from "react";
import { arrowsFor, turnOf, type CheckItem, type CheckList } from "../lib/checks";
import type { CueDraft, CueDrafts } from "../lib/cueDrafts";

interface Props {
  list: CheckList;
  /** The item that the map shows. */
  shown: string | null;
  drafts: CueDrafts;
  /** While saving, nothing can be changed. */
  locked: boolean;
  onShow: (item: CheckItem) => void;
  onDraft: (cueId: string, draft: CueDraft | null) => void;
}

/** One list of cues, as a card that folds. Each row goes to its place on the map. */
export function CueCard({ list, shown, drafts, locked, onShow, onDraft }: Props) {
  const { title, hint, open, decide, items } = list;
  const done = items.filter((i) => i.cue && drafts[i.cue.id]).length;
  return (
    <details className="rk-checklist" open={open}>
      <summary>
        <h3>{title}</h3>
        <span className="rk-checklist__count">{decide && done ? `${done} of ${items.length} decided` : items.length}</span>
      </summary>
      <p className="rk-dim">{hint}</p>
      <ul>
        {items.map((item) => (
          <CueRow
            key={item.cue?.id ?? item.key}
            item={item}
            decide={decide}
            shown={item.key === shown}
            draft={item.cue && drafts[item.cue.id]}
            locked={locked}
            onShow={() => onShow(item)}
            onDraft={(draft) => item.cue && onDraft(item.cue.id, draft)}
          />
        ))}
      </ul>
    </details>
  );
}

interface RowProps {
  item: CheckItem;
  decide: boolean;
  shown: boolean;
  draft: CueDraft | undefined;
  locked: boolean;
  onShow: () => void;
  onDraft: (draft: CueDraft | null) => void;
}

function CueRow({ item, decide, shown, draft, locked, onShow, onDraft }: RowProps) {
  const [editing, setEditing] = useState(false);
  const { cue } = item;
  const text = draft?.do === "edit" ? draft.text : item.text;
  const was = draft?.do === "edit" ? item.text : item.was;
  const turn = draft?.do === "edit" ? turnOf(draft.type) : item.turn;
  const name = [item.place, item.text].filter(Boolean).join(" ");
  const edit = () => {
    if (!shown) onShow();
    setEditing(true);
  };
  const action = (label: string, draftNow: CueDraft | null, pressed?: boolean) => (
    <button type="button" className="rk-btn" aria-label={`${label}: ${name}`} aria-pressed={pressed} disabled={locked} onClick={() => onDraft(draftNow)}>
      {label}
    </button>
  );

  return (
    <li data-draft={draft?.do}>
      <button type="button" className="rk-cue__head" aria-pressed={shown} data-place={item.place ? true : undefined} onClick={onShow}>
        {item.place && <span className="rk-figure">{item.place}</span>}
        {item.place && <TurnArrow turn={turn} />}
        <span>
          <span className="rk-cue__text">{text}</span>
          {was && was !== text && <small> was: {was}</small>}
          {item.hint && !draft && <small> The map says {item.hint}</small>}
          {draft?.do === "edit" && <small className="rk-cue__draft"> Edited, not saved yet</small>}
          {draft?.do === "remove" && <small className="rk-cue__draft"> Will be removed, not saved yet</small>}
        </span>
      </button>
      {cue && editing && (
        <CueForm
          text={draft?.do === "edit" ? draft.text : item.suggestion ?? item.text}
          type={draft?.do === "edit" ? draft.type : cue.type}
          name={name}
          onCancel={() => setEditing(false)}
          onDone={(next, type) => {
            setEditing(false);
            onDraft(next === cue.text && type === cue.type ? null : { do: "edit", text: next, type });
          }}
        />
      )}
      {cue && !editing && (decide || shown || draft) && (
        <div className="rk-cue__actions">
          {decide && draft?.do !== "remove" && draft?.do !== "edit" && action("Keep", draft?.do === "keep" ? null : { do: "keep" }, draft?.do === "keep")}
          {draft?.do !== "remove" && (
            <button type="button" className="rk-btn" aria-label={`Edit: ${name}`} disabled={locked} onClick={edit}>Edit</button>
          )}
          {draft?.do !== "remove" && draft?.do !== "edit" && action("Remove", { do: "remove" })}
          {(draft?.do === "edit" || draft?.do === "remove") && action("Undo", null)}
        </div>
      )}
    </li>
  );
}

interface FormProps {
  text: string;
  type: string;
  name: string;
  onCancel: () => void;
  onDone: (text: string, type: string) => void;
}

function CueForm({ text: startText, type: startType, name, onCancel, onDone }: FormProps) {
  const [text, setText] = useState(startText);
  const [type, setType] = useState(startType);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const clean = text.replace(/\s+/g, " ").trim();
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (clean) onDone(clean, type);
  };
  return (
    <form className="rk-cue__form" aria-label={`Edit ${name}`} noValidate onSubmit={send} onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <label className="rk-field">
        Text
        <input ref={field} type="text" autoComplete="off" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className="rk-field">
        Arrow
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {arrowsFor(startType).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <div className="rk-cue__actions">
        <button type="submit" className="rk-btn" disabled={!clean}>Done</button>
        <button type="button" className="rk-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Which way a turn goes. The text beside it says the same, so it is only for the eye. */
function TurnArrow({ turn }: { turn?: number }) {
  // The road in stands to one side and bends later the sharper the turn, so the head never lands on it.
  const x = 10 - 5 * Math.sign(turn ?? 0);
  const y = { 0: 12, 45: 11, 90: 8 }[Math.abs(turn ?? 0)] ?? 4;
  return (
    <svg className="rk-turn" viewBox="0 0 20 20" aria-hidden="true">
      {turn === undefined ? (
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
