# VoxScript

VoxScript is a real-time, multilingual speech-to-text dashboard. It captures
microphone audio in the browser, streams 16 kHz mono PCM through a Flask
WebSocket endpoint to Google's Gemini Live transcription API, and stores
completed transcripts in MySQL.

## Features

- Live microphone capture with progressive interim and finalized text.
- Gemini Live automatic language detection or selectable speech language.
- Persistent transcription history with search, view, edit, and delete.
- Flask JSON CRUD API backed by SQLAlchemy and MySQL.
- Microphone, network, API, and database error states.
- Responsive React dashboard.

## Technology

- Frontend: React, Vite, JavaScript, CSS, Lucide React, Web Audio API.
- Backend: Python, Flask, Flask-CORS, Flask-Sock, SQLAlchemy.
- Speech recognition: Google Gemini Live API (`gemini-3.5-transcribe-live`).
- Database: MySQL (`speech_to_text`, `transcriptions`).

## Project structure

```text
backend/
  app.py
  config.py
  database/db.py
  models/transcription.py
  routes/transcription_routes.py
  services/speech_service.py
  tests/test_transcription_routes.py
  requirements.txt
frontend/
  public/pcm-processor.js
  src/App.jsx
  src/App.css
  src/index.css
  src/main.jsx
  package.json
```

## Prerequisites

- Python 3.10 or later.
- Node.js 20.19+ (or 22.12+) and npm.
- MySQL 8 or compatible server.
- A Google AI Studio API key with Gemini Live API access.
- A modern browser with microphone and AudioWorklet support. Microphone access
  requires HTTPS in production; localhost is permitted for development.

## MySQL setup

Create the database if it does not already exist:

```sql
CREATE DATABASE speech_to_text
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

The application uses SQLAlchemy's existing `transcriptions` model and calls
`db.create_all()` when started directly, which creates a missing table but does
not replace an existing one. The expected columns are `id`, `text`, `language`,
and `created_at`.

## Configuration

Create `backend/.env` (do not commit it) and supply your own values:

```dotenv
DATABASE_URL=mysql+pymysql://USER:PASSWORD@localhost:3306/speech_to_text
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
FLASK_DEBUG=false
```

URL-encode special characters in the database username or password. The API key
is read only by the backend and is never sent to the frontend. The backend also
accepts `GOOGLE_API_KEY` as a compatibility fallback.

Optionally create `frontend/.env` to set the API base URL:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:5000
```

This frontend variable is a public service URL; never put credentials or API
keys in any `VITE_` variable. Add the exact frontend origin to `CORS_ORIGINS`
when using a different development or production domain.
The Flask debugger is disabled by default; enable it only for local
development by setting `FLASK_DEBUG=true`.

## Run locally

### Backend (PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

The API listens on `http://127.0.0.1:5000`. Configure `.env` before starting.

### Frontend (a second terminal)

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`) and grant microphone
permission when prompted.

## REST API

JSON errors are returned as `{"error":"..."}`. Create and update require
non-empty `text` and `language` strings; `language` can be `auto` or a language
tag and may be at most 50 characters. List results are newest first.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/transcriptions` | Create a saved transcription; returns the record and generated `id` (`201`). |
| `GET` | `/api/transcriptions` | List saved records. Optional `?q=...` searches text and language. |
| `GET` | `/api/transcriptions/<id>` | Fetch one record (`404` if absent). |
| `PUT` | `/api/transcriptions/<id>` | Replace text and language (`404` if absent). |
| `DELETE` | `/api/transcriptions/<id>` | Delete one record (`404` if absent). |
| `GET` | `/api/health` | Check API availability. |
| `GET` | `/api/db-health` | Check database connectivity without returning connection details. |
| WebSocket | `/api/transcriptions/live` | Stream browser PCM audio and receive transcript events. |

Example create request:

```json
{
  "text": "Hello from VoxScript.",
  "language": "en-US"
}
```

## Gemini Live API

The backend opens a Google Gen AI SDK Live session with the
`gemini-3.5-transcribe-live` model using the `v1beta` API. The browser
AudioWorklet downsamples microphone input to mono, signed 16-bit PCM at 16 kHz
and sends short binary chunks to Flask. Flask forwards the chunks as
`audio/pcm;rate=16000`, relays interim/final transcription events, signals the
end of the stream, and saves the completed transcript to MySQL. An empty
language-code list requests automatic language detection; a selected language
is passed to the Live API.

See the current [Gemini Live transcription
documentation](https://ai.google.dev/gemini-api/docs/live-api/live-transcribe)
for API and model availability. Google account/API-key access, regional
availability, and applicable quota are managed outside this repository.

## Tests and checks

Backend tests use an isolated in-memory SQLite database:

```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m py_compile app.py config.py database\db.py models\transcription.py routes\transcription_routes.py services\speech_service.py
```

Frontend build and lint:

```powershell
cd frontend
npm run build
npm run lint
```

For a real integration check, start MySQL and Flask, verify `/api/db-health`,
then start Vite, grant microphone permission, and complete a recording with a
valid Gemini API key. Unit tests and frontend builds do not validate Google
credentials, live MySQL availability, browser microphone permission, or
Gemini's real-time response.

## Known limitations

- Browser microphone access and the Gemini service require an active network
  connection; live speech sent to Google is processed under Google's service
  terms.
- Automatic language detection is stored as `auto` because the Live
  transcription event does not return a detected language tag in the current
  integration.
- WebSocket proxying and a production WSGI server must be configured to
  support long-lived connections when deploying.
- Live API access, quota, and current model availability depend on the Google
  project and may change independently of this application.
