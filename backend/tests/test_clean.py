from datetime import timedelta

import gpxpy.gpx

from routekeeper.geo.clean import clean_ride, parse_file, parse_gpx
from routekeeper.geo.core import Fix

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
