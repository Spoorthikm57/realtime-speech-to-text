from flask import Blueprint, current_app, jsonify, request

from database.db import db
from models.transcription import Transcription


transcription_bp = Blueprint("transcriptions", __name__)


@transcription_bp.route("/api/transcriptions", methods=["POST"])
def create_transcription():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    text = data.get("text")
    language = data.get("language")
    if (
        not isinstance(text, str)
        or not text.strip()
        or not isinstance(language, str)
        or not language.strip()
    ):
        return jsonify({"error": "Both text and language are required"}), 400

    transcription = Transcription(text=text, language=language)
    try:
        db.session.add(transcription)
        db.session.commit()
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Failed to save transcription")
        return jsonify({"error": "Failed to save transcription"}), 500

    return jsonify({
        "id": transcription.id,
        "text": transcription.text,
        "language": transcription.language,
        "created_at": transcription.created_at.isoformat(),
    }), 201