function parse(date: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** The page is in English, so month names are too. */
function englishLocale(): string {
  return navigator.language?.startsWith("en") ? navigator.language : "en-US";
}

/** "April 11, 2026" from "2026-04-11"; null when there is no date. */
export function longDate(date: string | null, locale = englishLocale()): string | null {
  return parse(date)?.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" }) ?? null;
}

/** "April 11", with the year only when it is not this year. */
export function rideDay(date: string | null, now = new Date(), locale = englishLocale()): string | null {
  const day = parse(date);
  if (!day) return null;
  if (day.getFullYear() !== now.getFullYear()) return longDate(date, locale);
  return day.toLocaleDateString(locale, { month: "long", day: "numeric" });
}
