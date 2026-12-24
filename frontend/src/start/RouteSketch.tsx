import type { RouteSummary } from "../api/types";
import { sketchLine } from "../lib/geo";

const WIDTH = 436;
const HEIGHT = 232;

/** The shape of the route, without a background map. */
export function RouteSketch({ route }: { route: RouteSummary }) {
  const sketch = sketchLine(route.track, WIDTH, HEIGHT, 20);
  if (!sketch) return null;
  return (
    <svg className="rk-sketch" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Shape of ${route.name}`}>
      <path d={sketch.path} />
      {route.controls.map((c, i) => {
        const [x, y] = sketch.place([c.lat, c.lon]);
        return <rect key={i} x={x - 4} y={y - 4} width={8} height={8} />;
      })}
    </svg>
  );
}
