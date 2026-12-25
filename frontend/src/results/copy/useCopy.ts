import { useCallback, useEffect, useRef, useState } from "react";
import { createCopy, getSession } from "../../api/client";
import { ApiError, isAbort, messageOf } from "../../api/errors";
import type { Comparison, Copy, Difference, Visibility } from "../../api/types";
import { copyRequest, defaultCopyName, newAttempt } from "../../lib/copyRequest";
import { useCopyCrossings } from "./useCopyCrossings";

/** What the dialog shows before a copy is made. */
export type CopyStep =
  | { at: "checking" }
  | { at: "unreachable"; message: string }
  | { at: "unavailable" }
  | { at: "connect"; notice: string | null }
  | { at: "form"; account: string | null };

export interface CopyProblem {
  /** `uncertain`: no answer came, so the copy may exist. `changed`: the comparison is out of date. */
  kind: "uncertain" | "changed" | "refused";
  message: string;
}

const MAYBE_MADE =
  "No answer came back, so the copy may have been made. Look at your routes on RideWithGPS before you try again.";

function problemOf(error: unknown): CopyProblem {
  if (!(error instanceof ApiError)) return { kind: "uncertain", message: MAYBE_MADE };
  if (error.status === 409) return { kind: "changed", message: messageOf(error) };
  // Our own sentence for when it is not known. It stays until the next try, which makes another copy.
  if (error.explained && [500, 504].includes(error.status)) return { kind: "uncertain", message: error.message };
  const refused = error.explained || (error.status >= 300 && error.status < 500);
  return refused ? { kind: "refused", message: messageOf(error) } : { kind: "uncertain", message: MAYBE_MADE };
}

/** Identifies a set of decisions, to notice when they change after a copy was made. */
const keyOf = (chosen: Difference[]) => chosen.map((d) => `${d.n}:${d.ride_line.length}:${d.on_roads ?? false}`).join(",");

/** Everything about making the edited copy. Lives with the results, so closing the dialog loses nothing. */
export function useCopy(comparison: Comparison, chosen: Difference[], onMade: (copy: Copy) => void) {
  const { route } = comparison;
  const key = keyOf(chosen);
  const crossings = useCopyCrossings(comparison, chosen, key);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<CopyStep>({ at: "checking" });
  const [name, setName] = useState(() => defaultCopyName(route.name));
  const [visibility, setVisibility] = useState<Visibility>("public"); // a pre-ride update is for the riders
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyProblem | null>(null);
  const [made, setMade] = useState<{ copy: Copy; key: string } | null>(null);
  const sending = useRef(false);
  /** Kept while it is not known whether a copy was made, so that trying again finds that copy. */
  const attempt = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);

  /** `quiet` keeps what is on screen until the visitor turns out to be signed in. */
  const check = useCallback((quiet = false) => {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    if (!quiet) setStep({ at: "checking" });
    getSession(signal).then(
      (session) => {
        if (signal.aborted) return;
        if (session.connected) setStep({ at: "form", account: session.name });
        else if (!quiet) setStep(session.can_connect ? { at: "connect", notice: null } : { at: "unavailable" });
      },
      (e: unknown) => {
        if (!signal.aborted && !isAbort(e) && !quiet) setStep({ at: "unreachable", message: messageOf(e) });
      },
    );
  }, []);

  useEffect(() => () => request.current?.abort(), []);

  // Signing in happens in another tab, so look again when the visitor comes back. After an
  // expired sign-in the server may still see a session, so then only once the link was used.
  const [awaited, setAwaited] = useState(false);
  const waiting = open && step.at === "connect" && (awaited || step.notice === null);
  useEffect(() => {
    if (!waiting) return;
    const back = () => {
      if (document.visibilityState === "visible") check(true);
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [waiting, check]);

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const start = () => {
    setProblem((p) => (p?.kind === "refused" ? null : p));
    setAwaited(false);
    setOpen(true);
    check();
  };

  const submit = async () => {
    if (sending.current || !route.id) return; // a second click must not make a second route
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const copy = await createCopy(copyRequest(route.id, route, name, chosen, (attempt.current ??= newAttempt()), visibility, crossings.chosen, crossings.controls));
      attempt.current = null;
      setMade({ copy, key });
      setOpen(false);
      onMade(copy);
    } catch (e) {
      const found = problemOf(e);
      // The same try would get the same answer, so when there was one, the next is a new try.
      if (found.kind !== "uncertain" || (e instanceof ApiError && e.explained)) attempt.current = null;
      if (e instanceof ApiError && e.status === 401) {
        setAwaited(false);
        setStep({ at: "connect", notice: e.message });
      } else {
        setProblem(found);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return {
    open, step, name, visibility, busy, problem, crossings,
    copy: made?.copy ?? null,
    /** The copy was made from other decisions than the ones now. */
    outdated: made !== null && made.key !== key,
    canCopy: route.id !== null,
    start,
    submit,
    setName,
    setVisibility,
    checkAgain: () => check(),
    signingIn: () => setAwaited(true),
    close: () => {
      request.current?.abort();
      setOpen(false);
    },
  };
}

export type CopyState = ReturnType<typeof useCopy>;
