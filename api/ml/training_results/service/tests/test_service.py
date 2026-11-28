"""Service-only tests; no dataset access, disk review cache, or global activation."""
import http.client
import json
import logging
import socket
import threading

import numpy as np
import pytest
import torch

from training_results.service import absa_service as S
from training_results.service.predictor import (ASPECTS, LABELS, CHECKPOINT_SHA256, RELEASE,
                                               Predictor, encode)

TOKEN = "dummy-service-test-token-at-least-24"
PRIVATE = "private-review-sentinel-unknown-path"


class DummySegmenter:
    closed = False

    def segment(self, text):
        return text

    def close(self):
        self.closed = True


@pytest.fixture
def predictor():
    p = Predictor.__new__(Predictor)
    p.max_length, p.batch_size = 256, 2
    p.lock, p.closed = threading.RLock(), False
    p.segmenter = DummySegmenter()
    p.tokenizer = lambda *a, **kw: {"input_ids": [0, 5, 2]}
    p._forward = lambda rows: np.full((len(rows), 4, 4), 0.25, dtype=np.float32)
    p.metadata = {"model": "dummy-test", "seed": 42, "checkpoint_sha256": CHECKPOINT_SHA256,
                  "taxonomy_version": "test", "preprocessing_version": "prep-v1",
                  "base_model_revision": "test", "aspects": ASPECTS, "labels": LABELS,
                  "device": "cpu", "precision": "fp32", "probability_note": "uncalibrated"}
    yield p
    p.close()


@pytest.fixture
def server(predictor):
    cfg = S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_PORT": "0", "ABSA_READ_TIMEOUT": "0.2"})
    srv = S.build_server(S.AbsaService(predictor, cfg), "127.0.0.1", 0)
    thread = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.01})
    thread.start()
    yield srv
    srv.shutdown()
    srv.server_close()
    thread.join(timeout=3)
    assert not thread.is_alive()
    assert predictor.segmenter.closed


def request(server, method="GET", path="/health", body=None, auth=True, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
    h = {"X-ABSA-Token": TOKEN} if auth else {}
    if body is not None:
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    conn.request(method, path, body=body, headers=h)
    response = conn.getresponse()
    status, data = response.status, response.read()
    conn.close()
    return status, json.loads(data) if data else None


def test_health(server):
    status, body = request(server)
    assert status == 200
    assert body["model"]["checkpoint_sha256"] == CHECKPOINT_SHA256
    assert body["model"]["aspects"] == ASPECTS
    assert body["model"]["labels"] == LABELS


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "TRACE", "PATCH", "CUSTOM"])
def test_all_methods_authenticated(server, method):
    assert request(server, method=method, auth=False)[0] == 401
    assert request(server, method=method, headers={"X-ABSA-Token": "incorrect"})[0] == 401
    if method not in ("GET", "POST"):
        assert request(server, method=method)[0] == 405


@pytest.mark.parametrize("host", ["0.0.0.0", "localhost", "::1", "127.0.0.2", "example.com"])
def test_strict_host_even_allow_remote(predictor, host):
    with pytest.raises(S.ConfigError):
        S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_HOST": host, "ABSA_SERVICE_ALLOW_REMOTE": "yes"})
    cfg = S.load_config({"ABSA_SERVICE_TOKEN": TOKEN})
    with pytest.raises(S.ConfigError):
        S.build_server(S.AbsaService(predictor, cfg), host, 0)


@pytest.mark.parametrize("env", [{}, {"ABSA_SERVICE_TOKEN": "short"},
    {"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_PORT": "secret-invalid"},
    {"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_READ_TIMEOUT": "nan"},
    {"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_MAX_BATCH": "0"}])
def test_invalid_config(env):
    with pytest.raises(S.ConfigError):
        S.load_config(env)


def test_response_order_probabilities_item_isolation(server):
    rows = [{"id": "b", "text": "Dịch vụ tốt"}, {"id": "a", "text": "  "},
            {"id": "c", "text": "Giá hợp lý"}, {"id": "d", "text": "bad\u0000text"}]
    status, body = request(server, "POST", "/v1/absa/predict", json.dumps({"reviews": rows}))
    assert status == 200
    assert [i["id"] for i in body["items"]] == ["b", "a", "c", "d"]
    assert body["items"][1]["error"]["code"] == "EMPTY_TEXT"
    assert body["items"][3]["error"]["code"] == "INVALID_CONTROL_CHARACTER"
    for i in (0, 2):
        item = body["items"][i]
        assert list(item["labels"]) == ASPECTS
        for probs in item["probabilities"].values():
            assert list(probs) == LABELS
            assert sum(probs.values()) == pytest.approx(1)


@pytest.mark.parametrize("body", ["{", "[]", "{}", '{"reviews":[]}', '{"reviews":[null]}',
    '{"reviews":[{"id":"a","text":4}]}', '{"reviews":[{"id":"a","text":"ok","extra":1}]}',
    json.dumps({"reviews": [{"id": "a", "text": "x"}] * 2}),
    json.dumps({"reviews": [{"id": "a", "text": "x" * 4001}]})])
def test_malformed_payload(server, body):
    assert request(server, "POST", "/v1/absa/predict", body)[0] == 400


@pytest.mark.parametrize("headers,status", [({"Content-Length": "-1"}, 400),
    ({"Content-Length": "1048577"}, 413), ({"Content-Length": "invalid"}, 400),
    ({"Transfer-Encoding": "chunked"}, 400), ({"Content-Type": "text/plain"}, 415)])
def test_request_bounds(server, headers, status):
    assert request(server, "POST", "/v1/absa/predict", "{}", headers=headers)[0] == status


def test_read_timeout(server):
    with socket.create_connection(("127.0.0.1", server.server_port), timeout=3) as conn:
        conn.sendall(("POST /v1/absa/predict HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                      f"X-ABSA-Token: {TOKEN}\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{{").encode())
        assert b"408" in conn.recv(4096).split(b"\r\n", 1)[0]


def test_logs_private_and_segmenter_503(server, predictor, caplog):
    caplog.set_level(logging.INFO, logger="absa_service")
    request(server, path="/" + PRIVATE + "?token=" + TOKEN)
    def fail(text):
        raise RuntimeError(PRIVATE + TOKEN)
    predictor.segmenter.segment = fail
    status, body = request(server, "POST", "/v1/absa/predict",
                           json.dumps({"reviews": [{"id": "a", "text": PRIVATE}]}))
    assert status == 503 and body["error"]["code"] == "SEGMENTER_FAILED"
    assert PRIVATE not in caplog.text and TOKEN not in caplog.text
    assert PRIVATE not in json.dumps(body) and TOKEN not in json.dumps(body)


def test_encode_truncation():
    class Tokenizer:
        sep_token_id = 2
        def __call__(self, *a, **kw):
            return {"input_ids": list(range(300))}
    ids, n, truncated = encode("text", Tokenizer())
    assert len(ids) == 256 and ids[-1] == 2 and n == 300 and truncated


def test_predictor_invalid_items_and_close(predictor):
    rows = predictor.predict_batch([None, "\ud800", "", "ok"], [1, 2, 3, 4])
    assert [r["status"] for r in rows] == ["error", "error", "error", "ok"]
    assert predictor.predict("ok")["status"] == "ok"
    with pytest.raises(ValueError):
        predictor.predict_batch(["ok"], [])
    predictor.close()
    with pytest.raises(RuntimeError):
        predictor.predict("ok")


@pytest.fixture(scope="module")
def real_predictor():
    if not (RELEASE / "manifest.json").exists():
        pytest.skip("release not yet available")
    p = Predictor(batch_size=2)
    yield p
    process = p.segmenter.process
    p.close()
    assert p.segmenter.closed and p.segmenter.process is None
    if process:
        assert process.poll() is not None


def test_real_release_cpu_probability_and_http(real_predictor):
    p = real_predictor
    assert next(p.model.parameters()).dtype == torch.float32
    assert next(p.model.parameters()).device.type == "cpu"
    assert p.metadata["checkpoint_sha256"] == CHECKPOINT_SHA256
    assert p.metadata["seed"] == 42
    assert set(p.model.heads) == {"beauty"}
    assert p._forward([]).shape == (0, 4, 4)
    texts = ["Dịch vụ tốt, nhân viên nhiệt tình.", "Giá cao và chờ lâu."]
    rows = p.predict_batch(texts, ["second", "first"])
    java_process = p.segmenter.process
    assert java_process is not None and java_process.poll() is None
    assert [r["id"] for r in rows] == ["second", "first"]
    for row in rows:
        assert row["status"] == "ok"
        assert list(row["predictions"]) == ASPECTS
        for pred in row["predictions"].values():
            values = list(pred["probabilities"].values())
            assert list(pred["probabilities"]) == LABELS
            assert all(0 <= x <= 1 for x in values)
            assert sum(values) == pytest.approx(1, abs=1e-6)
            assert pred["label"] == LABELS[int(np.argmax(values))]
    cfg = S.load_config({"ABSA_SERVICE_TOKEN": TOKEN, "ABSA_SERVICE_PORT": "0"})
    srv = S.build_server(S.AbsaService(p, cfg), "127.0.0.1", 0)
    thread = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.01})
    thread.start()
    try:
        assert request(srv)[1]["model"]["checkpoint_sha256"] == CHECKPOINT_SHA256
        assert request(srv, auth=False)[0] == 401
        status, body = request(srv, "POST", "/v1/absa/predict",
            json.dumps({"reviews": [{"id": str(i), "text": t} for i, t in enumerate(texts)]}))
        assert status == 200 and all(i["status"] == "ok" for i in body["items"])
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=3)
    assert p.segmenter.process is None
    assert java_process.poll() is not None
