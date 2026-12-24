import { useCallback, useEffect, useRef, useState } from "react";
import { getRides, getSession, logout } from "../api/client";
import { ApiError, isAbort, messageOf } from "../api/errors";
import type { Ride, Session } from "../api/types";

export type Account = { status: "checking" } | { status: "unknown"; message: string } | ({ status: "known" } & Session);

export interface RideListState {
  rides: Ride[];
  nextPage: number | null;
  loading: boolean;
  message: string | null;
}

const NO_RIDES: RideListState = { rides: [], nextPage: 1, loading: false, message: null };

/** The RideWithGPS connection and the rides it gives. */
export function useAccount() {
  const [account, setAccount] = useState<Account>({ status: "checking" });
  const [list, setList] = useState<RideListState>(NO_RIDES);
  const [notice, setNotice] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const loadRides = useCallback((page: number) => {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    setList((l) => ({ ...l, loading: true, message: null }));
    getRides(page, signal).then(
      (found) => {
        if (signal.aborted) return;
        setList((l) => {
          const known = new Set(l.rides.map((r) => r.id));
          const rides = [...l.rides, ...found.rides.filter((r) => !known.has(r.id))];
          return { rides, nextPage: found.next_page, loading: false, message: null };
        });
      },
      (e: unknown) => {
        if (signal.aborted || isAbort(e)) return;
        if (e instanceof ApiError && e.status === 401) {
          setList(NO_RIDES);
          setNotice(e.message);
          setAccount((a) => (a.status === "known" ? { ...a, connected: false } : a));
        } else {
          setList((l) => ({ ...l, loading: false, message: messageOf(e) }));
        }
      },
    );
  }, []);

  const check = useCallback(() => {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    setAccount({ status: "checking" });
    getSession(signal).then(
      (session) => {
        if (signal.aborted) return;
        setAccount({ status: "known", ...session });
        if (session.connected) {
          setList(NO_RIDES);
          loadRides(1);
        }
      },
      (e: unknown) => {
        if (!signal.aborted && !isAbort(e)) setAccount({ status: "unknown", message: messageOf(e) });
      },
    );
  }, [loadRides]);

  useEffect(() => {
    check();
    return () => request.current?.abort();
  }, [check]);

  const disconnect = useCallback(async () => {
    try {
      await logout();
    } catch (e) {
      setNotice(messageOf(e));
      return;
    }
    request.current?.abort();
    setNotice(null);
    setList(NO_RIDES);
    setAccount((a) => (a.status === "known" ? { ...a, connected: false, name: null } : a));
  }, []);

  return { account, list, notice, check, loadRides, disconnect };
}
