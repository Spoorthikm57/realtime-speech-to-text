from flask import Flask, jsonify
from flask_cors import CORS
from config import Config
from database.db import db
from models.transcription import Transcription
from sqlalchemy import text

app = Flask(__name__)

# Load database configuration
app.config.from_object(Config)

# Enable frontend-backend communication
CORS(app)

# Initialize SQLAlchemy
db.init_app(app)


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


@app.route("/api/db-health")
def database_health():
    try:
        with db.engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return jsonify({
            "status": "success",
            "message": "MySQL database connected successfully!"
        })

    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500


if __name__ == "__main__":
    with app.app_context():
        db.create_all()

    app.run(debug=True, port=5000)
