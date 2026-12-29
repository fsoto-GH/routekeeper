# Moving the comparison into the browser

Not planned yet. Decided on 2026-12-24: keep the Python backend while the comparison rules are still changing, and reconsider before opening the site to other people.

**Why move:** ride files would never leave the rider's device, there would be no uploads or comparison queue to protect, and hosting would shrink to a static site plus one small sign-in endpoint.

**What stays on a server:** exchanging the RideWithGPS sign-in code for a token, and revoking it. Both need the client secret.

## Decide first: port it, or run the same Python

Try Pyodide (Python in the browser) before porting to TypeScript. It has numpy and scipy, and `fitdecode` is plain Python, so there might be nothing to rewrite. Measure on the phone:
- download size and start-up time
- time and memory for a 400 km ride and for a 1200 km ride

If that is too slow, port `geo/` and `web/present.py`. The page only needs the `Comparison` in [API.md](API.md), so it should not have to change.

## Prove that both versions agree

Keep the Python version as the reference. Save its input and output for every test case as JSON, run the new version on the same input, and require:
- the same kinds of difference, in the same order
- start and end within 20 m, coverage within 0.1 points
- the same direction, `crosses_start` and `incomplete`

Exact equality is not a useful goal. Ties in the matcher (which candidate wins, which off-route states are kept) can break differently without mattering.

Real-ride check: route 47663529 with the Double Eagles FIT file (kept locally, not in git). Python gives 401.7 km, 92.9% covered and 7 differences. Two of them, at km 352.4 and km 370.3, are short stretches where the route turns back near itself and the rider cut across.

## Cases that went wrong before

All have tests in `backend/tests`. Port these first.

| Case | What went wrong |
|---|---|
| Small backward GPS wobble on a loop | The whole route was marked as ridden, hiding a 4 km gap |
| Pause or auto-pause in the middle of a detour | The detour was reported as missing data |
| Usual road to a control closed, another one ridden | Reported as a normal control stop, with the closed road counted as ridden |
| Out-and-back leg skipped | Counted as ridden |
| Leg added at one point (no route section replaced) | Making the copy refused it |
| Bike path beside the road that joins it later | The change ended where the path came within 30 m of the road, so the copy jumped across |

Also check: a start in the middle of a loop, a reversed ride, a detour across the start/finish, an out-and-back route matched on the right pass, and one ride in several files.

## Reading files

- **FIT:** the Double Eagles file declares a 1-byte field with a 4-byte type. `fitdecode` only warns. A JavaScript decoder may stop, so try this file first.
- **FIT:** also check timer stop events (they split the ride), records without a position, compressed timestamps, developer fields, and a truncated file.
- **GPX:** times without a zone are UTC, a file may contain only a `<rte>`, and it may start with a byte order mark.
- **Both:** drop points that are not finite or not on the map. The ride date is estimated from the longitude, because files record UTC.

## Running on the device

- Run it in a Web Worker so the page stays responsive, with progress and a way to cancel.
- The matcher keeps a step for every ride point, in both directions. Watch memory on the iPhone, where Safari closes heavy pages.
- Python spends most of its time decoding FIT (about 4 s of 9 s for 50,000 points, outside the web server). Measure the parts separately.
- Check that a phone locking its screen partway through does not lose the result.

## Calling RideWithGPS directly

- Checked on 2026-12-24: `ridewithgps.com/routes/<id>.json` and the v1 API both answer browsers from any site, and the `Authorization` header is allowed. Check again, since the first address is not part of their documented API.
- Not checked: listing rides and reading one with a visitor's token from our page, and uploading an edited copy from the browser.
- The page would have to hold the token. Today it is in a cookie that page scripts cannot read, so this is a step down. Prefer keeping it in memory, and keep the content security policy strict. `connect-src` would need `https://ridewithgps.com`.
- The sign-in endpoint still needs its `state` check and a rate limit.

## Can be removed afterwards

`/api/compare`, `/api/routes`, `/api/rides`, the upload limits, the queue, the route cache and the Python hosting.
