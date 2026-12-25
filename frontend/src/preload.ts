/**
 * Fetches the files that are kept out of the first download, soon after the page opens.
 * Each build renames them and removes the old ones, so a page that is still open when
 * routekeeper is updated could not get them any more.
 * A failure shows once the file is needed.
 */
export function preloadParts(): Promise<unknown> {
  return Promise.allSettled([import("./map/RouteMap"), import("./roads/lookup")]);
}
