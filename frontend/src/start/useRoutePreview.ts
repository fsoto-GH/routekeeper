import { useCallback, useEffect, useState } from "react";
import { getRoute } from "../api/client";
import { isAbort, messageOf } from "../api/errors";
import type { RouteSummary } from "../api/types";

export type RoutePreview =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; route: RouteSummary }
  | { status: "error"; message: string };

const TYPING_PAUSE_MS = 500;

/** Looks up a route once typing stops. Only the latest request counts. */
export function useRoutePreview(id: string | null): RoutePreview & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ id: string; attempt: number; preview: RoutePreview } | null>(null);

  useEffect(() => {
    if (!id) return;
    const request = new AbortController();
    const timer = setTimeout(
      () => {
        getRoute(id, request.signal).then(
          (route) => {
            if (!request.signal.aborted) setAnswer({ id, attempt, preview: { status: "ready", route } });
          },
          (e: unknown) => {
            if (request.signal.aborted || isAbort(e)) return;
            setAnswer({ id, attempt, preview: { status: "error", message: messageOf(e) } });
          },
        );
      },
      attempt ? 0 : TYPING_PAUSE_MS,
    );
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  if (!id) return { status: "idle", retry };
  const current = answer?.id === id && answer.attempt === attempt ? answer.preview : { status: "loading" as const };
  return { ...current, retry };
}
