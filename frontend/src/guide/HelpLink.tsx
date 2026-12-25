import { sectionOf, type SectionId } from "./content";
import { guideAddress } from "./useGuide";
import "./guide.css";

/** A small "?" that opens the guide at a section. */
export function HelpLink({ to }: { to: SectionId }) {
  const title = sectionOf(to)?.title;
  return <a className="rk-help" href={guideAddress(to)} aria-label={`Guide: ${title}`} title={`Guide: ${title}`}>?</a>;
}
