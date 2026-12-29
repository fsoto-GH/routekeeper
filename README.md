# routekeeper

routekeeper compares a RideWithGPS route with a ride and shows where the rider left the route. It is meant for RUSA organizers updating a brevet route after a pre-ride.

It never changes the original route. RUSA approves brevet routes, so organizers edit a copy. After comparing, routekeeper can make that copy as a new route on your own RideWithGPS account.

## Run it

Once, from `backend/`:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

and from `frontend/`: `npm install`.

To use it, build the page once with `npm run build` in `frontend/`, start the backend below and open http://localhost:8000. Build again after changing the page.

To work on the page itself, run both, each in its own terminal:

```powershell
# backend/
.venv\Scripts\python -m uvicorn routekeeper.web.app:create_app --factory --port 8000 --env-file ..\.env
# frontend/   then open http://localhost:5173
npm run dev
```

On Windows, leave out uvicorn's `--reload`: it prevents the comparison process from starting.

Public routes and uploaded files work with no settings at all (leave out `--env-file`). To read your own rides and private routes, copy `.env.example` to `.env` and use one of these:

- **Personal token, on your own computer only:** set `ROUTEKEEPER_LOCAL=1`, `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN`.
- **Sign in with RideWithGPS, as visitors would:** set the client id, client secret and `SESSION_SECRET`.

## Access and limits

- There are no routekeeper accounts, and the server stores nothing about a visitor, route or ride. The browser remembers the units, the last five routes compared and the last five copies looked at (number, name and length), and cue changes that were not saved yet, for the last ten copies.
- Anyone can compare a public route with an uploaded file. Private routes and RideWithGPS rides need the visitor to connect RideWithGPS.
- The RideWithGPS token stays in the visitor's browser, in an encrypted cookie that page scripts cannot read. Disconnecting also revokes it.
- Each address gets 10 comparisons per 10 minutes and 60 other requests per minute. The server runs 2 comparisons at a time (`COMPARE_AT_ONCE`), with up to 4 waiting. One can need 300 MB for a ride of several days, so on Render's 512 MB it is 1.
- Each comparison runs in its own process. It is stopped after 2 minutes, or when the visitor leaves.
- Each address can make 10 copies per hour.
- Uploads are limited to 5 files, 15 MB each and 30 MB together.
- A ride can have 500,000 GPS points, and 100,000 after stops and extra points are taken out (about 2,500 km). The server log says which of the two refused a ride ("Ride refused: ...").
- The limits are kept in memory, so run one server process.
- Without sign-in, public routes are read from `ridewithgps.com/routes/<id>.json`, the address the website itself uses. It is not part of their documented API.

## The edited copy

- A comparison and its decisions are kept in memory until another one is made: "New comparison" and the browser's Back only leave it. Closing or reloading the page ends it, with a warning once something is decided.
- The original is only read. The copy is a new route with your chosen sections, the original's stops, and the cues that still apply.
- The copy is public unless you pick "Private" when you create it. RideWithGPS gives every upload your account's default visibility first, so for a few seconds a private copy can be visible. If the choice could not be set, the page says so. routekeeper never changes it again later.
- Your line is put on the roads of the background map where one road clearly fits (within 18 m and in the same direction). It stays on the GPS line where the map has no road, and where two roads fit, such as a road and the bike path beside it; the page says so. "Follow the roads on the map" turns this off for a difference, and the GPS line then only has wobble up to 5 m straightened.
- New turns get road names from the same map data (OpenStreetMap, through OpenFreeMap). They can be missing or spelled differently from the signs, so check them. Turns without a clear name say "(check road name)".
- Each build renames the page's files and removes the old ones. The map and the road lookup are separate files, so the page fetches both right after it opens (`frontend/src/preload.ts`). Otherwise a page that is open during an update would ask for files that are gone.
- The roads are looked up by the browser (`frontend/src/roads/`), from the same tiles the map is drawn with. When that fails or takes over 20 seconds, the GPS line is used.
- Before you create the copy, "Find railroad crossings" beside the map looks along the new line. Each one can be looked at on the map, and each one you tick gets what it is missing: a cue (on the cue sheet) and a caution point of interest (the icon on RideWithGPS's own map). A personal account can only add those icons while a route is created, so afterwards only cues can be added or removed here. The page of the copy lists the new icons and marks them on its map. Within 160 m of a control no icon is offered, because RideWithGPS spaces such points and could drop the control from the cue sheet. Adding the icons is tested only against a stand-in.
- A control that has a cue but no icon on RideWithGPS's map gets one of the type Control in the copy, and the window where you create the copy names it. It gets none when a control icon is within 500 m or any other icon within 160 m (`controlIcons` in `frontend/src/lib/copyCrossings.ts`). Like the railroad icons, this is only possible while the copy is created, except for organization accounts, whose API can attach points of interest later. It is tested only against a stand-in.
- A stop on the way (up to 1.5 km, coming back to where it began) can be left out of a change. The page offers this where it finds one.
- Three or more turns close together get one cue, and a place where the line goes back the way it came gets "Turn around". A new turn gets no cue only when a cue of the original already covers it: the same way, within 25 m, or within 60 m when it names the same road.
- If RideWithGPS does not take the cues of a new copy, they are sent up to three times. The page says so when that did not help.
- The link of a stop is put in its description, because the upload has no other place for it. When you are signed in, RideWithGPS sends the address of its own record instead of that link, so then the link is left out.
- After the copy is made, a page shows what changed and what to check, and each row goes to its place on the map. It has its own address (`/?changes=<copy>`) and works again later: nothing is stored, it compares the two routes as they are then. The copy's description says which route it came from. Without that, the page asks for it.
- On that page, cues can be kept, edited or removed. "Keep" is a note to yourself, in this browser only. Edits, removals and added cues also wait in this browser until you press "Save to the copy", which sends them to RideWithGPS. That only works on a copy made with routekeeper, never on the original, and nothing is saved if one of those cues was changed on RideWithGPS in the meantime.
- "Railroad Crossings" on that page looks for tracks across the whole copy on the same map data (about 9 MB for 400 km) and lists the places without a cue. It skips bridges and tunnels, and tracks at less than 10 degrees to the road, which are taken as running beside it. The map can be wrong or out of date, so check them.
- "Controls" on that page lists the controls without a cue of the type Control, and the ones without a cue within 160 m that says how to leave. RUSA's [rules for permanents](https://rusa.org/node/549) (items 1, 2 and 7) ask for both; its handbook for brevets (page 41) asks for the second, except where the rider just goes straight on. It reads the cue sheet only, no map (`frontend/src/lib/controlCues.ts`).
- A click on a line of the map, on any screen, offers "Open in Google Maps" for the closest place on that line. It is a plain link: Google gets nothing until it is opened, and no key is needed.
- Lookups take at most 4 map tiles at a time for the whole page together, and at most 1,200 for one route. The [terms of OpenFreeMap](https://openfreemap.org/tos/) (December 19, 2026) allow 4 at a time and 50 MB for a download that the user starts. They forbid collecting data in automated ways otherwise, and do not say whether the lookups that start by themselves (roads and road names) are fine, so ask them before putting this online for others.
- A control goes by the name of its place ("Control: Casey's on right, 1301 E Main St" is "Casey's"), or by its number when it has one. Without either, its icon or description can name it, and otherwise the page says "the next control". On the map, a name is hidden while there is no room for it.
- "Custom Cues" puts a cue anywhere on the copy: click the route on the map or type the distance. RideWithGPS keeps a cue on a point of the line, so it can land a little before the place where those points are far apart.
- That page uses the distances RideWithGPS shows. They are about 0.1% longer than the ones in a comparison.
- Trying again after a lost connection gives you the copy that was already made, for 15 minutes.
- A change that runs through the start of a loop has to be made by hand.

The requests and answers are described in [API.md](API.md).

When something fails, the page says so and keeps working. `frontend/src/api/shapes.ts` checks every answer of the server, so an answer with a part missing gives a message (the console names the part); a new field in `types.ts` needs a check there. The usual cause is a page that is newer than the running server: restart the server after a backend change. A mistake in the page itself replaces only that screen (`ErrorBoundary.tsx`).

The page has a guide for visitors, at `#guide`, with an address for each topic. Its text is in `frontend/src/guide/content.ts`; change it together with the feature it describes. A test checks its links and that every label it names is still on the page.

The comparison may move into the browser later. [BROWSER_COMPARISON.md](BROWSER_COMPARISON.md) lists what to test first.

## Compare from the command line

From `backend/`:

```powershell
.venv\Scripts\python -m routekeeper.compare --route 12345678 ride.fit
.venv\Scripts\python -m routekeeper.compare --route 12345678 --trip 98765432   # a ride already on RwGPS
```

`--route` and `--trip` also take links. Several ride files count as one ride. Private routes and `--trip` need `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN`.

## Status

| Part | Where | State |
|------|-------|-------|
| Geometry pipeline | `backend/routekeeper/geo/` | Done and tested, and tried on a real 400 km ride |
| Compare command | `backend/routekeeper/compare.py` | Done |
| Web backend | `backend/routekeeper/web/` | Done; RideWithGPS sign-in is tested only against a stand-in |
| Frontend | `frontend/` | Done |
| Changes in a copy | `backend/routekeeper/web/changes.py`, `frontend/src/changes/` | Done; tested only against a stand-in |
| Edited copy on RwGPS | `backend/routekeeper/web/copy.py` | Done; one real copy made on RideWithGPS with a personal token |
| Deployment | `Dockerfile`, `render.yaml` | Written, not deployed |
| Phase 0 API spike | `spikes/` | Done ([results](spikes/README.md)) |

## Geometry pipeline

- `clean.py` parses GPX and FIT files. `fit.py` reads just the position, time, altitude and pauses from a FIT file; files with an unusual layout go to the `fitdecode` library, which is about 20 times slower. It merges several files for one ride, splits the track at time gaps, jumps and FIT timer stops, drops GPS spikes and what was recorded twice, collapses stops and downsamples to about 25 m.
- `match.py` matches the ride onto the route with a hidden Markov model. The ride may start anywhere on the route. Loop routes wrap around, and a reversed ride is detected. On a long ride, short samples usually show the direction; when they do not agree, the whole ride is matched both ways. Forward progress keeps out-and-backs on the right pass.
- `deviations.py` sorts what it finds into:
  - **detour**: part of the route was not ridden and the rider went another way, or skipped it
  - **spur**: an excursion that comes back to the same point, such as a store, or a leg added on purpose
  - **controle**: a stop that stays within 300 m of a controle. Reaching a controle by another road is a detour or spur.
  - **gap**: part of the route with no rider data

  The kind is only a guess at what was meant. Everything except a gap can be used in the edited copy.

  All distances are given along the route in its original direction.
- `sidetrips.py` finds stops and wrong turns within a detour, where the rider came back to the spot they left. Up to 1.5 km they can have any shape; up to 40 km when the way back was the way out. The page leaves out those that went back along the same road, unless they went to a control.
- `splice.py` inserts accepted detours and added legs into the RwGPS track and maps old track indices to new ones.
- `trackdiff.py` finds where a route and its copy differ, by lining up their track points.
- `cues.py` carries the cue sheet over to the new track:
  - cues on kept points stay where they are and keep `_e`
  - cues inside a replaced section are dropped and listed
  - draft turn cues are created for each new section

Road names are given in metres along the new line. The page and the server measure them with the same earth radius (`lib/geo.ts` and `core.py`), because a few metres per kilometre would move a name to another turn.

### Tests

```sh
cd backend && .venv/Scripts/python -m pytest -q tests
cd frontend && npm run lint && npm test && npm run build
```

The geometry tests use synthetic rides with 4 m of GPS noise:
- a clean ride
- a 1 km detour
- stops and a spur
- a spur at a controle
- a controle reached by another road because the usual one is closed
- a scenic leg added on purpose, and an out-and-back leg skipped
- a loop started mid-route
- the start or the finish reached by another road
- reversed rides
- an out-and-back with a detour on the return leg
- a long leg skipped near the end
- the device turned off mid-ride
- a ride in two files

A real 400 km ride (a 1.7 MB FIT file with 50,000 points) takes about 3 s from file to differences.

## Design

Colours, fonts and shapes are defined only in `frontend/src/styles/tokens.css`. `sh scripts/check-tokens.sh` fails if a colour appears in any other frontend file. Map line styles are in `frontend/src/map/mapStyles.ts`.
