import { useCallback, useEffect, useState } from "react";
import { getChanges } from "../api/client";
import { ApiError, isAbort, messageOf } from "../api/errors";
import type { Changes } from "../api/types";
import type { CopyRef } from "../lib/copyAddress";
import { addRecentRoute } from "../lib/recentRoutes";

interface Problem {
  message: string;
  /** Another original could solve it. */
  askOriginal: boolean;
  /** It may be a private route that this visitor can only see when connected. */
  maySignIn: boolean;
}

/** Reads a copy and its original. What was read stays while it is read again. */
export function useChanges({ id, original }: CopyRef) {
  const [attempt, setAttempt] = useState(0);
  const [changes, setChanges] = useState<Changes | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const request = new AbortController();
    setBusy(true);
    setProblem(null);
    getChanges(id, original, request.signal).then(
      (found) => {
        if (request.signal.aborted) return;
        addRecentRoute(found.copy, "copies");
        setChanges(found);
        setBusy(false);
      },
      (e: unknown) => {
        if (request.signal.aborted || isAbort(e)) return;
        const status = e instanceof ApiError ? e.status : 0;
        setProblem({ message: messageOf(e), askOriginal: status === 422, maySignIn: [401, 403, 404].includes(status) });
        setBusy(false);
      },
    );
    return () => request.abort();
  }, [id, original, attempt]);

  return { changes, problem, busy, again: useCallback(() => setAttempt((n) => n + 1), []), replace: setChanges };
}
