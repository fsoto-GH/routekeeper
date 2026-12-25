from datetime import timedelta

import gpxpy.gpx

from routekeeper.geo.clean import clean_ride, parse_file, parse_gpx
from routekeeper.geo.core import Fix, haversine_m

from synth import L_ROUTE, T0, ride


def _to_gpx(segments) -> str:
    g = gpxpy.gpx.GPX()
    trk = gpxpy.gpx.GPXTrack()
    g.tracks.append(trk)
    for seg in segments:
        s = gpxpy.gpx.GPXTrackSegment()
        s.points = [gpxpy.gpx.GPXTrackPoint(f.lat, f.lon, time=f.time) for f in seg]
        trk.segments.append(s)
    return g.to_xml()


def test_gpx_round_trip_and_clean():
    files = ride(L_ROUTE, stops=[(2000, 300)])
    parsed = parse_file(_to_gpx(files).encode(), "ride.GPX")
    assert len(parsed) == 1 and len(parsed[0]) == len(files[0])
    cleaned = clean_ride([parsed])
    assert cleaned.stats["stops"] >= 1
    assert cleaned.segments and len(cleaned.segments[0]) < len(files[0]) / 3  # downsampled


def test_spike_removed():
    pts = ride(L_ROUTE[:2])[0][:100]
    bad = Fix(pts[50].lat + 0.05, pts[50].lon, pts[50].time)  # ~5.5 km jump in 1 s
    pts = pts[:50] + [bad] + pts[51:]
    cleaned = clean_ride([[pts]])
    assert cleaned.stats["spikes"] == 1
    assert cleaned.stats["splits"] == 0


def test_gpx_route_fallback():
    xml = """<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">
    <rte><rtept lat="41.9" lon="-87.7"/><rtept lat="41.91" lon="-87.7"/></rte></gpx>"""
    segs = parse_gpx(xml)
    assert len(segs) == 1 and len(segs[0]) == 2


def test_a_wrong_first_point_does_not_take_the_ride_with_it():
    pts = ride(L_ROUTE[:2])[0][:200]
    wrong = Fix(pts[0].lat + 0.5, pts[0].lon, pts[0].time - timedelta(seconds=1))
    cleaned = clean_ride([[[wrong, *pts]]])
    assert cleaned.stats["spikes"] == 1
    assert len(cleaned.segments) == 1 and abs(cleaned.segments[0][0][0] - pts[0].lat) < 0.001


def _ridden(cleaned):
    return sum(float(haversine_m(s[:-1, 0], s[:-1, 1], s[1:, 0], s[1:, 1]).sum()) for s in cleaned.segments)


def test_a_ride_recorded_twice_counts_once():
    whole = ride(L_ROUTE)[0]
    once = clean_ride([[whole]])
    twice = clean_ride([[whole], [whole[: len(whole) // 2]], [whole[300:]]])
    assert _ridden(twice) == _ridden(once)
    # Two files that share a few minutes.
    shared = clean_ride([[whole[:900]], [whole[700:]]])
    assert abs(_ridden(shared) - _ridden(once)) < 100


def test_points_without_a_time_are_kept():
    way = [(0, 0), (2000, 0), (2000, 1000), (3000, 1000), (3000, 0), (6000, 0)]
    pts = [Fix(f.lat, f.lon, None if 300 <= k < 900 else f.time) for k, f in enumerate(ride(way)[0])]
    cleaned = clean_ride([[pts]])
    assert _ridden(cleaned) > 7500
