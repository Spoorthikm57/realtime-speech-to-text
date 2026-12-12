import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Languages,
  LoaderCircle,
  Mic,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import "./App.css";

const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:5000"
).replace(/\/$/, "");
const WS_BASE = API_BASE.replace(/^http:/, "ws:").replace(/^https:/, "wss:");

const LANGUAGES = [
  { value: "auto", label: "Auto-detect language" },
  { value: "en-US", label: "English" },
  { value: "hi-IN", label: "Hindi" },
  { value: "es-ES", label: "Spanish" },
  { value: "fr-FR", label: "French" },
  { value: "de-DE", label: "German" },
  { value: "pt-BR", label: "Portuguese" },
  { value: "ja-JP", label: "Japanese" },
  { value: "zh-CN", label: "Chinese" },
  { value: "ar-SA", label: "Arabic" },
  { value: "ta-IN", label: "Tamil" },
  { value: "te-IN", label: "Telugu" },
];

async function requestApi(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error("Cannot reach the backend. Check that Flask is running.");
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || "The request could not be completed.");
  }
  return result;
}

function languageLabel(value) {
  return LANGUAGES.find((item) => item.value === value)?.label || value || "Unknown";
}

function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDraftSaved, setIsDraftSaved] = useState(false);
  const [transcription, setTranscription] = useState("");
  const [interim, setInterim] = useState("");
  const [language, setLanguage] = useState("auto");
  const [history, setHistory] = useState([]);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [editLanguage, setEditLanguage] = useState("auto");

  const socketRef = useRef(null);
  const streamRef = useRef(null);
  const audioContextRef = useRef(null);
  const sourceRef = useRef(null);
  const processorRef = useRef(null);
  const silentGainRef = useRef(null);
  const transcriptionRef = useRef("");
  const socketCloseHandledRef = useRef(false);

  const updateTranscription = useCallback((value) => {
    transcriptionRef.current = value;
    setTranscription(value);
    setIsDraftSaved(false);
  }, []);

  const refreshHistory = useCallback(async (query = "") => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const suffix = query.trim()
        ? `?q=${encodeURIComponent(query.trim())}`
        : "";
      const data = await requestApi(`/api/transcriptions${suffix}`);
      setHistory(data.transcriptions);
    } catch (requestError) {
      setHistoryError(requestError.message);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => refreshHistory(historyQuery),
      historyQuery ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [historyQuery, refreshHistory]);

  const releaseAudio = useCallback(async () => {
    processorRef.current?.port.close();
    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((track) => track.stop());

    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      await audioContextRef.current.close();
    }

    processorRef.current = null;
    sourceRef.current = null;
    silentGainRef.current = null;
    streamRef.current = null;
    audioContextRef.current = null;
  }, []);

  const appendFinalTranscript = useCallback(
    (text) => {
      const segment = text.trim();
      if (!segment) return;
      const current = transcriptionRef.current.trim();
      updateTranscription(current ? `${current} ${segment}` : segment);
      setInterim("");
    },
    [updateTranscription],
  );

  const handleLiveMessage = useCallback(
    async (message) => {
      if (message.type === "interim") {
        setInterim(message.text || "");
      } else if (message.type === "final") {
        appendFinalTranscript(message.text || "");
      } else if (message.type === "saved") {
        setIsStopping(false);
        setIsDraftSaved(true);
        setNotice("Transcription saved to your history.");
        await refreshHistory(historyQuery);
        socketCloseHandledRef.current = true;
        socketRef.current?.close();
        socketRef.current = null;
      } else if (message.type === "completed") {
        setIsStopping(false);
        setNotice(
          message.saved
            ? "Transcription saved to your history."
            : "Session ended. No speech was available to save.",
        );
        await refreshHistory(historyQuery);
        socketCloseHandledRef.current = true;
        socketRef.current?.close();
        socketRef.current = null;
      } else if (message.type === "error") {
        setError(message.message || "The transcription session failed.");
        setIsRecording(false);
        setIsConnecting(false);
        setIsStopping(false);
        await releaseAudio();
        socketCloseHandledRef.current = true;
        socketRef.current?.close();
        socketRef.current = null;
      }
    },
    [
      appendFinalTranscript,
      historyQuery,
      refreshHistory,
      releaseAudio,
    ],
  );

  const startRecording = async () => {
    setError("");
    setNotice("");
    setInterim("");
    updateTranscription("");

    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      setError("This browser does not support live microphone transcription.");
      return;
    }

    setIsConnecting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      await audioContext.audioWorklet.addModule(
        `${import.meta.env.BASE_URL}pcm-processor.js`,
      );

      const socket = new WebSocket(`${WS_BASE}/api/transcriptions/live`);
      socketRef.current = socket;
      socketCloseHandledRef.current = false;

      let resolveReady;
      let rejectReady;
      const ready = new Promise((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });
      const timeout = window.setTimeout(
        () => rejectReady(new Error("Timed out connecting to transcription.")),
        15000,
      );

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "start", language }));
      };
      socket.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          setError("Received an invalid response from the transcription service.");
          return;
        }

        if (message.type === "ready") {
          window.clearTimeout(timeout);
          resolveReady();
        } else if (message.type === "error") {
          window.clearTimeout(timeout);
          rejectReady(new Error(message.message || "Unable to start transcription."));
          void handleLiveMessage(message);
        } else {
          void handleLiveMessage(message);
        }
      };
      socket.onerror = () => {
        window.clearTimeout(timeout);
        rejectReady(new Error("Could not connect to the transcription service."));
      };
      socket.onclose = () => {
        window.clearTimeout(timeout);
        rejectReady(new Error("The transcription connection closed unexpectedly."));
        if (
          socketRef.current === socket &&
          !socketCloseHandledRef.current
        ) {
          socketRef.current = null;
          setError("The transcription connection was interrupted. Start a new session to continue.");
          void releaseAudio();
        }
        setIsRecording(false);
        setIsConnecting(false);
        setIsStopping(false);
      };

      await ready;
      const source = audioContext.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(audioContext, "pcm-stream-processor");
      const silentGain = audioContext.createGain();
      silentGain.gain.value = 0;
      processor.port.onmessage = (event) => {
        if (
          event.data instanceof ArrayBuffer &&
          socket.readyState === WebSocket.OPEN
        ) {
          socket.send(event.data);
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioContext.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      silentGainRef.current = silentGain;
      setIsRecording(true);
    } catch (startError) {
      setError(
        startError.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow microphone access and try again."
          : startError.message || "Could not start microphone transcription.",
      );
      socketRef.current?.close();
      socketRef.current = null;
      await releaseAudio();
    } finally {
      setIsConnecting(false);
    }
  };

  const stopRecording = async () => {
    setIsRecording(false);
    setIsStopping(true);
    setInterim("");
    const processor = processorRef.current;
    if (processor) {
      await new Promise((resolve) => {
        let timeout;
        const finishFlush = () => {
          window.clearTimeout(timeout);
          processor.port.removeEventListener("message", handleFlush);
          resolve();
        };
        const handleFlush = (event) => {
          if (event.data?.type !== "flushed") return;
          finishFlush();
        };
        processor.port.addEventListener("message", handleFlush);
        timeout = window.setTimeout(finishFlush, 500);
        processor.port.postMessage({ type: "flush" });
      });
    }
    await releaseAudio();

    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "stop" }));
    } else {
      setIsStopping(false);
      setError("The transcription connection was lost before the session ended.");
    }
  };

  const saveDraft = async () => {
    const text = transcriptionRef.current.trim();
    if (!text) {
      setError("Add or transcribe some text before saving.");
      return;
    }

    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await requestApi("/api/transcriptions", {
        method: "POST",
        body: JSON.stringify({ text, language }),
      });
      setIsDraftSaved(true);
      setNotice("Transcription saved to your history.");
      await refreshHistory(historyQuery);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSaving(false);
    }
  };

  const clearDraft = () => {
    updateTranscription("");
    setInterim("");
    setError("");
    setNotice("");
  };

  const openTranscription = async (record) => {
    setError("");
    setEditing(false);
    try {
      const detail = await requestApi(`/api/transcriptions/${record.id}`);
      setSelected(detail);
      setEditText(detail.text);
      setEditLanguage(detail.language);
    } catch (openError) {
      setError(openError.message);
    }
  };

  const saveEdit = async () => {
    if (!selected || !editText.trim()) {
      setError("Transcription text cannot be empty.");
      return;
    }

    setIsSaving(true);
    setError("");
    try {
      const updated = await requestApi(
        `/api/transcriptions/${selected.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            text: editText.trim(),
            language: editLanguage,
          }),
        },
      );
      setSelected(updated);
      setEditing(false);
      setNotice("Transcription updated.");
      await refreshHistory(historyQuery);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteTranscription = async (record) => {
    if (!window.confirm("Delete this transcription permanently?")) return;
    setError("");
    setNotice("");
    try {
      await requestApi(`/api/transcriptions/${record.id}`, {
        method: "DELETE",
      });
      if (selected?.id === record.id) setSelected(null);
      setNotice("Transcription deleted.");
      await refreshHistory(historyQuery);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  const displayedTranscription = [transcription, interim]
    .filter(Boolean)
    .join(transcription && interim ? " " : "");

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <div className="brand-icon">
            <AudioLines size={25} />
          </div>
          <h2>VoxScript</h2>
        </div>
        <span className="status">Speech Intelligence</span>
      </header>

      <main className="container">
        <section className="intro">
          <span className="tag">AI POWERED TRANSCRIPTION</span>
          <h1>Turn your voice into text.</h1>
          <p>
            Speak naturally in multiple languages.
            Your words will be converted into text.
          </p>
        </section>

        {error && (
          <div className="alert error-alert" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <X size={17} />
            </button>
          </div>
        )}
        {notice && (
          <div className="alert success-alert" role="status">
            <CheckCircle2 size={18} />
            <span>{notice}</span>
            <button aria-label="Dismiss message" onClick={() => setNotice("")}>
              <X size={17} />
            </button>
          </div>
        )}

        <section className="record-card">
          <div className="card-heading">
            <div>
              <h2>Live Transcription</h2>
              <p>Start speaking to convert your voice into text.</p>
            </div>
            <Languages size={24} />
          </div>

          <div className="language-control">
            <label htmlFor="recording-language">Speech language</label>
            <select
              id="recording-language"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              disabled={isRecording || isConnecting || isStopping}
            >
              {LANGUAGES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="mic-area">
            <div className={`mic-circle ${isRecording ? "active" : ""}`}>
              {isConnecting ? (
                <LoaderCircle className="spin" size={35} />
              ) : (
                <Mic size={35} />
              )}
            </div>

            <h3>
              {isConnecting
                ? "Connecting to Gemini"
                : isRecording
                  ? "Listening"
                  : isStopping
                    ? "Finalizing transcription"
                    : "Ready to listen"}
            </h3>

            <p>
              {isRecording
                ? "Your microphone audio is streaming through the backend."
                : isStopping
                  ? "Saving the completed speech transcript..."
                  : "Allow microphone access to start a live session."}
            </p>

            {isRecording ? (
              <button className="stop-btn" onClick={stopRecording}>
                <Square size={18} /> Stop Recording
              </button>
            ) : (
              <button
                className="start-btn"
                onClick={startRecording}
                disabled={isConnecting || isStopping}
              >
                {isConnecting || isStopping ? (
                  <LoaderCircle className="spin" size={18} />
                ) : (
                  <Mic size={18} />
                )}
                {isConnecting
                  ? "Connecting..."
                  : isStopping
                    ? "Finishing..."
                    : "Start Recording"}
              </button>
            )}
          </div>

          <div className="transcription-box">
            <div className="transcription-heading">
              <h3>Transcription</h3>
              <span>{isRecording ? "Live text" : "Editable text"}</span>
            </div>

            <textarea
              aria-label="Transcription text"
              placeholder="Your transcribed speech will appear here..."
              value={displayedTranscription}
              onChange={(event) => updateTranscription(event.target.value)}
              disabled={isRecording || isStopping}
            />

            <div className="text-footer">
              <span>{transcription.length} characters</span>
              <div className="draft-actions">
                <button onClick={clearDraft} disabled={!transcription}>
                  <Trash2 size={15} /> Clear
                </button>
                <button
                  className="save-draft-btn"
                  onClick={saveDraft}
                  disabled={
                    isSaving ||
                    isDraftSaved ||
                    isRecording ||
                    isStopping ||
                    !transcription.trim()
                  }
                >
                  {isSaving ? (
                    <LoaderCircle className="spin" size={15} />
                  ) : isDraftSaved ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    <Save size={15} />
                  )}
                  {isDraftSaved ? "Saved" : "Save"}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="history-section">
          <div className="history-heading">
            <div>
              <h2><Clock size={20} /> Transcription History</h2>
              <p>Your saved conversations from MySQL.</p>
            </div>
            <span className="history-count">
              {history.length} {history.length === 1 ? "Record" : "Records"}
            </span>
          </div>

          <div className="history-tools">
            <div className="search-field">
              <Search size={17} />
              <input
                type="search"
                value={historyQuery}
                onChange={(event) => setHistoryQuery(event.target.value)}
                placeholder="Search transcript or language"
                aria-label="Search transcription history"
              />
            </div>
            <button
              className="refresh-btn"
              onClick={() => refreshHistory(historyQuery)}
              disabled={historyLoading}
              aria-label="Refresh history"
            >
              <RefreshCw size={17} className={historyLoading ? "spin" : ""} />
              Refresh
            </button>
          </div>

          {historyError ? (
            <div className="empty-state history-error">
              <AlertCircle size={30} />
              <h3>History unavailable</h3>
              <p>{historyError}</p>
            </div>
          ) : historyLoading ? (
            <div className="empty-state">
              <LoaderCircle className="spin" size={30} />
              <h3>Loading history</h3>
            </div>
          ) : history.length === 0 ? (
            <div className="empty-state">
              <FileText size={35} />
              <h3>No transcriptions found</h3>
              <p>
                {historyQuery
                  ? "Try a different search."
                  : "Your saved transcription history will appear here."}
              </p>
            </div>
          ) : (
            <div className="history-list">
              {history.map((record) => (
                <article className="history-record" key={record.id}>
                  <div className="record-copy">
                    <p className="record-text">{record.text}</p>
                    <div className="record-meta">
                      <span>{languageLabel(record.language)}</span>
                      <span>
                        {record.created_at
                          ? new Date(record.created_at).toLocaleString()
                          : "Date unavailable"}
                      </span>
                    </div>
                  </div>
                  <div className="record-actions">
                    <button
                      onClick={() => openTranscription(record)}
                      aria-label="View transcription"
                      title="View"
                    >
                      <Eye size={17} />
                    </button>
                    <button
                      onClick={async () => {
                        await openTranscription(record);
                        setEditing(true);
                      }}
                      aria-label="Edit transcription"
                      title="Edit"
                    >
                      <Pencil size={17} />
                    </button>
                    <button
                      className="delete-action"
                      onClick={() => deleteTranscription(record)}
                      aria-label="Delete transcription"
                      title="Delete"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer>
        <p>VoxScript · AI Powered Speech-to-Text Application</p>
      </footer>

      {selected && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelected(null);
              setEditing(false);
            }
          }}
        >
          <section
            className="transcription-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <div className="modal-heading">
              <div>
                <h2 id="modal-title">
                  {editing ? "Edit transcription" : "Saved transcription"}
                </h2>
                <p>
                  {selected.created_at
                    ? new Date(selected.created_at).toLocaleString()
                    : "Date unavailable"}
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => {
                  setSelected(null);
                  setEditing(false);
                }}
                aria-label="Close transcription"
              >
                <X size={20} />
              </button>
            </div>

            {editing ? (
              <div className="edit-form">
                <label htmlFor="edit-language">Language</label>
                <select
                  id="edit-language"
                  value={editLanguage}
                  onChange={(event) => setEditLanguage(event.target.value)}
                >
                  {LANGUAGES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <label htmlFor="edit-transcription">Transcription text</label>
                <textarea
                  id="edit-transcription"
                  value={editText}
                  onChange={(event) => setEditText(event.target.value)}
                />
              </div>
            ) : (
              <>
                <span className="modal-language">
                  <Languages size={15} /> {languageLabel(selected.language)}
                </span>
                <p className="modal-transcript">{selected.text}</p>
              </>
            )}

            <div className="modal-actions">
              {editing ? (
                <>
                  <button
                    className="secondary-btn"
                    onClick={() => setEditing(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className="start-btn"
                    onClick={saveEdit}
                    disabled={isSaving}
                  >
                    {isSaving ? (
                      <LoaderCircle className="spin" size={17} />
                    ) : (
                      <Save size={17} />
                    )}
                    Save changes
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="secondary-btn"
                    onClick={() => setEditing(true)}
                  >
                    <Pencil size={16} /> Edit
                  </button>
                  <button
                    className="stop-btn"
                    onClick={() => deleteTranscription(selected)}
                  >
                    <Trash2 size={16} /> Delete
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
