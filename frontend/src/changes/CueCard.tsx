import { useEffect, useRef, useState } from "react";
import type { CheckItem, CheckList } from "../lib/checks";
import type { CueDraft, CueDrafts } from "../lib/cueDrafts";
import { CueForm, CueSymbol } from "./CueForm";
import { Progress } from "./parts";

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
  const { tag, title, hint, open, decide, items } = list;
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const edit = (id: string, on: boolean) => setEditing((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  const done = items.filter(({ cue }) => cue && drafts[cue.id] && !editing.has(cue.id)).length;
  return (
    <details className="rk-checklist" open={open}>
      <summary>
        <h3><span className="rk-tag" data-tag={tag}>{tag}</span> {title}</h3>
        {decide && done ? <Progress done={done} of={items.length} what="decided" /> : <span className="rk-checklist__count">{items.length}</span>}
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
  decide: boolean;
  shown: boolean;
  draft: CueDraft | undefined;
  locked: boolean;
  editing: boolean;
  onEditing: (on: boolean) => void;
  onShow: () => void;
  onDraft: (draft: CueDraft | null) => void;
}

function CueRow({ item, decide, shown, draft, locked, editing, onEditing, onShow, onDraft }: RowProps) {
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
    <li ref={row} data-draft={draft?.do} data-shown={shown || undefined}>
      <button ref={head} type="button" className="rk-cue__head" aria-pressed={shown} data-place={item.place ? true : undefined} onClick={onShow}>
        {item.place && <span className="rk-figure">{item.place}</span>}
        {item.place && <CueSymbol type={type} />}
        <span>
          <span className="rk-cue__text">{text}</span>
          {was && was !== text && <small> was: {was}</small>}
          {item.hint && draft?.do !== "edit" && draft?.do !== "remove" && <small> The map says {item.hint}</small>}
          {draft?.do === "edit" && <small className="rk-cue__draft"> Edited, not saved yet</small>}
          {draft?.do === "remove" && <small className="rk-cue__draft"> Will be removed, not saved yet</small>}
        </span>
      </button>
      {cue && editing && (
        <CueForm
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
            onDraft(same ? null : { do: "edit", text: next, type: kind });
          }}
        />
      )}
      {cue && !editing && (decide || shown || draft?.do === "edit" || draft?.do === "remove") && (
        <div className="rk-cue__body rk-cue__actions">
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
