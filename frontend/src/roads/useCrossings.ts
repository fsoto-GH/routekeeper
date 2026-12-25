import { useEffect, useRef, useState } from "react";
import type { RouteSummary } from "../api/types";
import type { Crossing } from "./crossings";

export type CrossingSearch = "idle" | "busy" | "failed" | Crossing[];

/**
 * Looks along the whole route, so only when the visitor asks: it reads a lot of the map.
 * With `follow` it looks again by itself when the line changes, and then most of the map is here already.
 */
export function useCrossings(route: Pick<RouteSummary, "track" | "length_m">, follow = false): { search: CrossingSearch; find: () => void } {
  const [search, setSearch] = useState<CrossingSearch>("idle");
  const turn = useRef(0);
  const asked = useRef(false);
  const { track, length_m } = route;

  const find = () => {
    const mine = ++turn.current;
    asked.current = true;
    setSearch("busy");
    import("./lookup")
      .then(({ crossingsOn }) => crossingsOn({ track, length_m }))
      .then(
        (found) => mine === turn.current && setSearch(found),
        () => mine === turn.current && setSearch("failed"),
      );
  };

  // Reading the copy again gives the same line, unless that was edited.
  const line = `${length_m}:${track.length}`;
  useEffect(() => {
    turn.current++; // an answer about the old line comes too late
    if (follow && asked.current) find();
    else setSearch("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, follow]);

  return { search, find };
}
