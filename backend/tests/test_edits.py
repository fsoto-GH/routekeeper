"""Saving cue changes to a copy.  The original, and any other route, must stay as it is."""
import copy as copying
import json

import httpx
import pytest

from test_changes import copied, look, texts  # noqa: F401
from test_copy import Account, no_waiting, request_for, visitor  # noqa: F401


def save(c, cues, **more):
    return c.post("/api/cues", json={"copy": "777", "attempt": "b" * 32, "cues": cues, **more})


def edit(cue, text, type_=None):
    return {"id": cue["id"], "action": "edit", "text": text, "type": type_ or cue["type"]}


def remove(cue):
    return {"id": cue["id"], "action": "remove"}


def puts(account):
    return [p for m, p in account.log if m == "PUT"]


def test_edits_and_removals_reach_the_copy_only(copied):
    c, account = copied
    found, before = look(c), copying.deepcopy(account.new["course_points"])
    original, written = json.dumps(account.original), len(puts(account))
    first, second = found["new_cues"][:2]
    stay = found["check_cues"][0]
    r = save(c, [edit(first, " Turn left\n onto  Oak St "), remove(second), edit(stay, "Continue on Main St", "Straight")])
    assert r.status_code == 200, r.text
    now = r.json()["changes"]
    assert texts(now["new_cues"])[0] == "Turn left onto Oak St" and len(now["new_cues"]) == len(found["new_cues"]) - 1
    assert [(x["was"], x["text"], x["type"]) for x in now["edited_cues"]] == [("Keep going on Main St", "Continue on Main St", "Straight")]
    assert now["check_cues"] == []

    after = account.new["course_points"]
    assert len(after) == len(before) - 1
    assert next(x for x in after if x["n"] == "Turn left onto Oak St")["_e"] == 1
    # Every other cue is exactly as it was, with its note and its place.
    touched = {first["text"], stay["text"]}
    same = [x for x in before if x["n"] not in touched]
    assert [x for x in same if x in after] == [x for x in same if x["n"] != second["text"] or x in after]
    assert next(x for x in after if x["n"] == "North Rd")["description"] == "see note"
    assert json.dumps(account.original) == original
    assert puts(account)[written:] == ["/api/v1/routes/777.json"]


def test_another_text_at_the_same_spot_is_a_rewording_only_when_made_by_hand(copied):
    c, account = copied
    cue = next(x for x in account.new["course_points"] if x["n"] == "North Rd")
    cue.update(n="Straight on", t="Straight")
    cue.pop("_e", None)
    found = look(c)
    assert "Straight on" in texts(found["new_cues"]) and "North Rd" in texts(found["removed_cues"])
    cue["_e"] = 1
    found = look(c)
    assert "Straight on" in texts(found["edited_cues"]) and "North Rd" not in texts(found["removed_cues"])
    assert all("by_hand" not in x for k in ("new_cues", "edited_cues", "removed_cues") for x in found[k])


def test_edits_made_on_ridewithgps_meanwhile_stay(copied):
    c, account = copied
    found = look(c)
    next(x for x in account.new["course_points"] if x["n"] == "North Rd")["n"] = "Left onto North Rd"
    assert save(c, [remove(found["new_cues"][0])]).status_code == 200
    assert "Left onto North Rd" in [x["n"] for x in account.new["course_points"]]


def test_nothing_is_saved_when_a_cue_is_not_the_same_any_more(copied):
    c, account = copied
    found = look(c)
    first, second = found["new_cues"][:2]
    account.new["course_points"][0]["n"] = "x"
    next(x for x in account.new["course_points"] if x["n"] == second["text"] and x["t"] == second["type"])["n"] = "Right onto Elm St"
    before, written = json.dumps(account.new), len(puts(account))
    r = save(c, [remove(first), remove(second)])
    assert r.status_code == 409 and "nothing was saved" in r.json()["detail"]
    assert json.dumps(account.new) == before and len(puts(account)) == written


def test_a_route_that_is_not_our_copy_is_refused(copied):
    c, account = copied
    found = look(c)
    assert found["editable"]
    account.new["description"] = "My own words"
    written = len(puts(account))
    assert not look(c, "?original=11111")["editable"]
    r = save(c, [remove(found["new_cues"][0])], original="11111")
    assert r.status_code == 422 and "copy that routekeeper made" in r.json()["detail"]
    # Nor the original, whichever way it is asked for.
    r = save(c, [remove(found["new_cues"][0])], copy="11111")
    assert r.status_code == 422
    assert len(puts(account)) == written


def test_the_same_request_again_saves_once(copied):
    c, account = copied
    found, written = look(c), len(puts(account))
    wanted = [edit(found["new_cues"][0], "Turn left onto Oak St")]
    first, again = save(c, wanted), save(c, wanted)
    assert (first.status_code, again.status_code) == (200, 200) and len(puts(account)) == written + 1
    assert save(c, wanted, attempt="c" * 32).status_code == 409


@pytest.mark.parametrize("answer, status, text", [
    (lambda account: httpx.Response(403), 403, "cannot change that copy"),
    (lambda account: httpx.Response(503), 504, "may or may not be saved"),
    (lambda account: httpx.Response(401), 401, "expired"),
    (lambda account: httpx.Response(200, json={"route": {"course_points": []}}), 502, "did not store"),
])
def test_when_ridewithgps_does_not_take_it(answer, status, text):
    account, on = Account(), []
    c = visitor(lambda r: answer(account) if on and r.method == "PUT" else account(r))
    assert c.post("/api/copy", json=request_for(c)).status_code == 200
    cue = look(c)["new_cues"][0]
    on.append(1)
    r = save(c, [edit(cue, "Turn left onto Oak St")])
    assert r.status_code == status and text in r.json()["detail"], r.text


def test_saved_but_not_readable_again_is_still_saved():
    account, on = Account(), []

    def upstream(r):
        if on and r.method == "GET" and r.url.path.endswith("11111.json"):
            return httpx.Response(503)
        return account(r)
    c = visitor(upstream)
    assert c.post("/api/copy", json=request_for(c)).status_code == 200
    cue = look(c)["new_cues"][0]
    on.append(1)
    r = save(c, [edit(cue, "Turn left onto Oak St")])
    assert r.status_code == 200 and r.json() == {"changes": None}
    assert "Turn left onto Oak St" in [x["n"] for x in account.new["course_points"]]


@pytest.mark.parametrize("cues, status", [
    ([], 400), ([{"id": "x", "action": "delete"}], 400), ([{"id": "x", "action": "edit", "text": " \n "}], 400),
    ([{"id": "x", "action": "edit", "text": "y" * 501}], 400), ([{"id": "x", "action": "remove"}], 409),
])
def test_bad_requests(copied, cues, status):
    assert save(copied[0], cues).status_code == status


def test_an_unknown_arrow_or_the_same_cue_twice_is_refused(copied):
    c, account = copied
    cue, written = look(c)["new_cues"][0], len(puts(account))
    assert save(c, [edit(cue, "Go", "Teleport")]).status_code == 422
    assert save(c, [remove(cue), edit(cue, "Go")]).status_code == 422
    assert len(puts(account)) == written


def test_needs_a_sign_in_and_json(copied):
    c, account = copied
    assert save(visitor(account, signed_in=False), [{"id": "x", "action": "remove"}]).status_code == 401
    assert c.post("/api/cues", content="{}", headers={"content-type": "text/plain"}).status_code == 415
