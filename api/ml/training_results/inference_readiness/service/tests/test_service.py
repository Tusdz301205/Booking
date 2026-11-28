"""Tests for the long-running E1 HTTP service: real checkpoint (CPU), real VnCoreNLP, real HTTP on loopback."""
import json
import logging
import os
import sys
import threading
import urllib.error
import urllib.request

import pytest

sys.dont_write_bytecode = True
SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, SERVICE_DIR)
import absa_service as S  # noqa: E402
import inference as I  # noqa: E402

TOKEN = "test-token-" + "x" * 24


@pytest.fixture(scope="module")
def server():
    config = S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_PORT": "0", "ABSA_MAX_BATCH": "8"})
    service = S.AbsaService(I.E1Predictor(seed=42, device="cpu", batch_size=8), config)
    srv = S.build_server(service, "127.0.0.1", 0)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{srv.server_port}", service
    srv.shutdown()
    srv.server_close()


def call(url, path, body=None, token=TOKEN, content_type="application/json", raw=None):
    data = raw if raw is not None else (json.dumps(body).encode("utf-8") if body is not None else None)
    req = urllib.request.Request(url + path, data=data, method="POST" if data is not None else "GET")
    if data is not None:
        req.add_header("Content-Type", content_type)
    if token:
        req.add_header("X-ABSA-Token", token)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read())


def test_config_requires_token_and_loopback():
    with pytest.raises(S.ConfigError):
        S.load_config({})
    with pytest.raises(S.ConfigError):
        S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_HOST": "0.0.0.0"})
    with pytest.raises(S.ConfigError):
        S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SEED": "7"})
    assert S.load_config({"ABSA_SERVICE_TOKEN": TOKEN})["port"] == 8765


def test_health_reports_pinned_e1_identity(server):
    url, _ = server
    status, body = call(url, "/health", token=None)
    assert status == 200 and body["status"] == "ok"
    model = body["model"]
    assert model["id"] == "phobert-beauty-e1" and model["seed"] == 42
    assert model["checkpoint_sha256"] == I.CHECKPOINTS[42][1]
    assert model["taxonomy_version"] == "beauty-4-v1" and model["preprocessing_version"] == "prep-v1"
    assert model["aspects"] == ["SERVICE_QUALITY", "STAFF_ATTITUDE", "WAIT_TIME", "PRICE"]
    assert model["labels"] == ["NOT_MENTIONED", "POS", "NEG", "NEU"]


def test_predict_returns_four_aspects_with_probabilities_and_isolates_bad_rows(server):
    url, _ = server
    status, body = call(url, "/v1/absa/predict", {"reviews": [
        {"id": "a", "text": "Thợ làm kỹ, màu đẹp nhưng phải chờ gần 1 tiếng"}, {"id": "b", "text": "   "},
        {"id": "c", "text": "nv ko nhiệt tình, giá hơi chát"}]})
    assert status == 200 and [i["id"] for i in body["items"]] == ["a", "b", "c"]
    assert body["items"][1] == {"id": "b", "status": "error", "error": {"code": "EMPTY_TEXT"}}
    for item in (body["items"][0], body["items"][2]):
        assert item["status"] == "ok" and list(item["labels"]) == list(I.ASPECTS)
        for aspect, probs in item["probabilities"].items():
            assert list(probs) == list(I.LABELS) and abs(sum(probs.values()) - 1) < 1e-5
            assert item["labels"][aspect] == max(probs, key=probs.get)
    assert "Thợ làm kỹ" not in json.dumps(body, ensure_ascii=False)        # text is never echoed


def test_matches_phase_a_predictor_exactly(server):
    url, service = server
    text = "Đặt 3 giờ mà 4 giờ rưỡi mới tới lượt, màu thì ổn"
    _, body = call(url, "/v1/absa/predict", {"reviews": [{"id": "x", "text": text}]})
    direct = service.predictor.predict(text)
    assert body["items"][0]["labels"] == {a: direct["predictions"][a]["label"] for a in I.ASPECTS}


@pytest.mark.parametrize("body, token, code", [
    ({"reviews": [{"id": "a", "text": "x"}]}, None, 401),
    ({"reviews": [{"id": "a", "text": "x"}]}, "wrong-token", 401),
    ({"reviews": []}, TOKEN, 400),
    ({"reviews": [{"id": "a", "text": "x"}] * 2}, TOKEN, 400),
    ({"reviews": [{"id": str(i), "text": "x"} for i in range(9)]}, TOKEN, 400),
    ({"reviews": [{"id": "a", "text": "x" * 4001}]}, TOKEN, 400),
    ({"reviews": [{"id": "a", "text": 5}]}, TOKEN, 400),
    ({"items": []}, TOKEN, 400),
])
def test_rejects_unauthorized_and_malformed_requests(server, body, token, code):
    url, _ = server
    status, payload = call(url, "/v1/absa/predict", body, token=token)
    assert status == code and "error" in payload


def test_rejects_non_json_and_unknown_paths(server):
    url, _ = server
    assert call(url, "/v1/absa/predict", raw=b"not json")[0] == 400
    assert call(url, "/v1/absa/predict", raw=b"{}", content_type="text/plain")[0] == 415
    assert call(url, "/nope", token=None)[0] == 404


def test_logs_do_not_contain_review_text(server, caplog):
    url, _ = server
    secret = "Chị Mai bí mật 0909123456 tóc đẹp"
    with caplog.at_level(logging.INFO, logger="absa_service"):
        call(url, "/v1/absa/predict", {"reviews": [{"id": "p", "text": secret}]})
    assert secret not in caplog.text and "0909123456" not in caplog.text
