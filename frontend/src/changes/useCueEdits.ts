import { useEffect, useRef, useState } from "react";
import { saveCues } from "../api/client";
import { ApiError, messageOf } from "../api/errors";
import type { Changes } from "../api/types";
import { newAttempt } from "../lib/copyRequest";
import { draftsOf, editsOf, keepDrafts, type CueDraft, type CueDrafts } from "../lib/cueDrafts";
import type { CopyRef } from "../lib/copyAddress";

interface Problem {
  message: string;
  signIn: boolean;
}

const MAYBE_SAVED = "No answer came back, so the changes may or may not be saved.";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A saved cue has a new id. If it was ticked off, it still is. */
function ticksAfter(drafts: CueDrafts, before: Changes, now: Changes | null): [string, CueDraft][] {
  return before.new_cues.flatMap((old): [string, CueDraft][] => {
    const d = drafts[old.id];
    if (d?.do !== "edit" || !d.ticked) return [];
    const found = now?.new_cues.find((c) => c.text === d.text && c.type === d.type && Math.abs(c.at_m - old.at_m) < 1);
    return found ? [[found.id, { do: "keep" }]] : [];
  });
}

/** The visitor's changes to the cues of a copy, until they are saved to RideWithGPS. */
export function useCueEdits(copyRef: CopyRef, changes: Changes, onChanges: (c: Changes) => void, reload: () => void) {
  const [drafts, setDrafts] = useState<CueDrafts>(() => draftsOf(copyRef.id));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sending = useRef(false);

  const put = (next: CueDrafts) => {
    setDrafts(next);
    keepDrafts(copyRef.id, next);
  };

  // A cue that is not the same any more cannot be changed the way it was meant.
  useEffect(() => {
    const now = new Set([...changes.new_cues, ...changes.edited_cues, ...changes.check_cues].map((c) => c.id));
    const gone = Object.keys(drafts).filter((id) => !now.has(id));
    if (!gone.length) return;
    const lost = editsOf(drafts).filter((e) => gone.includes(e.id)).length;
    const left = Object.fromEntries(Object.entries(drafts).filter(([id]) => now.has(id)));
    setDrafts(left);
    keepDrafts(copyRef.id, left);
    if (lost) setNotice(`${plural(lost, "cue")} ${lost === 1 ? "is" : "are"} not the same on RideWithGPS any more, so your unsaved change was dropped there.`);
  }, [changes, drafts, copyRef.id]);

  const set = (id: string, draft: CueDraft | null) => {
    if (sending.current) return;
    const others = Object.entries(drafts).filter(([other]) => other !== id);
    put(Object.fromEntries(draft ? [...others, [id, draft]] : others));
    setNotice(null);
  };

  const save = async () => {
    const edits = editsOf(drafts);
    if (sending.current || !edits.length) return;
    sending.current = true;
    setSaving(true);
    setProblem(null);
    setNotice(null);
    try {
      const { changes: now } = await saveCues({ copy: copyRef.id, original: copyRef.original ?? "", attempt: newAttempt(), cues: edits });
      const sent = new Set(edits.map((e) => e.id));
      const left = Object.entries(drafts).filter(([id]) => !sent.has(id));
      put(Object.fromEntries([...left, ...ticksAfter(drafts, changes, now)]));
      setNotice(`${plural(edits.length, "change")} saved to the copy.`);
      if (now) onChanges(now);
      else reload();
    } catch (e) {
      const known = e instanceof ApiError && (e.explained || (e.status >= 300 && e.status < 500));
      const status = e instanceof ApiError ? e.status : 0;
      setProblem({ message: known ? messageOf(e) : MAYBE_SAVED, signIn: status === 401 });
      // See what is on the copy now, unless it was refused outright.
      if (status === 409 || status >= 500 || !known) reload();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return { drafts, count: editsOf(drafts).length, saving, problem, notice, set, save };
}

export type CueEdits = ReturnType<typeof useCueEdits>;
