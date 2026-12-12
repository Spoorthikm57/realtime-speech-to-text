from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import or_
from sqlalchemy.exc import SQLAlchemyError

from database.db import db
from models.transcription import Transcription


transcription_bp = Blueprint("transcriptions", __name__)


def _serialize_transcription(transcription):
    return {
        "id": transcription.id,
        "text": transcription.text,
        "language": transcription.language,
        "created_at": (
            transcription.created_at.isoformat()
            if transcription.created_at
            else None
        ),
    }


def _read_transcription_payload():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None

    text = data.get("text")
    language = data.get("language")
    if (
        not isinstance(text, str)
        or not text.strip()
        or not isinstance(language, str)
        or not language.strip()
        or len(language.strip()) > 50
    ):
        return None

    return {"text": text.strip(), "language": language.strip()}


@transcription_bp.route("/api/transcriptions", methods=["POST"])
def create_transcription():
    data = _read_transcription_payload()
    if data is None:
        return jsonify({
            "error": "Text and language are required; language must be 50 characters or fewer"
        }), 400

    transcription = Transcription(**data)
    try:
        db.session.add(transcription)
        db.session.commit()
    except SQLAlchemyError as error:
        db.session.rollback()
        current_app.logger.error(
            "Failed to save transcription (%s)", type(error).__name__
        )
        return jsonify({"error": "Failed to save transcription"}), 500

    return jsonify(_serialize_transcription(transcription)), 201


@transcription_bp.route("/api/transcriptions", methods=["GET"])
def list_transcriptions():
    query = request.args.get("q", "").strip()
    transcriptions_query = Transcription.query
    if query:
        search_pattern = f"%{query}%"
        transcriptions_query = transcriptions_query.filter(
            or_(
                Transcription.text.ilike(search_pattern),
                Transcription.language.ilike(search_pattern),
            )
        )

    try:
        transcriptions = transcriptions_query.order_by(
            Transcription.created_at.desc(),
            Transcription.id.desc(),
        ).all()
    except SQLAlchemyError as error:
        db.session.rollback()
        current_app.logger.error(
            "Failed to fetch transcriptions (%s)", type(error).__name__
        )
        return jsonify({"error": "Failed to fetch transcriptions"}), 500

    return jsonify({
        "transcriptions": [
            _serialize_transcription(transcription)
            for transcription in transcriptions
        ]
    })


@transcription_bp.route("/api/transcriptions/<int:transcription_id>", methods=["GET"])
def get_transcription(transcription_id):
    try:
        transcription = db.session.get(Transcription, transcription_id)
    except SQLAlchemyError as error:
        db.session.rollback()
        current_app.logger.error(
            "Failed to fetch transcription (%s)", type(error).__name__
        )
        return jsonify({"error": "Failed to fetch transcription"}), 500

    if transcription is None:
        return jsonify({"error": "Transcription not found"}), 404

    return jsonify(_serialize_transcription(transcription))


@transcription_bp.route(
    "/api/transcriptions/<int:transcription_id>",
    methods=["PUT"],
)
def update_transcription(transcription_id):
    data = _read_transcription_payload()
    if data is None:
        return jsonify({
            "error": "Text and language are required; language must be 50 characters or fewer"
        }), 400

    try:
        transcription = db.session.get(Transcription, transcription_id)
        if transcription is None:
            return jsonify({"error": "Transcription not found"}), 404

        transcription.text = data["text"]
        transcription.language = data["language"]
        db.session.commit()
    except SQLAlchemyError as error:
        db.session.rollback()
        current_app.logger.error(
            "Failed to update transcription (%s)", type(error).__name__
        )
        return jsonify({"error": "Failed to update transcription"}), 500

    return jsonify(_serialize_transcription(transcription))


@transcription_bp.route(
    "/api/transcriptions/<int:transcription_id>",
    methods=["DELETE"],
)
def delete_transcription(transcription_id):
    try:
        transcription = db.session.get(Transcription, transcription_id)
        if transcription is None:
            return jsonify({"error": "Transcription not found"}), 404

        db.session.delete(transcription)
        db.session.commit()
    except SQLAlchemyError as error:
        db.session.rollback()
        current_app.logger.error(
            "Failed to delete transcription (%s)", type(error).__name__
        )
        return jsonify({"error": "Failed to delete transcription"}), 500

    return jsonify({"message": "Transcription deleted successfully"})