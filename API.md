# Web API

The backend is stateless: no database, no accounts, no stored rides. All distances are metres. Points are `[lat, lon]`.

Errors are always `{"detail": "a sentence for the user"}` with a 4xx/5xx status. 429, and 503 when the server is busy, also carry `Retry-After` (seconds).

| Request | Answer |
|---|---|
| `GET /api/session` | `{"can_connect": bool, "connected": bool, "name": string \| null}` |
| `GET /api/rwgps/login` | Redirects to RideWithGPS, which returns to `/`. A failed sign-in returns to `/?signin=failed`. |
| `POST /api/rwgps/logout` | 204 |
| `GET /api/routes/{id}` | `RouteSummary`. Works without signing in for public routes. |
| `GET /api/rides?page=1` | `{"rides": Ride[], "next_page": number \| null}`. 401 when not signed in. |
| `POST /api/compare` | `Comparison`. Multipart form: `route` (id or link), and either `trip` (ride id) or up to 5 `files` (.gpx, .fit; 15 MB each, 30 MB together). |

```ts
type LatLon = [number, number];

interface Control { name: string; label: string; lat: number; lon: number; at_m: number }
// name is short ("Control 2"), label is the organizer's full text

interface RouteSummary {
  id: string | null; name: string; url: string | null;
  length_m: number; loop: boolean; track: LatLon[]; controls: Control[];
}

interface Ride { id: string; name: string; date: string | null; length_m: number }  // date: YYYY-MM-DD, local to the ride

interface Difference {
  n: number;                 // 1-based, in route order
  kind: 'detour' | 'skip' | 'spur' | 'controle' | 'gap';
  from_m: number; to_m: number;
  route_m: number;           // length of the route section
  ride_m: number;            // length ridden instead (0 for a gap)
  max_sep_m: number;
  crosses_start: boolean;    // runs through the start/finish of a loop
  incomplete: boolean;       // some ride data is missing along it
  route_line: LatLon[];      // the route section; may be empty or a single point for a spur
  ride_line: LatLon[];       // in the route's direction; empty for a gap
  near: { name: string; offset_m: number };  // nearest control, Start or Finish; negative = before it
}

interface Comparison {
  route: RouteSummary;
  ride: { name: string | null; date: string | null; length_m: number; lines: LatLon[][] };
  direction: 'forward' | 'reverse';
  start_m: number | null;    // where on the route the ride began
  coverage_pct: number;
  differences: Difference[];
}
```

What the kinds mean for the page:

| Kind | Meaning | Section | Starts as |
|---|---|---|---|
| `detour` | rode another way | Possible route changes | undecided |
| `skip` | a piece of the route was not ridden, with almost no riding instead | Possible route changes | undecided |
| `spur` | left and came back to the same place | Other differences | keep the route |
| `controle` | a stop at a control | Other differences | keep the route |
| `gap` | no ride data there | Other differences | no choice |
