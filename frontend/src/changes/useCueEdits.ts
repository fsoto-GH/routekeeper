import { useEffect, useRef, useState } from "react";
import { saveCues } from "../api/client";
import { ApiError, messageOf } from "../api/errors";
import type { Changes } from "../api/types";
import { newAttempt } from "../lib/copyRequest";
import { draftsOf, editsOf, isAdded, keepDrafts, type CueDraft, type CueDrafts } from "../lib/cueDrafts";
import { CONTROL } from "../lib/controlCues";
import type { CopyRef } from "../lib/copyAddress";

interface Problem {
  message: string;
  signIn: boolean;
}

const MAYBE_SAVED = "No answer came back, so the changes may or may not be saved.";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const ADDED_WITHIN_M = 250; // a cue sits on a point of the route, and those can be far apart

/** The ids of the drafts that were added and are on the copy now. */
function arrived(drafts: CueDrafts, before: Changes, now: Changes): Set<string> {
  const known = new Set(before.cues.map((c) => c.id));
  const found = new Set<string>();
  for (const [id, d] of Object.entries(drafts)) {
    if (!isAdded(d)) continue;
    const cue = now.cues.find((c) => !known.has(c.id) && c.text === d.text && c.type === d.type && Math.abs(c.at_m - d.at_m) < ADDED_WITHIN_M);
    if (!cue) continue;
    known.add(cue.id);
    found.add(id);
  }
  return found;
}

/** The visitor's changes to the cues of a copy, until they are saved to RideWithGPS. */
export function useCueEdits(copyRef: CopyRef, changes: Changes, onChanges: (c: Changes) => void, reload: () => void) {
  const [drafts, setDrafts] = useState<CueDrafts>(() => draftsOf(copyRef.id));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sending = useRef(false);
  /** What was on the copy before a save that got no answer. */
  const unsure = useRef<Changes | null>(null);

  const put = (next: CueDrafts) => {
    setDrafts(next);
    keepDrafts(copyRef.id, next);
  };

  // A cue that is not the same any more cannot be changed the way it was meant.
  useEffect(() => {
    const now = new Set([...changes.new_cues, ...changes.edited_cues, ...changes.check_cues].map((c) => c.id));
    const saved = unsure.current && unsure.current !== changes ? arrived(drafts, unsure.current, changes) : null;
    if (saved) unsure.current = null;
    // Any cue can be made a Control cue, also one that is in none of the lists.
    const every = new Set(changes.cues.map((c) => c.id));
    const stays = ([id, d]: [string, CueDraft]) => (isAdded(d) ? !saved?.has(id) : now.has(id) || (d.do === "edit" && d.type === CONTROL && every.has(id)));
    const gone = Object.entries(drafts).filter((e) => !stays(e));
    if (!gone.length) return;
    const lost = gone.filter(([, d]) => d.do === "edit" || d.do === "remove").length;
    const left = Object.fromEntries(Object.entries(drafts).filter(stays));
    setDrafts(left);
    keepDrafts(copyRef.id, left);
    if (lost) setNotice(`${plural(lost, "cue")} ${lost === 1 ? "is" : "are"} not the same on RideWithGPS any more, so your unsaved change was dropped there.`);
  }, [changes, drafts, copyRef.id]);

  const setAll = (wanted: [id: string, draft: CueDraft | null][]) => {
    if (sending.current) return;
    const next = new Map(Object.entries(drafts));
    for (const [id, draft] of wanted) {
      next.delete(id);
      if (draft) next.set(id, draft);
    }
    put(Object.fromEntries(next));
    setNotice(null);
  };
  const set = (id: string, draft: CueDraft | null) => setAll([[id, draft]]);

  const save = async () => {
    const edits = editsOf(drafts);
    if (sending.current || !edits.length) return;
    sending.current = true;
    setSaving(true);
    setProblem(null);
    setNotice(null);
    try {
      const { changes: now } = await saveCues({ copy: copyRef.id, original: copyRef.original ?? "", attempt: newAttempt(), cues: edits });
      put(Object.fromEntries(Object.entries(drafts).filter(([, d]) => d.do === "keep")));
      setNotice(`${plural(edits.length, "change")} saved to the copy.`);
      if (now) onChanges(now);
      else reload();
    } catch (e) {
      const known = e instanceof ApiError && (e.explained || (e.status >= 300 && e.status < 500));
      const status = e instanceof ApiError ? e.status : 0;
      if (!known || status >= 500) unsure.current = changes;
      setProblem({ message: known ? messageOf(e) : MAYBE_SAVED, signIn: status === 401 });
      // See what is on the copy now, unless it was refused outright.
      if (status === 409 || status >= 500 || !known) reload();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return { drafts, count: editsOf(drafts).length, saving, problem, notice, set, setAll, save };
}

export type CueEdits = ReturnType<typeof useCueEdits>;
