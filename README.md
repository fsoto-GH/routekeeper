# routekeeper

routekeeper compares a RideWithGPS route with a ride and shows where the rider left the route. It is meant for RUSA organizers updating a brevet route after a pre-ride.

It never changes the original route. RUSA approves brevet routes, so organizers edit a copy; making that copy is the next step after comparing.

## Run it

Once, from `backend/`:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

and from `frontend/`: `npm install`.

Then start both, each in its own terminal:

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

- There are no routekeeper accounts, and nothing about a visitor, route or ride is stored.
- Anyone can compare a public route with an uploaded file. Private routes and RideWithGPS rides need the visitor to connect RideWithGPS.
- The RideWithGPS token stays in the visitor's browser, in an encrypted cookie that page scripts cannot read. Disconnecting also revokes it.
- Each address gets 10 comparisons per 10 minutes and 60 other requests per minute. The server runs 2 comparisons at a time, with up to 4 waiting.
- Each comparison runs in its own process. It is stopped after 2 minutes, or when the visitor leaves.
- Uploads are limited to 5 files, 15 MB each and 30 MB together.
- The limits are kept in memory, so run one server process.
- Without sign-in, public routes are read from `ridewithgps.com/routes/<id>.json`, the address the website itself uses. It is not part of their documented API.

The requests and answers are described in [API.md](API.md).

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
| Frontend | `frontend/` | Done: compare and review |
| Edited copy on RwGPS | | Next |
| Deployment | `Dockerfile`, `render.yaml` | Written, not deployed |
| Phase 0 API spike | `spikes/` | Done ([results](spikes/README.md)) |

## Geometry pipeline

- `clean.py` parses GPX and FIT files. It merges several files for one ride, splits the track at time gaps, jumps and FIT timer stops, drops GPS spikes, collapses stops and downsamples to about 25 m.
- `match.py` matches the ride onto the route with a hidden Markov model. The ride may start anywhere on the route. Loop routes wrap around, and the match runs in both directions so a reversed ride is detected. Forward progress keeps out-and-backs on the right pass.
- `deviations.py` sorts what it finds into:
  - **detour**: part of the route was not ridden and the rider went another way, or skipped it
  - **spur**: an excursion that comes back to the same point, such as a store, or a leg added on purpose
  - **controle**: a stop that stays within 300 m of a controle. Reaching a controle by another road is a detour or spur.
  - **gap**: part of the route with no rider data

  The kind is only a guess at what was meant. Everything except a gap can be used in the edited copy.

  All distances are given along the route in its original direction.
- `splice.py` inserts accepted detours and added legs into the RwGPS track and maps old track indices to new ones.
- `cues.py` carries the cue sheet over to the new track:
  - cues on kept points stay where they are and keep `_e`
  - cues inside a replaced section are dropped and listed
  - draft turn cues are created for each new section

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
- reversed rides
- an out-and-back with a detour on the return leg
- the device turned off mid-ride
- a ride in two files

A 494 km route matches in about 3 s, both directions included.

## Design

Colours, fonts and shapes are defined only in `frontend/src/styles/tokens.css`. `sh scripts/check-tokens.sh` fails if a colour appears in any other frontend file. Map line styles are in `frontend/src/map/mapStyles.ts`.
