import unittest
from unittest.mock import patch

import app as backend_app
from pymysql.err import OperationalError as PyMySQLOperationalError
from sqlalchemy.exc import OperationalError


class DatabaseHealthTests(unittest.TestCase):
    def setUp(self):
        self.app = backend_app.app
        self.client = self.app.test_client()

    def test_driver_error_code_is_logged_without_sensitive_exception_details(self):
        connection_error = PyMySQLOperationalError(
            2003,
            "connection failed for mysql://db-user:db-password@db.example/app "
            "API_KEY=example-key",
        )
        error = OperationalError(
            "SELECT 1",
            {"username": "db-user", "password": "db-password"},
            connection_error,
        )
        with self.app.app_context():
            engine = backend_app.db.engine

        with patch.object(engine, "connect", side_effect=error):
            with self.assertLogs(self.app.logger, level="ERROR") as logs:
                response = self.client.get("/api/db-health")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.get_json(),
            {
                "status": "error",
                "message": "Database health check failed.",
            },
        )
        log_output = "\n".join(logs.output)
        self.assertIn("category=OperationalError", log_output)
        self.assertIn("driver_category=OperationalError", log_output)
        self.assertIn("driver_code=2003", log_output)
        for sensitive_value in (
            "mysql://",
            "db-user",
            "db-password",
            "db.example",
            "API_KEY",
            "example-key",
            "SELECT 1",
            "username",
        ):
            with self.subTest(sensitive_value=sensitive_value):
                self.assertNotIn(sensitive_value, log_output)


if __name__ == "__main__":
    unittest.main()
