import asyncio
import json
import os
import re

from flask import current_app, request
from google import genai
from google.genai import types
from sqlalchemy.exc import SQLAlchemyError

from database.db import db
from models.transcription import Transcription


MODEL_NAME = "gemini-3.5-transcribe-live"
LANGUAGE_CODE_PATTERN = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")


def _send_event(websocket, event):
    websocket.send(json.dumps(event))


def register_speech_routes(sock):
    @sock.route("/api/transcriptions/live")
    def live_transcription(websocket):
        origin = request.headers.get("Origin")
        if origin and origin not in current_app.config["CORS_ORIGINS"]:
            _send_event(
                websocket,
                {"type": "error", "message": "This origin is not allowed."},
            )
            return

        api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        if not api_key:
            _send_event(
                websocket,
                {"type": "error", "message": "Gemini API key is not configured."},
            )
            return

        try:
            start_message = websocket.receive()
            if not isinstance(start_message, str):
                _send_event(
                    websocket,
                    {"type": "error", "message": "A start message is required."},
                )
                return

            start_data = json.loads(start_message)
            if not isinstance(start_data, dict) or start_data.get("type") != "start":
                _send_event(
                    websocket,
                    {"type": "error", "message": "Invalid transcription start request."},
                )
                return

            language = start_data.get("language", "auto")
            if (
                not isinstance(language, str)
                or len(language) > 50
                or (language != "auto" and not LANGUAGE_CODE_PATTERN.fullmatch(language))
            ):
                _send_event(
                    websocket,
                    {"type": "error", "message": "Unsupported language selection."},
                )
                return

            asyncio.run(_run_live_session(websocket, api_key, language))
        except (json.JSONDecodeError, TypeError):
            _send_event(
                websocket,
                {"type": "error", "message": "Invalid transcription start request."},
            )
        except Exception as exc:
            current_app.logger.exception(
                "Gemini Live transcription session failed (%s): %s",
                type(exc).__name__,
                exc,
            )
            try:
                _send_event(
                    websocket,
                    {"type": "error", "message": "The transcription session failed."},
                )
            except Exception:
                current_app.logger.info("Transcription client disconnected.")


async def _run_live_session(websocket, api_key, language):
    client = genai.Client(
        api_key=api_key,
        http_options={"api_version": "v1beta"},
    )
    try:
        transcript = await _stream_live_session(client, websocket, language)
    finally:
        await client.aio.aclose()

    if not transcript:
        _send_event(websocket, {"type": "completed", "saved": False})
        return

    transcription = Transcription(
        text=transcript,
        language=language,
    )
    try:
        db.session.add(transcription)
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.error("Failed to save live transcription")
        _send_event(
            websocket,
            {"type": "error", "message": "Transcription could not be saved."},
        )
        return

    _send_event(
        websocket,
        {
            "type": "saved",
            "transcription": {
                "id": transcription.id,
                "text": transcription.text,
                "language": transcription.language,
                "created_at": (
                    transcription.created_at.isoformat()
                    if transcription.created_at
                    else None
                ),
            },
        },
    )


async def _stream_live_session(client, websocket, language):
    language_codes = [] if language == "auto" else [language]
    config = types.LiveConnectConfig(
        response_modalities=["TEXT"],
        input_audio_transcription=types.AudioTranscriptionConfig(
            language_codes=language_codes,
        ),
    )
    transcript_segments = []
    stop_requested = asyncio.Event()

    async with client.aio.live.connect(model=MODEL_NAME, config=config) as session:
        _send_event(websocket, {"type": "ready", "model": MODEL_NAME})

        async def send_audio():
            while True:
                message = await asyncio.to_thread(websocket.receive)
                if message is None:
                    await session.send_realtime_input(audio_stream_end=True)
                    stop_requested.set()
                    return

                if isinstance(message, bytes):
                    await session.send_realtime_input(
                        audio=types.Blob(
                            data=message,
                            mime_type="audio/pcm;rate=16000",
                        )
                    )
                    continue

                try:
                    control = json.loads(message)
                except (json.JSONDecodeError, TypeError):
                    continue

                if isinstance(control, dict) and control.get("type") == "stop":
                    await session.send_realtime_input(audio_stream_end=True)
                    stop_requested.set()
                    return

        async def receive_transcription():
            async for response in session.receive():
                content = response.server_content
                if not content:
                    continue

                interim = content.interim_input_transcription
                if interim and interim.text:
                    _send_event(
                        websocket,
                        {"type": "interim", "text": interim.text},
                    )

                final = content.input_transcription
                if final and final.text:
                    transcript_segments.append(final.text.strip())
                    _send_event(
                        websocket,
                        {"type": "final", "text": final.text},
                    )

                if stop_requested.is_set() and content.turn_complete:
                    return

        input_task = asyncio.create_task(send_audio())
        output_task = asyncio.create_task(receive_transcription())
        done, _ = await asyncio.wait(
            {input_task, output_task},
            return_when=asyncio.FIRST_COMPLETED,
        )

        if output_task in done:
            await output_task
            if not input_task.done():
                input_task.cancel()
                await asyncio.gather(input_task, return_exceptions=True)
        else:
            await input_task
            try:
                await asyncio.wait_for(output_task, timeout=5)
            except asyncio.TimeoutError:
                output_task.cancel()
                await asyncio.gather(output_task, return_exceptions=True)

    return " ".join(
        segment for segment in transcript_segments if segment
    ).strip()