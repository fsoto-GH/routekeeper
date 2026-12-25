import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { GUIDE, INTRO, sectionOf, SECTIONS, type Section, type SectionId } from "./content";
import { parseBlocks, parseInline, plainText } from "./markdown";
import { guideAddress, guideIn } from "./useGuide";
import "../components/dialog.css";
import "./guide.css";

const SEARCHABLE = GUIDE.flatMap((c) =>
  c.sections.map((s) => ({ s, text: [c.title, s.title, s.summary, s.keywords ?? "", plainText(s.body)].join(" ").toLowerCase() })),
);
const wordsIn = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
const search = (words: string[]) => SEARCHABLE.filter(({ text }) => words.every((w) => text.includes(w))).map(({ s }) => s);

interface Props {
  section: SectionId | null;
  onGo: (section: SectionId | null) => void;
  onClose: () => void;
}

/** The guide, over whatever is on the screen. Nothing there is lost. */
export function Guide({ section, onGo, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const words = useMemo(() => wordsIn(query), [query]);
  const open = words.length ? null : sectionOf(section);
  const at = open ? SECTIONS.indexOf(open) : -1;

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);
  // A new page starts at its top, and a screen reader starts at its title.
  useEffect(() => {
    if (words.length) return;
    page.current?.scrollTo?.({ top: 0 });
    page.current?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
  }, [section, words.length]);

  const go = (id: SectionId | null) => {
    setQuery("");
    onGo(id);
  };
  /** Links in the text stay in the guide, without another step in the history. */
  const follow = (e: MouseEvent) => {
    const href = (e.target as Element).closest("a")?.getAttribute("href");
    if (!href?.startsWith("#guide") || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go(guideIn(href).section);
  };

  return (
    <dialog
      ref={dialog}
      className="rk-dialog rk-guide"
      aria-labelledby="guide-title"
      onClose={() => !dialog.current?.open && onClose()}
    >
      <div className="rk-guide__top">
        <h2 id="guide-title">Guide</h2>
        <input type="search" aria-label="Search the guide" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="rk-btn" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <nav className="rk-guide__topics" aria-label="Topics">
        <button type="button" aria-current={!open && !words.length ? "page" : undefined} onClick={() => go(null)}>Overview</button>
        {GUIDE.map((c) => (
          <div key={c.title}>
            <h3>{c.title}</h3>
            {c.sections.map((s) => (
              <button key={s.id} type="button" aria-current={open === s ? "page" : undefined} onClick={() => go(s.id)}>{s.title}</button>
            ))}
          </div>
        ))}
      </nav>
      <div ref={page} className="rk-guide__page" onClick={follow}>
        {words.length > 0 ? (
          <Results found={search(words)} onGo={go} />
        ) : open ? (
          <article>
            <button type="button" className="rk-link rk-narrow" onClick={() => go(null)}>All topics</button>
            <h3 tabIndex={-1}>{open.title}</h3>
            <p className="rk-dim">{open.summary}</p>
            <Body source={open.body} />
            <div className="rk-guide__next">
              {at > 0 && <button type="button" className="rk-btn" onClick={() => go(SECTIONS[at - 1].id)}>Previous: {SECTIONS[at - 1].title}</button>}
              {at < SECTIONS.length - 1 && <button type="button" className="rk-btn" onClick={() => go(SECTIONS[at + 1].id)}>Next: {SECTIONS[at + 1].title}</button>}
            </div>
          </article>
        ) : (
          <article>
            <h3 tabIndex={-1}>Overview</h3>
            <p>{INTRO}</p>
            {GUIDE.map((c) => (
              <section key={c.title}>
                <h4>{c.title}</h4>
                <List sections={c.sections} onGo={go} />
              </section>
            ))}
          </article>
        )}
      </div>
    </dialog>
  );
}

function Results({ found, onGo }: { found: Section[]; onGo: (id: SectionId) => void }) {
  return (
    <article>
      <p role="status" className="rk-dim">{found.length ? `${found.length} topic${found.length === 1 ? "" : "s"} found` : "Nothing found. Try another word."}</p>
      <List sections={found} onGo={onGo} />
    </article>
  );
}

const List = ({ sections, onGo }: { sections: Section[]; onGo: (id: SectionId) => void }) => (
  <ul className="rk-guide__list">
    {sections.map((s) => (
      <li key={s.id}>
        <button type="button" onClick={() => onGo(s.id)}>
          <strong>{s.title}</strong>
          <span>{s.summary}</span>
        </button>
      </li>
    ))}
  </ul>
);

function Body({ source }: { source: string }) {
  return parseBlocks(source).map((b, i) => {
    if (b.kind === "heading") return <h4 key={i}>{b.text}</h4>;
    if (b.kind === "paragraph") return <p key={i}><Text source={b.text} /></p>;
    const items = "items" in b && b.items.map((item, k) => <li key={k}><Text source={item} /></li>);
    return b.kind === "steps" ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
  });
}

const Text = ({ source }: { source: string }) =>
  parseInline(source).map((t, i) => {
    if (t.kind === "bold") return <strong key={i}>{t.text}</strong>;
    if (t.kind !== "link") return t.text;
    if (t.href.startsWith("https://")) return <a key={i} href={t.href} target="_blank" rel="noopener">{t.text}</a>;
    return <a key={i} href={guideAddress(guideIn(t.href).section)}>{t.text}</a>;
  });
