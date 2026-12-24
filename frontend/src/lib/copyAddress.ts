/** The page about a copy has its own address, so it can be kept as a bookmark or sent to someone. */
export interface CopyRef {
  id: string;
  /** Only for a copy that does not say itself which route it was made from. */
  original: string | null;
}

const idIn = (text: string | null) => (text && /^\d{1,12}$/.test(text) ? text : null);

export function copyInAddress(search = window.location.search): CopyRef | null {
  const query = new URLSearchParams(search);
  const id = idIn(query.get("changes"));
  return id ? { id, original: idIn(query.get("original")) } : null;
}

export const addressOf = ({ id, original }: CopyRef) => `/?changes=${id}${original ? `&original=${original}` : ""}`;
