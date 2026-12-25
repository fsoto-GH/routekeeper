/** The little Markdown of the guide. No nesting, and nothing from outside goes through it. */
export type Inline = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; href: string };
export type Block = { kind: "heading" | "paragraph"; text: string } | { kind: "bullets" | "steps"; items: string[] };

const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > last) out.push({ kind: "text", text: source.slice(last, match.index) });
    out.push(match[1] !== undefined ? { kind: "bold", text: match[1] } : { kind: "link", text: match[2], href: match[3] });
    last = match.index + match[0].length;
  }
  if (last < source.length) out.push({ kind: "text", text: source.slice(last) });
  return out;
}

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  for (const line of source.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [, marker, text] = /^(#### |- |\d+\. )?(.*)$/.exec(line)!;
    if (!marker || marker === "#### ") {
      blocks.push({ kind: marker ? "heading" : "paragraph", text });
      continue;
    }
    const kind = marker === "- " ? "bullets" : "steps";
    const last = blocks[blocks.length - 1];
    if (last?.kind === kind) (last as { items: string[] }).items.push(text);
    else blocks.push({ kind, items: [text] });
  }
  return blocks;
}

export const plainText = (source: string) =>
  parseBlocks(source)
    .flatMap((b) => ("items" in b ? b.items : [b.text]))
    .map((text) => parseInline(text).map((i) => i.text).join(""))
    .join(" ");
