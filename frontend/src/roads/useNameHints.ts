import { useEffect, useState } from "react";
import type { CueNote, RouteSummary } from "../api/types";
import { needsName } from "../lib/checks";

/** What the map calls the roads of the turns that have no name yet, by distance. */
export function useNameHints(copy: RouteSummary, cues: CueNote[]): Readonly<Record<number, string>> {
  const [hints, setHints] = useState<Readonly<Record<number, string>>>({});
  useEffect(() => {
    let gone = false;
    setHints({});
    const nameless = cues.filter((c) => needsName(c) && c.type !== "Generic");
    for (const { at_m } of nameless) {
      import("./lookup")
        .then(({ roadAfterTurn }) => roadAfterTurn(copy, at_m))
        .then(
          (name) => !gone && name && setHints((h) => ({ ...h, [at_m]: name })),
          () => undefined, // only a help, so nothing is said when it is missing
        );
    }
    return () => {
      gone = true;
    };
  }, [copy, cues]);
  return hints;
}
