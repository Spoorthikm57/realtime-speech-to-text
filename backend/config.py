
import os
from dotenv import load_dotenv
from sqlalchemy.engine import make_url

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

load_dotenv(os.path.join(BASE_DIR, ".env"))


def _database_uri():
    database_uri = os.getenv("DATABASE_URL")
    if not database_uri:
        return database_uri

    url = make_url(database_uri)
    if url.get_backend_name() == "mysql" and url.drivername != "mysql+pymysql":
        return url.set(drivername="mysql+pymysql").render_as_string(
            hide_password=False
        )

    return database_uri


class Config:
    SQLALCHEMY_DATABASE_URI = _database_uri()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_recycle": 300,
        "connect_args": {
            "ssl_ca": os.path.join(BASE_DIR, "certs", "isrgrootx1.pem"),
            "ssl_verify_cert": True,
            "ssl_verify_identity": True,
        },
    }
