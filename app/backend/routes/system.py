import socket

from flask import Blueprint, Response, jsonify
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from config import APP_VERSION

system_bp = Blueprint("system", __name__)


@system_bp.get("/healthz")
def healthz():
    return jsonify({"status": "ok", "version": APP_VERSION}), 200


@system_bp.get("/api/health")
def api_health():
    return jsonify(
        {
            "status": "ok",
            "version": APP_VERSION,
            "hostname": socket.gethostname(),
        }
    ), 200


@system_bp.get("/metrics")
def metrics():
    return Response(generate_latest(), status=200, mimetype=CONTENT_TYPE_LATEST)
