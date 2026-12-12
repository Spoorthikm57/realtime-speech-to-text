import unittest
from unittest.mock import patch

from flask import Flask
from sqlalchemy.exc import SQLAlchemyError

from database.db import db
from routes.transcription_routes import transcription_bp


class TranscriptionApiTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(
            TESTING=True,
            SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
            SQLALCHEMY_TRACK_MODIFICATIONS=False,
        )
        db.init_app(self.app)
        self.app.register_blueprint(transcription_bp)
        with self.app.app_context():
            db.create_all()
        self.client = self.app.test_client()

    def tearDown(self):
        with self.app.app_context():
            db.session.remove()
            db.drop_all()

    def test_create_rejects_missing_or_empty_fields(self):
        for payload in (
            {},
            {"text": "hello"},
            {"text": " ", "language": "en"},
            {"text": "hello", "language": "x" * 51},
        ):
            with self.subTest(payload=payload):
                response = self.client.post("/api/transcriptions", json=payload)
                self.assertEqual(response.status_code, 400)

    def test_database_errors_are_logged_safely_and_return_generic_response(self):
        error_message = (
            "DATABASE_URL=mysql://db-user:db-password@db.example/app "
            "API_KEY=example-key"
        )
        with patch(
            "routes.transcription_routes.db.session.commit",
            side_effect=SQLAlchemyError(error_message),
        ):
            with self.assertLogs(self.app.logger, level="ERROR") as logs:
                response = self.client.post(
                    "/api/transcriptions",
                    json={"text": "hello", "language": "en"},
                )

        self.assertEqual(response.status_code, 500)
        self.assertEqual(
            response.get_json(),
            {"error": "Failed to save transcription"},
        )
        log_output = "\n".join(logs.output)
        self.assertIn("SQLAlchemyError", log_output)
        self.assertNotIn("db-password", log_output)
        self.assertNotIn("example-key", log_output)
        self.assertNotIn("DATABASE_URL", log_output)

    def test_create_list_search_and_get_transcription(self):
        first = self.client.post(
            "/api/transcriptions",
            json={"text": "Hello there", "language": "en-US"},
        )
        second = self.client.post(
            "/api/transcriptions",
            json={"text": "नमस्ते", "language": "hi-IN"},
        )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        first_record = first.get_json()
        second_record = second.get_json()
        self.assertIn("id", first_record)
        self.assertEqual(first_record["text"], "Hello there")
        self.assertEqual(first_record["language"], "en-US")

        listing = self.client.get("/api/transcriptions").get_json()["transcriptions"]
        self.assertEqual(
            [record["id"] for record in listing],
            [second_record["id"], first_record["id"]],
        )
        filtered = self.client.get("/api/transcriptions?q=नमस्ते")
        self.assertEqual(len(filtered.get_json()["transcriptions"]), 1)

        detail = self.client.get(f"/api/transcriptions/{first_record['id']}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.get_json()["id"], first_record["id"])
        self.assertEqual(self.client.get("/api/transcriptions/99999").status_code, 404)

    def test_update_validates_and_persists_changes(self):
        created = self.client.post(
            "/api/transcriptions",
            json={"text": "old text", "language": "en-US"},
        ).get_json()
        url = f"/api/transcriptions/{created['id']}"

        invalid = self.client.put(url, json={"text": "updated"})
        self.assertEqual(invalid.status_code, 400)

        updated = self.client.put(
            url,
            json={"text": "new text", "language": "fr-FR"},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["text"], "new text")
        self.assertEqual(updated.get_json()["language"], "fr-FR")
        self.assertEqual(
            self.client.put(
                "/api/transcriptions/99999",
                json={"text": "text", "language": "en-US"},
            ).status_code,
            404,
        )

    def test_delete_removes_existing_record(self):
        created = self.client.post(
            "/api/transcriptions",
            json={"text": "remove me", "language": "en-US"},
        ).get_json()
        url = f"/api/transcriptions/{created['id']}"

        self.assertEqual(self.client.delete(url).status_code, 200)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)


if __name__ == "__main__":
    unittest.main()
