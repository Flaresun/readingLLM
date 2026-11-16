import { useEffect, useRef, useState } from "react";
import {
  PORT_NAME,
  PRESETS,
  type BackgroundMessage,
  type ContextEnvelope,
  type PanelMessage,
  type PresetId,
} from "@readingllm/shared";
import { getSettings, setSettings, type Settings } from "../lib/settings";

interface Turn {
  role: "user" | "assistant";
  text: string;
}

export function App() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [streaming, setStreaming] = useState("");
  const [thinking, setThinking] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [usage, setUsage] = useState("");
  const [context, setContext] = useState<ContextEnvelope | null>(null);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [preset, setPreset] = useState<PresetId>("quick");
  const [settings, setLocalSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const port = useRef<chrome.runtime.Port | null>(null);
  const threadEnd = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getSettings().then(setLocalSettings);
  }, []);

  useEffect(() => {
    const connection = chrome.runtime.connect({ name: PORT_NAME });
    port.current = connection;

    connection.onMessage.addListener((event: BackgroundMessage) => {
      switch (event.t) {
        case "status":
          setStatus(event.message);
          break;
        case "context":
          setContext(event.envelope);
          break;
        case "thinking":
          setThinking((prior) => prior + event.text);
          break;
        case "delta":
          setStatus("");
          setStreaming((prior) => prior + event.text);
          break;
        case "usage":
          setUsage(
            `${event.inTokens.toLocaleString()} in · ${event.outTokens.toLocaleString()} out · $${(
              event.costMicros / 1_000_000
            ).toFixed(4)}`,
          );
          break;
        case "error":
          setError(event.message);
          break;
        case "done":
          setStreaming((text) => {
            if (text) setTurns((prior) => [...prior, { role: "assistant", text }]);
            return "";
          });
          setThinking("");
          setStatus("");
          setBusy(false);
          break;
      }
    });

    return () => connection.disconnect();
  }, []);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ block: "end" });
  }, [turns, streaming, status, thinking]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;

    setTurns((prior) => [...prior, { role: "user", text }]);
    setQuestion("");
    setError("");
    setUsage("");
    setBusy(true);

    const message: PanelMessage = { t: "ask", question: text, preset };
    port.current?.postMessage(message);
  }

  async function saveSetting(patch: Partial<Settings>) {
    await setSettings(patch);
    setLocalSettings((prior) => (prior ? { ...prior, ...patch } : prior));
  }

  return (
    <>
      <header>
        <span className="brand">readingLLM</span>
        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as PresetId)}
          title={PRESETS[preset].description}
        >
          {Object.values(PRESETS).map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button className="icon" onClick={() => setShowSettings((v) => !v)} title="Settings">
          ⚙
        </button>
      </header>

      {showSettings && settings && (
        <div className="settings">
          <label>
            Proxy URL
            <input
              value={settings.apiBase}
              onChange={(e) => void saveSetting({ apiBase: e.target.value })}
            />
          </label>
          <label>
            Dev token
            <input
              type="password"
              value={settings.devToken}
              onChange={(e) => void saveSetting({ devToken: e.target.value })}
              placeholder="matches DEV_TOKEN on the Worker"
            />
          </label>
          <label>
            Model
            <input
              value={settings.model}
              onChange={(e) => void saveSetting({ model: e.target.value })}
            />
          </label>
        </div>
      )}

      <div className="thread">
        {turns.length === 0 && !streaming && (
          <p className="empty">
            Open a page you're reading, then ask about it — a character you forgot, a step in a
            proof, a term you don't know.
          </p>
        )}

        {context && (
          <div className="meta ctx">
            {context.bookTitle} · {context.visibleText.length.toLocaleString()} chars on screen
            {context.selection ? " · selection sent" : ""}
          </div>
        )}

        {turns.map((turn, i) => (
          <div key={i} className={`msg ${turn.role}`}>
            {turn.text}
          </div>
        ))}

        {thinking && !streaming && <div className="thinking">{thinking}</div>}
        {streaming && <div className="msg assistant">{streaming}</div>}
        {status && <div className="meta">{status}</div>}
        {error && <div className="error">{error}</div>}
        {usage && <div className="meta">{usage}</div>}
        <div ref={threadEnd} />
      </div>

      <footer>
        <form onSubmit={submit}>
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            placeholder="Ask about this page…"
          />
          <button type="submit" disabled={busy || !question.trim()}>
            {busy ? "…" : "Ask"}
          </button>
        </form>
      </footer>
    </>
  );
}
