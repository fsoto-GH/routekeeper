# If we ever edit a route in place

routekeeper does not change the original route. RUSA approves brevet routes, so organizers edit a copy. This note keeps what we learned on 2026-12-24 in case that changes. The test results are in [spikes/README.md](spikes/README.md).

## Controles come off the cue sheet

Replacing a route's track (`PUT /api/v1/routes/{id}` with a file) keeps the controles that are saved as POIs, but detaches them. They stay on the map and disappear from the cue sheet and GPS devices.

What we saw, with three Control POIs placed before, inside and after the replaced section:

| | Before | After |
|---|---|---|
| POIs on the route | 3 | 3, with the same ids |
| `distances` on each POI | one distance each | empty |
| Track points with a `poi_id` | 3 | 0 |

All three were detached, including the two outside the replaced section.

**Reattaching them:**
- A personal account can't do it through the API. The rider would have to reattach each one in the RwGPS planner.
- An organization account can attach POIs to its own routes ([docs](https://ridewithgps.com/api/v1/doc/organizations/points_of_interest.md)). We have not tested this.
- We have not tested whether a replacement file that contains `<wpt>` entries attaches them. The docs only describe `attach_waypoints` for new uploads. Test this first: it would be the simplest fix.

**Before shipping it:** compare POIs before and after, and never report success while a controle is detached.

## Other things to handle

- **Cues are wiped.** Save them first, wait for the upload task, re-fetch the track, then send them. The live route has no cues in between.
- **There is no undo in the API.** Save the full route before every write.
- **`updated_at` is only precise to the second.** Compare the track and cues as well to detect someone else's edit.
- **Club routes need the club's own token**, which a club administrator creates.
- **RUSA approval.** Changing the original changes what riders of an approved route see, so agree the process with RUSA first.
