import { useMemo, useState } from "react";
import type { Comparison, Difference } from "../../api/types";
import { controlIcons, newLine, suggestions, type Suggestion } from "../../lib/copyCrossings";
import { useCrossings } from "../../roads/useCrossings";

/** The railroad crossings on the line that the copy will have, which of them were ticked, and the controls that get an icon. */
export function useCopyCrossings(comparison: Comparison, chosen: Difference[], key: string) {
  // `key` stands for the decisions: `chosen` is a new list each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const line = useMemo(() => newLine(comparison.route, chosen), [comparison, key]);
  const { search, find } = useCrossings(line, true);
  const missing = useMemo<Suggestion[]>(() => (Array.isArray(search) ? suggestions(search, line, comparison) : []), [search, line, comparison]);
  const controls = useMemo(() => controlIcons(line, comparison), [line, comparison]);
  // By place, so a tick stays when another part of the line changes.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());

  return {
    search,
    find,
    length_m: line.length_m,
    missing,
    ticked,
    toggle: (id: string) => setTicked((now) => new Set(now.has(id) ? [...now].filter((x) => x !== id) : [...now, id])),
    tickAll: () => setTicked((now) => new Set([...now, ...missing.map((c) => c.id)])),
    controls,
    chosen: missing.filter((c) => ticked.has(c.id)),
  };
}

export type CopyCrossings = ReturnType<typeof useCopyCrossings>;
