import logging
import sys

from flask import Flask, Response, request

from config import JWT_SECRET, MAX_RECEIPT_BYTES, MIN_JWT_SECRET_BYTES
from errors import register_error_handlers
from extensions import HTTP_REQUESTS_TOTAL
from models import init_storage_and_db
from routes import auth_bp, groups_bp, ledger_bp, system_bp


def _configure_logging(flask_app: Flask) -> None:
    """Configure stdout INFO logging so container logs capture runtime diagnostics."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(logging.INFO)
    handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%Y-%m-%dT%H:%M:%S%z")
    )
    flask_app.logger.handlers.clear()
    flask_app.logger.addHandler(handler)
    flask_app.logger.setLevel(logging.INFO)
    flask_app.logger.propagate = False


def create_app() -> Flask:
    """Create and configure the ClearLedger Flask application."""
    flask_app = Flask(__name__)
    flask_app.config["MAX_CONTENT_LENGTH"] = MAX_RECEIPT_BYTES * 2 + 1024 * 1024

    _configure_logging(flask_app)
    if JWT_SECRET and len(JWT_SECRET.encode("utf-8")) < MIN_JWT_SECRET_BYTES:
        flask_app.logger.warning(
            "JWT_SECRET length (%d bytes) is below RFC 7518 minimum (%d bytes)",
            len(JWT_SECRET.encode("utf-8")),
            MIN_JWT_SECRET_BYTES,
        )
    init_storage_and_db()
    register_error_handlers(flask_app)

    flask_app.register_blueprint(system_bp)
    flask_app.register_blueprint(auth_bp)
    flask_app.register_blueprint(groups_bp)
    flask_app.register_blueprint(ledger_bp)

    @flask_app.after_request
    def record_request_metrics(response: Response) -> Response:
        endpoint = request.endpoint or "unknown"
        HTTP_REQUESTS_TOTAL.labels(
            method=request.method,
            endpoint=endpoint,
            status=str(response.status_code),
        ).inc()
        return response

    return flask_app


app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
