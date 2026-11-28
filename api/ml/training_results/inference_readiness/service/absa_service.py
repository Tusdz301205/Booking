#!/usr/bin/env python3
"""Long-running local HTTP inference service for checkpoint E1 (GlowMe Owner review analysis).

The model is loaded ONCE (Phase A ``inference.E1Predictor``: same checkpoint, prep-v1 preprocessing,
VnCoreNLP segmentation, PhoBERT tokenizer, taxonomy and label mapping). NestJS calls it from its background
worker; customers never call it.

  GET  /health             readiness + model identity (no review text)
  POST /v1/absa/predict    {"reviews": [{"id": "<review uuid>", "text": "<comment>"}, ...]}
                           header X-ABSA-Token: <ABSA_SERVICE_TOKEN>

Environment:
  ABSA_SERVICE_TOKEN        required shared secret, at least 24 characters
  ABSA_SERVICE_HOST         default 127.0.0.1 (a non-loopback host needs ABSA_SERVICE_ALLOW_REMOTE=yes)
  ABSA_SERVICE_PORT         default 8765
  ABSA_SEED                 default 42 (E1 seeds 42/43/44; 42 = primary checkpoint)
  ABSA_DEVICE               default cpu (cuda optional)
  ABSA_MAX_BATCH            default 32 reviews per request
  ABSA_MAX_TEXT_CHARS       default 4000 (same limit as the review API)

Privacy: review text is never logged and never cached on disk. The segmenter's temporary I/O file is
deleted after each call. Probabilities are uncalibrated softmax outputs.
"""
from __future__ import annotations

import hmac
import json
import logging
import os
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.dont_write_bytecode = True
SERVICE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(SERVICE_DIR))
import inference as I  # noqa: E402  (Phase A module; sets offline mode, reuses ../../code read-only)

API_VERSION = "glowme-absa-service-v1"
MAX_BODY_BYTES = 1024 * 1024
LOG = logging.getLogger("absa_service")


class ConfigError(ValueError):
    pass


def load_config(env=None):
    env = os.environ if env is None else env
    token = env.get("ABSA_SERVICE_TOKEN", "")
    if len(token) < 24:
        raise ConfigError("ABSA_SERVICE_TOKEN must be set (at least 24 characters)")
    host = env.get("ABSA_SERVICE_HOST", "127.0.0.1")
    if host not in ("127.0.0.1", "localhost", "::1") and env.get("ABSA_SERVICE_ALLOW_REMOTE") != "yes":
        raise ConfigError("refusing to bind a non-loopback host without ABSA_SERVICE_ALLOW_REMOTE=yes")
    try:
        port = int(env.get("ABSA_SERVICE_PORT", "8765"))
        seed = int(env.get("ABSA_SEED", str(I.DEFAULT_SEED)))
        max_batch = int(env.get("ABSA_MAX_BATCH", "32"))
        max_chars = int(env.get("ABSA_MAX_TEXT_CHARS", "4000"))
    except ValueError as exc:
        raise ConfigError(f"invalid numeric setting: {exc}") from exc
    if not (0 <= port <= 65535) or seed not in I.CHECKPOINTS or not (1 <= max_batch <= 128) or not (1 <= max_chars <= I.MAX_CHARS):
        raise ConfigError("ABSA_SERVICE_PORT/ABSA_SEED/ABSA_MAX_BATCH/ABSA_MAX_TEXT_CHARS out of range")
    return {"token": token, "host": host, "port": port, "seed": seed, "device": env.get("ABSA_DEVICE", "cpu"),
            "max_batch": max_batch, "max_chars": max_chars}


class AbsaService:
    """Holds the loaded predictor; one inference at a time (CPU-bound, avoids oversubscription)."""

    def __init__(self, predictor, config):
        self.predictor, self.config = predictor, config
        self.lock = threading.Lock()
        self.started = time.time()
        self.stats = {"requests": 0, "reviews": 0, "item_errors": 0, "failed_requests": 0}

    def identity(self):
        m = self.predictor.metadata
        return {"id": m["model"], "seed": m["seed"], "checkpoint_sha256": m["checkpoint_sha256"],
                "taxonomy_version": m["taxonomy_version"], "preprocessing_version": m["preprocessing_version"],
                "base_model_revision": m["base_model_revision"], "aspects": m["aspects"], "labels": list(m["labels"]),
                "device": m["device"], "precision": m["precision"], "probability_note": m["probability_note"]}

    def health(self):
        return {"status": "ok", "api_version": API_VERSION, "model": self.identity(),
                "uptime_s": round(time.time() - self.started, 1), "stats": dict(self.stats),
                "limits": {"max_batch": self.config["max_batch"], "max_text_chars": self.config["max_chars"]}}

    def validate_request(self, payload):
        """Return (ids, texts) or raise ValueError with a client-safe message."""
        if not isinstance(payload, dict) or set(payload) != {"reviews"} or not isinstance(payload["reviews"], list):
            raise ValueError("body must be {\"reviews\": [...]}")
        rows = payload["reviews"]
        if not 1 <= len(rows) <= self.config["max_batch"]:
            raise ValueError(f"reviews must contain 1..{self.config['max_batch']} items")
        ids, texts = [], []
        for row in rows:
            if not isinstance(row, dict) or set(row) != {"id", "text"} or not isinstance(row["id"], str) \
                    or not 1 <= len(row["id"]) <= 64 or not isinstance(row["text"], str):
                raise ValueError("each review must be {\"id\": string(1..64), \"text\": string}")
            if len(row["text"]) > self.config["max_chars"]:
                raise ValueError(f"review text longer than {self.config['max_chars']} characters")
            ids.append(row["id"])
            texts.append(row["text"])
        if len(set(ids)) != len(ids):
            raise ValueError("review ids must be unique")
        return ids, texts

    def predict(self, payload):
        ids, texts = self.validate_request(payload)
        with self.lock:
            records = self.predictor.predict_batch(texts, ids)
        items = []
        for r in records:
            if r["status"] != "ok":
                items.append({"id": r["id"], "status": "error", "error": {"code": r["error"]["code"]}})
                continue
            items.append({"id": r["id"], "status": "ok",
                          "labels": {a: r["predictions"][a]["label"] for a in I.ASPECTS},
                          "probabilities": {a: r["predictions"][a]["probabilities"] for a in I.ASPECTS},
                          "n_tokens": r["n_tokens"], "truncated": r["truncated"]})
        self.stats["requests"] += 1
        self.stats["reviews"] += len(items)
        self.stats["item_errors"] += sum(i["status"] != "ok" for i in items)
        return {"api_version": API_VERSION, "model": self.identity(), "items": items}


def make_handler(service):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "GlowMeAbsa/1"

        def log_message(self, fmt, *args):            # method, path and status only; never bodies
            LOG.info("%s %s -> %s", self.command, self.path.split("?")[0], args[1] if len(args) > 1 else "")

        def _send(self, status, body):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path.split("?")[0] != "/health":
                return self._send(404, {"error": {"code": "NOT_FOUND"}})
            return self._send(200, service.health())

        def do_POST(self):
            # Read the (bounded) body first so an early error never leaves unread bytes on the socket.
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = -1
            if length <= 0 or length > MAX_BODY_BYTES:
                self.close_connection = True
                return self._send(413 if length > MAX_BODY_BYTES else 400, {"error": {"code": "PAYLOAD_TOO_LARGE" if length > MAX_BODY_BYTES else "BAD_REQUEST"}})
            raw = self.rfile.read(length)
            if self.path.split("?")[0] != "/v1/absa/predict":
                return self._send(404, {"error": {"code": "NOT_FOUND"}})
            supplied = self.headers.get("X-ABSA-Token", "")
            if not hmac.compare_digest(supplied.encode("utf-8"), service.config["token"].encode("utf-8")):
                return self._send(401, {"error": {"code": "UNAUTHORIZED"}})
            if "application/json" not in (self.headers.get("Content-Type") or ""):
                return self._send(415, {"error": {"code": "UNSUPPORTED_MEDIA_TYPE"}})
            try:
                payload = json.loads(raw.decode("utf-8"))
                result = service.predict(payload)
            except (UnicodeDecodeError, json.JSONDecodeError):
                return self._send(400, {"error": {"code": "BAD_REQUEST", "message": "body is not valid UTF-8 JSON"}})
            except ValueError as exc:
                return self._send(400, {"error": {"code": "BAD_REQUEST", "message": str(exc)}})
            except I.SegmenterError as exc:
                service.stats["failed_requests"] += 1
                LOG.error("segmenter failure: %s", exc.code)
                return self._send(503, {"error": {"code": exc.code}})
            except Exception as exc:                     # noqa: BLE001 — report type only, never review text
                service.stats["failed_requests"] += 1
                LOG.error("inference failure: %s", type(exc).__name__)
                return self._send(500, {"error": {"code": "INFERENCE_FAILED"}})
            return self._send(200, result)

    return Handler


def build_server(service, host, port):
    server = ThreadingHTTPServer((host, port), make_handler(service))
    server.daemon_threads = True
    return server


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        config = load_config()
    except ConfigError as exc:
        LOG.error("configuration error: %s", exc)
        return 2
    LOG.info("loading E1 seed %s on %s ...", config["seed"], config["device"])
    try:
        predictor = I.E1Predictor(seed=config["seed"], device=config["device"], batch_size=config["max_batch"])
    except I.InferenceError as exc:
        LOG.error("model loading failed: %s %s", exc.code, exc)
        return exc.exit_code
    service = AbsaService(predictor, config)
    server = build_server(service, config["host"], config["port"])
    LOG.info("model %s sha256=%s loaded in %.1fs; listening on http://%s:%s", predictor.metadata["model"],
             predictor.metadata["checkpoint_sha256"][:12], predictor.load_info["total_s"], config["host"], server.server_port)
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=server.shutdown, daemon=True).start())
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        LOG.info("stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
