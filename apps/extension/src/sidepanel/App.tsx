import { useEffect, useRef, useState } from "react";
import {
  PORT_NAME,
  PRESETS,
  type BackgroundMessage,
  type ContextEnvelope,
  type PresetId,
} from "@readingllm/shared";
import { chromeTokenStore, signInWithGoogle, signOut } from "../lib/auth";
import { getSettings, setSettings, type Settings } from "../lib/settings";
import { createPortManager, type PortManager } from "./portManager";

interface Turn {
  role: "user" | "assistant";
  text: string;
}

interface Account {
  email: string | null;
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
  const [account, setAccount] = useState<Account | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const manager = useRef<PortManager | null>(null);
  const threadEnd = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getSettings().then(async (s) => {
      setLocalSettings(s);
      if (s.devToken) return setAccount({ email: "dev token" });
      const token = await chromeTokenStore.getAccess();
      if (!token) return;
      const res = await fetch(`${s.apiBase}/v1/me`, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null);
      if (res?.ok) {
        const me = (await res.json()) as { email: string | null };
        setAccount({ email: me.email });
      }
    });
  }, []);

  useEffect(() => {
    const m = createPortManager({
      connect: () => chrome.runtime.connect({ name: PORT_NAME }),
      onReconnect: () => setStatus("Reconnected — the extension had gone to sleep."),
      onEvent: (event: BackgroundMessage) => {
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
            if (event.code === "auth_lost") setAccount(null);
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
      },
    });
    manager.current = m;
    return () => m.dispose();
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

    try {
      manager.current?.send({ t: "ask", question: text, preset });
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Could not reach the extension.");
    }
  }

  async function saveSetting(patch: Partial<Settings>) {
    await setSettings(patch);
    setLocalSettings((prior) => (prior ? { ...prior, ...patch } : prior));
  }

  async function handleSignIn() {
    if (!settings) return;
    setAuthBusy(true);
    setError("");
    try {
      const user = await signInWithGoogle(settings.apiBase);
      setAccount({ email: user.email });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    if (!settings) return;
    await signOut(settings.apiBase);
    setAccount(null);
  }

  const signedIn = account !== null;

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
          <div className="account">
            {signedIn ? (
              <>
                <span className="meta">{account?.email ?? "signed in"}</span>
                <button onClick={() => void handleSignOut()}>Sign out</button>
              </>
            ) : (
              <button onClick={() => void handleSignIn()} disabled={authBusy}>
                {authBusy ? "Opening Google…" : "Sign in with Google"}
              </button>
            )}
          </div>
          <label>
            Proxy URL
            <input
              value={settings.apiBase}
              onChange={(e) => void saveSetting({ apiBase: e.target.value })}
            />
          </label>
          <label>
            Dev token (local only — blank to use your Google session)
            <input
              type="password"
              value={settings.devToken}
              onChange={(e) => void saveSetting({ devToken: e.target.value })}
            />
          </label>
          <label>
            Model override (blank = follow the preset)
            <input
              value={settings.modelOverride}
              placeholder={PRESETS[preset].defaultModel}
              onChange={(e) => void saveSetting({ modelOverride: e.target.value })}
            />
          </label>
        </div>
      )}

      <div className="thread">
        {!signedIn && !showSettings && (
          <div className="meta ctx">
            Not signed in — open ⚙ to sign in with Google, or paste a dev token.
          </div>
        )}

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
