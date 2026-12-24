/** The map library is large, so it is fetched on its own. */
export const importMap = () => import("./RouteMap");

/** Start the download early. If it fails, that shows once the map is needed. */
export function preloadMap(): void {
  importMap().catch(() => undefined);
}
