import { useMemo, useState } from "react";
import type { Comparison, Difference } from "../../api/types";
import { newLine, suggestions, type Suggestion } from "../../lib/copyCrossings";
import { useCrossings } from "../../roads/useCrossings";

/** The railroad crossings on the line that the copy will have, and which of them were ticked. */
export function useCopyCrossings(comparison: Comparison, chosen: Difference[], key: string) {
  // `key` stands for the decisions: `chosen` is a new list each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const line = useMemo(() => newLine(comparison.route, chosen), [comparison, key]);
  const { search, find } = useCrossings(line);
  const missing = useMemo<Suggestion[]>(() => (Array.isArray(search) ? suggestions(search, line, comparison) : []), [search, line, comparison]);
  const [ticks, setTicks] = useState<{ key: string; ids: ReadonlySet<string> }>({ key, ids: new Set() });
  // Another line has other crossings.
  const ticked = ticks.key === key ? ticks.ids : new Set<string>();
  const put = (ids: Iterable<string>) => setTicks({ key, ids: new Set(ids) });

  return {
    search,
    find,
    length_m: line.length_m,
    missing,
    ticked,
    toggle: (id: string) => put(ticked.has(id) ? [...ticked].filter((x) => x !== id) : [...ticked, id]),
    tickAll: () => put(missing.map((c) => c.id)),
    chosen: missing.filter((c) => ticked.has(c.id)),
  };
}

export type CopyCrossings = ReturnType<typeof useCopyCrossings>;
