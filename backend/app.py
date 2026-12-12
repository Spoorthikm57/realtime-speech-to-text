import os

from flask import Flask, jsonify
from flask_cors import CORS
from config import Config
from database.db import db
from flask_sock import Sock
from models.transcription import Transcription
from routes.transcription_routes import transcription_bp
from services.speech_service import register_speech_routes
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

app = Flask(__name__)

# Load database configuration
app.config.from_object(Config)

# Enable frontend-backend communication for configured browser origins.
cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]
app.config["CORS_ORIGINS"] = cors_origins
CORS(app, resources={r"/api/*": {"origins": cors_origins}})

# Initialize SQLAlchemy
db.init_app(app)
app.register_blueprint(transcription_bp)
sock = Sock(app)
register_speech_routes(sock)


@app.route("/")
def home():
    return jsonify({
        "message": "Speech-to-Text API is running!",
        "status": "success"
    })


@app.route("/api/health")
def health():
    return jsonify({
        "status": "healthy",
        "service": "Speech-to-Text Backend"
    })


def _safe_database_error_details(error):
    driver_error = error.orig if isinstance(error, DBAPIError) else None
    driver_category = (
        type(driver_error).__name__ if driver_error is not None else "unavailable"
    )
    driver_code = "unavailable"
    if driver_error is not None:
        error_args = getattr(driver_error, "args", ())
        if (
            error_args
            and isinstance(error_args[0], int)
            and not isinstance(error_args[0], bool)
        ):
            driver_code = str(error_args[0])

    return type(error).__name__, driver_category, driver_code


@app.route("/api/db-health")
def database_health():
    try:
        with db.engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return jsonify({
            "status": "success",
            "message": "MySQL database connected successfully!"
        })

    except Exception as error:
        error_category, driver_category, driver_code = (
            _safe_database_error_details(error)
        )
        app.logger.error(
            "Database health check failed "
            "(category=%s, driver_category=%s, driver_code=%s)",
            error_category,
            driver_category,
            driver_code,
        )
        return jsonify({
            "status": "error",
            "message": "Database health check failed."
        }), 503


if __name__ == "__main__":
    with app.app_context():
        db.create_all()

    app.run(
        debug=os.getenv("FLASK_DEBUG", "false").lower() == "true",
        port=5000,
    )
