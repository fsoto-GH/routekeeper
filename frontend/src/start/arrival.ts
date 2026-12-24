/** Signing in leaves the page, so the typed route waits in this tab's storage. */
const ROUTE_KEY = "routekeeper.route";

export interface Arrival {
  routeText: string;
  signInFailed: boolean;
}

export function rememberRoute(text: string): void {
  try {
    sessionStorage.setItem(ROUTE_KEY, text);
  } catch {
    // The route has to be typed again, nothing worse.
  }
}

function takeRoute(): string {
  try {
    return sessionStorage.getItem(ROUTE_KEY) ?? "";
  } catch {
    return "";
  }
}

let taken: Arrival | null = null;

/** What the page was opened with. Clears it, so that a reload starts clean. */
export function takeArrival(): Arrival {
  if (taken) return taken; // React may ask twice in development
  const url = new URL(window.location.href);
  taken = { routeText: takeRoute(), signInFailed: url.searchParams.get("signin") === "failed" };
  if (url.searchParams.has("signin")) {
    url.searchParams.delete("signin");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }
  try {
    sessionStorage.removeItem(ROUTE_KEY);
  } catch {
    // Nothing was stored.
  }
  return taken;
}
