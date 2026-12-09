
import { useState } from "react";
import {
  Mic,
  Square,
  Trash2,
  Clock,
  FileText,
  Languages,
  AudioLines,
} from "lucide-react";
import "./App.css";

function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [transcription, setTranscription] = useState("");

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

        <section className="record-card">
          <div className="card-heading">
            <div>
              <h2>Live Transcription</h2>
              <p>Start speaking to convert your voice into text.</p>
            </div>
            <Languages size={24} />
          </div>

          <div className="mic-area">
            <div className={`mic-circle ${isRecording ? "active" : ""}`}>
              <Mic size={35} />
            </div>

            <h3>
              {isRecording ? "Recording preview" : "Ready to listen"}
            </h3>

            <p>
              {isRecording
                ? "Microphone integration is coming next."
                : "Click below to start your session."}
            </p>

            <button
              className={isRecording ? "stop-btn" : "start-btn"}
              onClick={() => setIsRecording(!isRecording)}
            >
              {isRecording ? <Square size={18} /> : <Mic size={18} />}
              {isRecording ? "Stop Recording" : "Start Recording"}
            </button>
          </div>

          <div className="transcription-box">
            <div className="transcription-heading">
              <h3>Transcription</h3>
              <span>Live text</span>
            </div>

            <textarea
              placeholder="Your transcribed speech will appear here..."
              value={transcription}
              onChange={(e) => setTranscription(e.target.value)}
            />

            <div className="text-footer">
              <span>{transcription.length} characters</span>
              <button onClick={() => setTranscription("")}>
                <Trash2 size={15} /> Clear
              </button>
            </div>
          </div>
        </section>

        <section className="history-section">
          <div className="history-heading">
            <div>
              <h2><Clock size={20} /> Transcription History</h2>
              <p>Your previously saved conversations.</p>
            </div>
            <span className="history-count">0 Records</span>
          </div>

          <div className="empty-state">
            <FileText size={35} />
            <h3>No transcriptions yet</h3>
            <p>Your saved transcription history will appear here.</p>
          </div>
        </section>
      </main>

      <footer>
        <p>VoxScript · AI Powered Speech-to-Text Application</p>
      </footer>
    </div>
  );
}

export default App;
