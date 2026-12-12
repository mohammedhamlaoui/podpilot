import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.api import listing_doctor as api
from app.core.auth import AuthUser, get_current_user
from app.services import listing_doctor as service

listing = dict(title="Cats", description="Orange cats", tags=["cats"], marketplace="teepublic")
report = dict(scores=dict.fromkeys("title description tags keywords repetition completeness".split(), 80),
              positives=["Specific"], problems=[], recommendations=["Name the color"],
              optimized=dict(title="Orange Cats", description="Two orange cats", tags=["cats"]))
user = AuthUser("abc", None, "dummy")
path = "/api/listing-doctor/analyze"


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(api.router)
    app.dependency_overrides[get_current_user] = lambda: user
    with (patch.object(api, "configured", return_value=True),
          patch.object(api.security, "gate"), patch.object(api.security, "verify_guest"),
          TestClient(app) as session):
        yield session


@pytest.mark.parametrize("changes", [{"tags": []}, {"tags": ["  "]}, {"title": " "},
                                     {"description": "x"*3001}, {"marketplace": "etsy"}, {"user_id": "victim"}])
def test_validation(client, changes):
    assert client.post(path, json={**listing, **changes}).status_code == 422


def test_size(client):
    assert client.post(path, json={"title": "x"*33000}).status_code == 413


@pytest.mark.parametrize("content", [json.dumps(report), "bad", "{}",
    json.dumps({**report, "scores": {**report["scores"], "tags": 101}}),
    json.dumps({**report, "optimized": {**report["optimized"], "tags": ["cat", "Cat"]}})])
def test_guest_provider(client, content):
    with patch.object(api, "reserve_guest"), patch.object(service.config, "OPENROUTER_API_KEY", "dummy"), \
            patch.object(service, "limited", new_callable=AsyncMock) as post:
        post.return_value = MagicMock()
        post.return_value.json.return_value = {"choices": [{"message": {"content": content}}]}
        result = client.post(path, json=listing)
        if content == json.dumps(report):
            assert result.json()["overall_score"] == 80
        else:
            assert result.status_code == 503
            assert content not in result.text


def test_missing_configuration_does_not_spend_quota(client):
    with patch.object(api, "configured", return_value=False), patch.object(api, "reserve_guest") as guest:
        assert client.post(path, json=listing).status_code == 503
        guest.assert_not_called()


def test_quota(client):
    with patch.object(api, "admin_client") as db, patch.object(api, "analyze") as provider:
        db.return_value.rpc.return_value.execute.return_value.data = False
        assert client.post(path, json=listing).status_code == 429
        provider.assert_not_called()


def test_invalid_auth_never_falls_back(client):
    with patch.object(api, "get_current_user", side_effect=HTTPException(401)), patch.object(api, "reserve_guest") as guest:
        assert client.post(path, json=listing, headers={"Authorization": "bad"}).status_code == 401
        guest.assert_not_called()


@pytest.mark.parametrize("failed", [True, False])
def test_account(client, failed):
    with patch.object(api, "get_current_user", return_value=user), patch.object(api, "_require_marketplace_access") as access, \
            patch.object(api, "_reserve_ai_token", return_value={}) as reserve, patch.object(api, "_refund_ai_token") as refund, \
            patch.object(api, "analyze", return_value=report, side_effect=ValueError if failed else None):
        result = client.post(path, json=listing, headers={"Authorization": "Bearer dummy"})
        assert result.status_code == (503 if failed else 200)
        access.assert_called_once_with(user.id, "teepublic")
        reserve.assert_called_once_with(user.id)
        assert refund.called == failed


def test_owner_scope(client):
    route = "/api/listing-doctor/history"
    item = "00000000-0000-0000-0000-000000000001"
    with patch.object(api, "history_table") as table:
        query = table.return_value
        for method in ["insert", "select", "delete", "eq", "order", "range"]:
            getattr(query, method).return_value = query
        query.execute.return_value.data = [{"id": item}]
        assert client.post(route, json={"listing": listing, "report": report}).json()["id"] == item
        assert query.insert.call_args.args[0]["user_id"] == user.id
        assert client.get(route).json()[0]["id"] == item
        assert client.get(route + "/" + item).json()["id"] == item
        assert client.delete(route + "/" + item).status_code == 200
        assert [c.args for c in query.eq.call_args_list].count(("user_id", user.id)) == 3


@pytest.mark.parametrize("offline", [True, False])
def test_autosave(client, offline):
    result = {**report, "overall_score": 80}
    with patch.object(api.store, "enabled", True), patch.object(api, "get_current_user", return_value=user), \
            patch.object(api, "_require_marketplace_access"), patch.object(api, "_reserve_ai_token"), \
            patch.object(api, "_refund_ai_token") as refund, patch.object(api, "analyze", return_value=result), \
            patch.object(api.store, "insert", return_value="saved", side_effect=HTTPException(503) if offline else None) as save:
        response = client.post(path, json=listing, headers={"Authorization": "Bearer dummy"})
        assert response.json() == {**result, "history_id": None if offline else "saved"}
        assert save.call_args.args[0]["user_id"] == user.id
        assert save.call_args.args[0]["analysis_result"] == result
        refund.assert_not_called()


def test_no_guest_autosave(client):
    with patch.object(api.store, "enabled", True), patch.object(api.store, "insert") as save, \
            patch.object(api, "reserve_guest"), patch.object(api, "analyze", return_value=report):
        assert client.post(path, json=listing).json() == report
        save.assert_not_called()


def test_guest_cannot_attach_design(client):
    with patch.object(api, "reserve_guest") as guest:
        assert client.post(path, json={**listing, "design_id": "abc"}).status_code == 401
        guest.assert_not_called()


def test_linked_design_ownership_before_credit(client):
    from app.services import doctor_image
    with patch.object(api, "get_current_user", return_value=user), patch.object(api, "_require_marketplace_access"), \
            patch.object(api, "_reserve_ai_token") as reserve, \
            patch.object(doctor_image.supabase_service, "get_design_for_user", return_value=None) as get:
        response = client.post(path, json={**listing, "design_id":"xyz"}, headers={"Authorization":"Bearer dummy"})
        assert response.status_code == 404
        get.assert_called_once_with("xyz", user.id)
        reserve.assert_not_called()


def test_linked_review_sends_artwork_and_links_history(client):
    from app.services import doctor_image
    image = "data:image/jpeg;base64,AABB"
    with patch.object(api, "get_current_user", return_value=user), patch.object(api, "_require_marketplace_access"), \
            patch.object(api, "_reserve_ai_token"), patch.object(api, "_refund_ai_token"), \
            patch.object(doctor_image, "prepare", return_value=(image,"abc123")), \
            patch.object(api.store,"enabled",True), patch.object(api.store,"insert",return_value="saved") as save, \
            patch.object(service.config, "OPENROUTER_API_KEY", "dummy"), patch.object(service,"limited",new_callable=AsyncMock) as post:
        post.return_value = MagicMock(is_success=True)
        post.return_value.json.return_value = {"choices":[{"message":{"content":json.dumps(report)}}]}
        response = client.post(path, json={**listing, "design_id":"xyz"}, headers={"Authorization":"Bearer dummy"})
        assert response.status_code == 200
        content = post.call_args.kwargs["json"]["messages"][1]["content"]
        assert content[1]["image_url"]["url"] == image
        assert "design_id" not in content[0]["text"]
        assert save.call_args.args[0]["design_id"] == "xyz"
        assert save.call_args.args[0]["image_revision"] == "abc123"
