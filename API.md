# Web API

The backend is stateless: no database, no accounts, no stored rides. All distances are metres. Points are `[lat, lon]`.

Errors are always `{"detail": "a sentence for the user"}` with a 4xx/5xx status. 429, and 503 when the server is busy, also carry `Retry-After` (seconds).

| Request | Answer |
|---|---|
| `GET /api/session` | `{"can_connect": bool, "connected": bool, "name": string \| null}` |
| `GET /api/rwgps/login` | Redirects to RideWithGPS, which returns to `/`. A failed sign-in returns to `/?signin=failed`. |
| `GET /api/rwgps/login?tab=1` | The same, for a sign-in opened in a new tab so that a comparison is not lost. Returns to `/?signin=done`, or `/?signin=failed`. |
| `POST /api/rwgps/logout` | 204 |
| `GET /api/routes/{id}` | `RouteSummary`. Works without signing in for public routes. |
| `GET /api/rides?page=1&name=text` | `name` is optional and matches part of a ride's name. `{"rides": Ride[], "next_page": number \| null}`. 401 when not signed in. |
| `POST /api/compare` | `Comparison`. Multipart form: `route` (id or link), and either `trip` (ride id) or up to 5 `files` (.gpx, .fit; 15 MB each, 30 MB together). |
| `GET /api/changes/{copy id}?original=id` | `Changes`. `original` (id or link) is only needed when the copy's description does not name it; ours do. 422 when no original is known, or when the routes have too little in common. |
| `POST /api/cues` | `{"changes": Changes \| null}`. JSON body `CuesRequest`. Changes cues of a copy on RideWithGPS; `null` means saved, but it could not be read again. Only for a route whose description says that it is a copy made here (422 otherwise). The copy is read first and all its cues are sent back, so other edits stay. 409 when one of the cues is not the same any more; then nothing is saved. 401 when not signed in, 504 when no answer came, so it may or may not be saved. |
| `POST /api/copy` | `Copy`. JSON body `CopyRequest`. Makes a new route on the visitor's RideWithGPS account. 401 when not signed in, 409 when the route has changed since the comparison. Takes 5 to 60 s. |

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
  repeat: boolean;           // skip only: the ride did go along this stretch, but the route goes over it more times
  from_m: number; to_m: number;
  route_m: number;           // length of the route section
  ride_m: number;            // length ridden instead (0 for a gap)
  max_sep_m: number;
  crosses_start: boolean;    // runs through the start/finish of a loop
  incomplete: boolean;       // some ride data is missing along it
  route_line: LatLon[];      // the route section; may be empty or a single point for a spur
  ride_line: LatLon[];       // in the route's direction; empty for a gap
  side_trips: { cuts: [number, number][]; at_m: number; length_m: number; turned_back: boolean }[];  // stops and wrong turns, in a detour. turned_back: out and back along the same road and not to a control, so the page leaves it out at first. To leave one out, drop the ride_line points between the two indices of each cut; the line gets length_m shorter
  near: { name: string; offset_m: number };  // nearest control, Start or Finish; negative = before it. A control without a name is "Control"
}

interface Comparison {
  route: RouteSummary;
  cues: { text: string; type: string; at_m: number }[];                // the route's cue sheet
  icons: { text: string; type: string; lat: number; lon: number }[];   // its points of interest, which RideWithGPS shows on its map
  ride: { name: string | null; date: string | null; length_m: number; lines: LatLon[][] };
  direction: 'forward' | 'reverse';
  start_m: number | null;    // where on the route the ride began
  coverage_pct: number;
  differences: Difference[];
}
```

```ts
interface CopyRequest {
  route: string;             // route id
  length_m: number;          // Comparison.route.length_m, to notice a route that changed meanwhile
  name: string;              // 1 to 128 characters
  private?: boolean;         // default false: public
  attempt: string;           // 32 hex digits, new for each try. The same request again gets the first outcome (kept 15 minutes), not a second route
  changes: {               // the chosen differences
    from_m: number; to_m: number;  // from the Comparison; the page moves them up to 20 m so that a line on the roads joins at the corner
    ride_line: LatLon[];   // as it came, or put on the roads of the map by the page
    on_roads?: boolean;    // it was put on the roads, so no wobble has to be straightened
    names?: { from_m: number; to_m: number; name: string }[];  // roads along ride_line, in haversine metres along that line from its start; below 0 and past its end on the route. Used for the cues of new turns
  }[];
  crossings?: {              // railroad crossings of the new line to warn about
    at_m: number;            // along the new line; up to 300 m off is fine
    lat: number; lon: number;  // within 60 m of the new line, 422 otherwise
    text: string;            // up to 128 characters
    cue: boolean;            // add a Danger cue
    icon: boolean;           // add a caution point of interest. For a personal account this is only possible while a copy is made
  }[];
  control_icons?: {          // controls that have a cue and no point of interest: each gets one, of the type control
    lat: number; lon: number;  // within 100 m of the new line, 422 otherwise
    text: string;            // up to 128 characters
  }[];
}

interface Copy {
  id: string; url: string; name: string; length_m: number;
  visibility: "public" | "private";  // what was asked for
  visibility_ok: boolean;    // false: RideWithGPS did not confirm it, so warn clearly
  cues_ok: boolean;          // false: the route exists but has no cues
}
```

```ts
interface Changes {          // worked out from the two routes as they are now; distances are the ones RideWithGPS shows
  copy: RouteSummary; original: RouteSummary;
  visibility: "public" | "private" | null;  // as it is now; null for the kinds in between, such as followers only
  editable: boolean;         // the copy says it was made here, so POST /api/cues takes it
  no_cues: boolean;          // the original has cues and the copy has none
  sections: {
    n: number;               // 1-based, in route order
    from_m: number; to_m: number;                    // on the copy; equal when a piece was only left out
    original_from_m: number; original_to_m: number;  // on the original; equal when a piece was only added
    line: LatLon[]; original_line: LatLon[];
    near: { name: string; offset_m: number };
  }[];
  cues: CueNote[];           // every cue of the copy
  new_cues: CueNote[];       // not on the original. Ours say "(check road name)" where the map gave no clear name, until someone adds it
  edited_cues: (CueNote & { was: string })[];  // same place, other text or type
  check_cues: CueNote[];     // unchanged cues right where a change starts or ends; they may be wrong now
  removed_cues: CueNote[];   // places and distances of these are on the original
  new_icons: { text: string; type: string; lat: number; lon: number; at_m: number }[];  // points of interest that the original does not have
  lost_controls: { text: string; lat: number; lon: number }[];  // not on the copy's cue sheet
}
interface CueNote { id: string; text: string; type: string; at_m: number; lat: number; lon: number }
// id lasts until the cue is changed or moved

interface CuesRequest {
  copy: string;              // route id
  original: string;          // as for GET /api/changes; empty when the copy names it
  attempt: string;           // as in CopyRequest
  cues: (
    | { action: 'edit'; id: string; text: string; type: string }
    | { action: 'remove'; id: string }
    | { action: 'add'; at_m: number; lat: number; lon: number; text: string; type: string }  // 409 when that place is not on the line any more
  )[];
  // type: the seven turns, Generic, Danger, Food, Control, or the type the cue already has
}
```

A difference with `crosses_start` cannot be used in a copy. The request is refused with 422.

What the kinds mean for the page:

| Kind | Meaning | Section | Starts as |
|---|---|---|---|
| `detour` | rode another way | Possible Route Changes | undecided |
| `skip` | a piece of the route was not ridden, with almost no riding instead | Possible Route Changes | undecided |
| `spur` | left and came back to the same place | Other Differences | keep the route |
| `controle` | a stop at a control | Other Differences | keep the route |
| `gap` | no ride data there | Other Differences | no choice |
