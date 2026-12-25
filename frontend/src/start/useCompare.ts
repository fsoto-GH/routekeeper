import { useCallback, useEffect, useRef, useState } from "react";
import { compare } from "../api/client";
import { ApiError, isAbort, messageOf } from "../api/errors";
import type { Comparison, RideSource } from "../api/types";

/** Runs one comparison at a time. It can take a minute, so it can be cancelled. */
export function useCompare(onCompared: (c: Comparison) => void, onSignedOut: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const start = useCallback(
    async (routeId: string, ride: RideSource) => {
      const { signal } = (request.current = new AbortController());
      setBusy(true);
      setError(null);
      try {
        const result = await compare(routeId, ride, signal);
        if (signal.aborted) return;
        setBusy(false);
        onCompared(result);
      } catch (e) {
        if (signal.aborted || isAbort(e)) return;
        setBusy(false);
        setError(messageOf(e));
        if (e instanceof ApiError && e.status === 401) onSignedOut(); // offer to connect again
      }
    },
    [onCompared, onSignedOut],
  );

  const cancel = useCallback(() => {
    request.current?.abort();
    setBusy(false);
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { busy, error, start, cancel, clearError };
}
