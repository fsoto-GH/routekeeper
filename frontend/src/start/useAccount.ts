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
  /** The search these rides answer. */
  name: string;
}

const SEARCH_WAIT_MS = 350;
const NO_RIDES: RideListState = { rides: [], nextPage: 1, loading: false, message: null, name: "" };

/** The RideWithGPS connection and the rides it gives. */
export function useAccount() {
  const [account, setAccount] = useState<Account>({ status: "checking" });
  const [list, setList] = useState<RideListState>(NO_RIDES);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const typing = useRef<number | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  const loadRides = useCallback((page: number, name = "") => {
    window.clearTimeout(typing.current);
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    setList((l) => ({ ...l, loading: true, message: null }));
    getRides(page, name, signal).then(
      (found) => {
        if (signal.aborted) return;
        setList((l) => {
          const before = page > 1 ? l.rides : []; // a first page is a new list
          const known = new Set(before.map((r) => r.id));
          const rides = [...before, ...found.rides.filter((r) => !known.has(r.id))];
          return { rides, nextPage: found.next_page, loading: false, message: null, name };
        });
      },
      (e: unknown) => {
        if (signal.aborted || isAbort(e)) return;
        if (e instanceof ApiError && e.status === 401) {
          setList(NO_RIDES);
          setNotice(e.message);
          setAccount((a) => (a.status === "known" ? { ...a, connected: false } : a));
        } else {
          setList((l) => ({ ...l, ...(page === 1 && { rides: [], nextPage: 1, name }), loading: false, message: messageOf(e) }));
        }
      },
    );
  }, []);

  /** Look for rides by name, once the typing pauses or at once. */
  const search = useCallback(
    (text: string, now = false) => {
      setQuery(text);
      window.clearTimeout(typing.current);
      typing.current = window.setTimeout(() => loadRides(1, text.trim()), now ? 0 : SEARCH_WAIT_MS);
    },
    [loadRides],
  );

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
          setQuery("");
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
    return () => {
      window.clearTimeout(typing.current);
      request.current?.abort();
    };
  }, [check]);

  const disconnect = useCallback(async () => {
    try {
      await logout();
    } catch (e) {
      setNotice(messageOf(e));
      return;
    }
    window.clearTimeout(typing.current);
    request.current?.abort();
    setNotice(null);
    setList(NO_RIDES);
    setAccount((a) => (a.status === "known" ? { ...a, connected: false, name: null } : a));
  }, []);

  return { account, list, query, notice, check, loadRides, search, disconnect };
}
