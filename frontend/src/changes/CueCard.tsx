import { useEffect, useRef, useState } from "react";
import type { CheckItem, CheckList } from "../lib/checks";
import type { CueDraft, CueDrafts } from "../lib/cueDrafts";
import { CueForm, CueSymbol } from "./CueForm";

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
  const { title, hint, open, todo, items } = list;
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const edit = (id: string, on: boolean) => setEditing((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  const done = items.filter(({ cue }) => {
    const draft = cue && drafts[cue.id];
    return draft && !editing.has(cue.id) && (draft.do !== "edit" || todo === "decide" || draft.ticked);
  }).length;
  return (
    <details className="rk-checklist" open={open}>
      <summary>
        <h3>{title}</h3>
        <span className="rk-checklist__count">{todo && done ? `${done} of ${items.length} ${todo === "tick" ? "checked" : "decided"}` : items.length}</span>
      </summary>
      <p className="rk-dim">{hint}</p>
      <ul>
        {items.map((item) => (
          <CueRow
            key={item.cue?.id ?? item.key}
            item={item}
            todo={todo}
            shown={item.key === shown}
            draft={item.cue && drafts[item.cue.id]}
            locked={locked}
            editing={Boolean(item.cue && editing.has(item.cue.id))}
            onEditing={(on) => item.cue && edit(item.cue.id, on)}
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
  todo: CheckList["todo"];
  shown: boolean;
  draft: CueDraft | undefined;
  locked: boolean;
  editing: boolean;
  onEditing: (on: boolean) => void;
  onShow: () => void;
  onDraft: (draft: CueDraft | null) => void;
}

function CueRow({ item, todo, shown, draft, locked, editing, onEditing, onShow, onDraft }: RowProps) {
  const form = useRef<HTMLFormElement>(null);
  const row = useRef<HTMLLIElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  // The button that was pressed goes away, and the focus would go with it.
  const stay = () => head.current?.focus({ preventScroll: true });
  // The map can pick a row that is out of sight.
  useEffect(() => {
    if (shown) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [shown]);
  const { cue } = item;
  const text = draft?.do === "edit" ? draft.text : item.text;
  const was = draft?.do === "edit" ? item.text : item.was;
  const type = draft?.do === "edit" ? draft.type : item.type;
  const name = [item.place, item.text].filter(Boolean).join(" ");
  const ticked = draft?.do === "keep" || (draft?.do === "edit" && draft.ticked === true);
  // A cue that is open for editing is not checked. Ticking it then is the same as Done.
  const tick = () => editing ? form.current?.requestSubmit() : onDraft(draft?.do === "edit" ? { ...draft, ticked: !ticked } : ticked ? null : { do: "keep" });
  const edit = () => {
    if (!shown) onShow();
    onEditing(true);
  };
  const action = (label: string, draftNow: CueDraft | null, pressed?: boolean) => (
    <button type="button" className="rk-btn" aria-label={`${label}: ${name}`} aria-pressed={pressed} disabled={locked} onClick={() => {
      onDraft(draftNow);
      if (label !== "Keep") stay();
    }}>
      {label}
    </button>
  );

  return (
    <li ref={row} data-draft={draft?.do} data-shown={shown || undefined} data-ticked={(todo === "tick" && ticked && !editing) || undefined}>
      <button ref={head} type="button" className="rk-cue__head" aria-pressed={shown} data-place={item.place ? true : undefined} onClick={onShow}>
        {item.place && <span className="rk-figure">{item.place}</span>}
        {item.place && <CueSymbol type={type} />}
        <span>
          <span className="rk-cue__text">{text}</span>
          {was && was !== text && <small> was: {was}</small>}
          {item.hint && !draft && <small> The map says {item.hint}</small>}
          {draft?.do === "edit" && <small className="rk-cue__draft"> Edited, not saved yet</small>}
          {draft?.do === "remove" && <small className="rk-cue__draft"> Will be removed, not saved yet</small>}
        </span>
      </button>
      {cue && todo === "tick" && draft?.do !== "remove" && (
        <label className="rk-cue__tick" title="Checked">
          <input type="checkbox" aria-label={`Checked: ${name}`} checked={ticked && !editing} disabled={locked} onChange={tick} />
        </label>
      )}
      {cue && editing && (
        <CueForm
          form={form}
          text={draft?.do === "edit" ? draft.text : item.suggestion ?? item.text}
          type={draft?.do === "edit" ? draft.type : cue.type}
          label={`Edit ${name}`}
          blocked={locked}
          onCancel={() => {
            onEditing(false);
            stay();
          }}
          onDone={(next, kind) => {
            onEditing(false);
            stay();
            const same = next === cue.text && kind === cue.type;
            // Whoever says it is done has checked it.
            onDraft(!same ? { do: "edit", text: next, type: kind, ticked: todo === "tick" } : todo === "tick" ? { do: "keep" } : null);
          }}
        />
      )}
      {cue && !editing && (todo === "decide" || shown || draft?.do === "edit" || draft?.do === "remove") && (
        <div className="rk-cue__body rk-cue__actions">
          {todo === "decide" && draft?.do !== "remove" && draft?.do !== "edit" && action("Keep", draft?.do === "keep" ? null : { do: "keep" }, draft?.do === "keep")}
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
