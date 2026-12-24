# Phase 0: RwGPS API spike

Phase 0 settles what the RideWithGPS API can do before the write-back code is built. The geometry pipeline (`backend/routekeeper/geo/`) doesn't depend on these answers.

## Run it

1. Get an API key: create an API client at https://ridewithgps.com/settings/developers.
2. Get an auth token for your personal account:
   `POST https://ridewithgps.com/api/v1/auth_tokens.json`, with the header `x-rwgps-api-key` and the body `{"user": {"email": ..., "password": ...}}`.
3. From `routekeeper/backend`:

   ```powershell
   $env:RWGPS_API_KEY = "..."; $env:RWGPS_AUTH_TOKEN = "..."
   .venv\Scripts\python ..\spikes\rwgps_spike.py                     # Q1 + Q2
   .venv\Scripts\python ..\spikes\rwgps_spike.py --club-route 12345  # also Q3
   .venv\Scripts\python ..\spikes\rwgps_spike.py --route 12345       # reuse a leftover spike route
   ```

The script makes a throwaway route called "routekeeper spike - delete me". It edits only that route and deletes it at the end; pass `--keep` to keep it.

`--club-route` (Q3) sends the club route's own name back unchanged, so nothing about that route changes.

Every request and response is saved in `spikes/out/`, with a summary in `spikes/out/findings.json`. The tokens are not saved.

## Questions and results

Run on 2026-12-24 with a personal account, three times, with the same results (POIs were in the third run only). "Docs" marks answers from the [routes docs](https://ridewithgps.com/api/v1/doc/endpoints/routes.md) that the run did not test.

| # | Question | Result |
|---|----------|--------|
| Q1 | Does `PUT /api/v1/routes/{id}` with a file replace the track, keeping the route id? | **Yes.** The id, name and visibility stay the same. The task finished in about a second on a 6 km route. |
| Q1a | What happens to the cues? | **All removed.** Our GPX had no cues, and the docs say "the cues come from the file". |
| Q1b | Are `e`, `S` and `R` filled in for the new track? | **Yes**, along with distance, elevation gain and surface. |
| Q1c | Does RwGPS change our track points? | **Not the count**: 241 sent and 241 stored, then 273 and 273. Only tested on evenly spaced straight lines. |
| Q1d | What happens to POIs? | **Kept, but detached from the cue sheet.** All three controles lost their `distances`. Only organization accounts can reattach POIs through the API. |
| Q1e | Can a *new* upload attach controles? | **Yes**, on a personal account: `attach_waypoints=true` with GPX `<wpt>` entries and `<cmt>control</cmt>` gave three attached Control POIs. |
| Q2 | Do our own cues survive a cue PUT? | **Yes.** `i`, `t`, `n`, `description` and `_e` all came back unchanged. |
| Q2a | Which cue types are accepted? | Generic, Slight Left, Sharp Right, Control and Left were all stored. The docs don't list valid types, so this does not prove RwGPS shows the right icon for each. |
| Q3 | Can a member's account edit a club-owned route? | **Not tested.** Docs: 403 for a route owned by another user. A club administrator can create a token for the club's own account. |
| Q4 | Map matching for snapping detours to roads: terms and free-tier limits (Stadia Maps Valhalla `trace_route`, GraphHopper)? | **Open.** Check by hand. |

## What this means

RUSA approves brevet routes, so organizers edit a copy and send permanent changes to RUSA. Creating an edited copy is therefore the main path, and it suits the API better:

- Build the new track, then upload it as a **new route** with the controles as GPX waypoints and `attach_waypoints=true`. This keeps controles on the cue sheet, which an in-place replace does not.
- A waypoint must be within 100 m of the track, and waypoints must be at least 150 m apart. Compare the POIs before and after, and list any that did not attach.
- Wait for the task, re-fetch the new route, place the cues on that track, then send them.
- Set the visibility after the upload. New routes take the account's default, which can be public.

Changing the original in place is parked. What to handle if it comes back is in [EDIT_IN_PLACE.md](../EDIT_IN_PLACE.md).
