/** The map's file could not be fetched, or did not start. */
export class MapNotLoaded extends Error {}

/** The map library is large, so it is fetched on its own. */
export const importMap = () =>
  import("./RouteMap").catch((cause: unknown) => {
    console.error("The map file did not load:", cause);
    throw new MapNotLoaded();
  });
