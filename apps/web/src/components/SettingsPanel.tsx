import type { ConnectionTestResult, SettingsStatus } from "@monora/core";
import { useCallback, useEffect, useState } from "react";

async function fetchSettings(): Promise<SettingsStatus> {
  const res = await fetch("/api/settings");
  if (!res.ok) throw new Error("Failed to load settings");
  return res.json();
}

async function saveSettings(keys: { cerebrasApiKey?: string }): Promise<SettingsStatus> {
  const res = await fetch("/api/settings/keys", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(keys),
  });
  if (!res.ok) throw new Error("Failed to save keys");
  return res.json();
}

async function testCerebras(apiKey?: string): Promise<ConnectionTestResult> {
  const res = await fetch("/api/settings/test/cerebras", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(apiKey ? { apiKey } : {}),
  });
  const data = (await res.json()) as ConnectionTestResult & { error?: string };
  if (!res.ok && !data.provider) throw new Error(data.error ?? "Test failed");
  return data;
}

function sourceLabel(status: SettingsStatus): string {
  if (status.cerebras.source === "user") return "Using your API key";
  if (status.cerebras.source === "env") return "Using server configuration";
  return "No API key configured";
}

type SettingsPanelProps = {
  compact?: boolean;
  onClose?: () => void;
};

export function SettingsPanel({ compact, onClose }: SettingsPanelProps) {
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [cerebrasKey, setCerebrasKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ConnectionTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await fetchSettings());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleTest() {
    setTesting(true);
    setError(null);
    setSavedMsg(null);
    try {
      setResult(await testCerebras(cerebrasKey || undefined));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (!cerebrasKey.trim()) return;
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const next = await saveSettings({ cerebrasApiKey: cerebrasKey });
      setStatus(next);
      setCerebrasKey("");
      setSavedMsg("Your API key is saved. It overrides the server default.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleClearOverride() {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const next = await saveSettings({ cerebrasApiKey: "" });
      setStatus(next);
      setCerebrasKey("");
      setResult(null);
      setSavedMsg(
        next.cerebras.source === "env"
          ? "Personal key removed. Using server configuration."
          : "Personal key removed.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={`settings-panel${compact ? " compact" : ""}`}>
      <header className="settings-header">
        <div>
          <h2>Settings</h2>
          <p className="settings-subtitle">
            Bring your own Cerebras key for Gemma 4 31B. Your key overrides the server default.
          </p>
        </div>
        {onClose ? (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            ×
          </button>
        ) : null}
      </header>

      {loading ? <p className="muted">Loading…</p> : null}
      {error ? <p className="banner error">{error}</p> : null}
      {savedMsg ? <p className="banner ok">{savedMsg}</p> : null}

      {status ? (
        <p className={`saved-status${status.cerebras.configured ? " ok" : ""}`}>
          {sourceLabel(status)}
        </p>
      ) : null}

      <label htmlFor="cerebras-key">
        <strong>Your Cerebras API key</strong>
        <span className="muted settings-field-hint"> Stored locally. Never displayed after save.</span>
      </label>
      <input
        id="cerebras-key"
        type="password"
        autoComplete="off"
        placeholder="Paste key to override server default"
        value={cerebrasKey}
        onChange={(e) => setCerebrasKey(e.target.value)}
      />

      <div className="row">
        <button type="button" disabled={testing} onClick={() => void handleTest()}>
          {testing ? "Testing…" : "Test connection"}
        </button>
        <button
          type="button"
          className="primary"
          disabled={saving || !cerebrasKey.trim()}
          onClick={() => void handleSave()}
        >
          {saving ? "Saving…" : "Save key"}
        </button>
        {status?.cerebras.hasUserOverride ? (
          <button type="button" disabled={saving} onClick={() => void handleClearOverride()}>
            Remove my key
          </button>
        ) : null}
      </div>

      {result ? (
        <div className={`test-result ${result.ok ? "ok" : "fail"}`}>
          <div className="test-result-header">
            <span className="test-badge">{result.ok ? "Connected" : "Failed"}</span>
            <span className="test-latency">{result.latencyMs} ms</span>
          </div>
          <p className="test-message">{result.message}</p>
          {result.timeInfo ? (
            <pre className="test-time-info">{JSON.stringify(result.timeInfo, null, 2)}</pre>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
