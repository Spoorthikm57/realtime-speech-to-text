import os
import unittest
from unittest.mock import patch

from sqlalchemy.engine import make_url

from config import BASE_DIR, Config, _database_uri


class DatabaseConfigTests(unittest.TestCase):
    def test_mysql_urls_use_pymysql(self):
        with patch.dict(
            os.environ,
            {"DATABASE_URL": "mysql://db-user:db-password@db.example/app"},
        ):
            url = make_url(_database_uri())

        self.assertEqual(url.drivername, "mysql+pymysql")

    def test_tidb_engine_uses_verified_backend_ca_and_recycles_connections(self):
        engine_options = Config.SQLALCHEMY_ENGINE_OPTIONS
        connect_args = engine_options["connect_args"]

        self.assertEqual(engine_options["pool_recycle"], 300)
        self.assertEqual(
            connect_args["ssl_ca"],
            os.path.join(BASE_DIR, "certs", "isrgrootx1.pem"),
        )
        self.assertTrue(os.path.isfile(connect_args["ssl_ca"]))
        self.assertTrue(connect_args["ssl_verify_cert"])
        self.assertTrue(connect_args["ssl_verify_identity"])


if __name__ == "__main__":
    unittest.main()
