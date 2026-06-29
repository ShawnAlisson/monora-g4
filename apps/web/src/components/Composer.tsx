import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BranchMenu, type BranchSummary } from "./BranchMenu";

type ComposerProps = {
  prompt: string;
  onPromptChange: (value: string) => void;
  onBeforeGenerate?: () => void;
  onGenerate: (promptText: string) => void;
  generating: boolean;
  hasImage: boolean;
  onUploadClick: () => void;
  onRemoveImage: () => void;
  generateLabel?: string;
  branches?: BranchSummary[];
  onSwitchBranch?: (headStepId: number) => void;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognition) | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

export function Composer({
  prompt,
  onPromptChange,
  onBeforeGenerate,
  onGenerate,
  generating,
  hasImage,
  onUploadClick,
  onRemoveImage,
  generateLabel = "Generate",
  branches = [],
  onSwitchBranch,
}: ComposerProps) {
  const composerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const listenBaseRef = useRef("");
  const onPromptChangeRef = useRef(onPromptChange);
  const submittingRef = useRef(false);
  const prevGeneratingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const busy = generating || submitting;
  const showBranchMenu = branches.length > 1 && onSwitchBranch;
  const speechSupported = Boolean(getSpeechRecognitionCtor());

  onPromptChangeRef.current = onPromptChange;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const wasGenerating = prevGeneratingRef.current;
    prevGeneratingRef.current = generating;
    if (!wasGenerating || generating || !submittingRef.current) return;
    submittingRef.current = false;
    composerRef.current?.classList.remove("is-busy");
    if (inputRef.current) inputRef.current.disabled = false;
    setSubmitting(false);
  }, [generating]);

  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) final += transcript;
        else interim += transcript;
      }

      if (final) {
        const trimmed = final.trim();
        if (!trimmed) return;
        const next = listenBaseRef.current
          ? `${listenBaseRef.current} ${trimmed}`
          : trimmed;
        listenBaseRef.current = next;
        onPromptChangeRef.current(next);
      } else if (interim) {
        const base = listenBaseRef.current;
        onPromptChangeRef.current(base ? `${base} ${interim}` : interim);
      }
    };

    recognition.onend = () => setListening(false);

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      setListening(false);
      if (event.error === "not-allowed") {
        setNotice("Microphone access denied");
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        setNotice("Speech recognition failed");
      }
    };

    recognitionRef.current = recognition;
    return () => {
      recognition.abort();
      recognitionRef.current = null;
    };
  }, []);

  function lockComposer() {
    submittingRef.current = true;
    composerRef.current?.classList.add("is-busy");
    if (inputRef.current) {
      inputRef.current.disabled = true;
      inputRef.current.blur();
    }
    setSubmitting(true);
  }

  function submit() {
    const text = prompt.trim();
    if (busy || !text) return;
    lockComposer();
    onBeforeGenerate?.();
    onGenerate(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  function toggleListening() {
    if (!speechSupported) {
      setNotice("Speech not supported in this browser");
      return;
    }

    const recognition = recognitionRef.current;
    if (!recognition) return;

    if (listening) {
      recognition.stop();
      setListening(false);
      return;
    }

    listenBaseRef.current = prompt;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      setNotice("Could not start speech recognition");
    }
  }

  return (
    <div ref={composerRef} className={`composer${showBranchMenu ? " has-branch" : ""}${busy ? " is-busy" : ""}`}>
      {showBranchMenu ? (
        <BranchMenu branches={branches} onSelect={onSwitchBranch} />
      ) : null}

      <button
        type="button"
        className={`composer-icon${hasImage ? " has-attachment" : ""}`}
        aria-label={hasImage ? "Change screenshot" : "Upload screenshot"}
        title={hasImage ? "Change screenshot" : "Upload screenshot"}
        onClick={onUploadClick}
        disabled={busy}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 4.5v11M4.5 10h11" />
        </svg>
      </button>

      <div className={`composer-input-wrap${hasImage ? " has-attachment" : ""}`}>
        <textarea
          ref={inputRef}
          className="composer-input"
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Describe your app to get started…"
          aria-label="App prompt"
          aria-busy={busy}
          rows={1}
          disabled={busy}
          readOnly={submitting && !generating}
        />
        {hasImage ? (
          <button
            type="button"
            className="composer-attachment-clear"
            aria-label="Remove screenshot"
            title="Remove screenshot"
            onClick={onRemoveImage}
            disabled={busy}
          >
            <svg className="composer-attachment-icon composer-attachment-icon--image" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />
              <circle cx="7.5" cy="8.5" r="1.25" />
              <path d="m5 14 4-3.5 2.5 2 3-2.5 4.5 4" />
            </svg>
            <svg className="composer-attachment-icon composer-attachment-icon--remove" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M6 6l8 8M14 6l-8 8" />
            </svg>
          </button>
        ) : null}
      </div>

      <button
        type="button"
        className={`composer-icon composer-mic${listening ? " is-listening" : ""}`}
        aria-label={listening ? "Stop voice input" : "Voice input"}
        title={listening ? "Stop listening" : "Voice input"}
        aria-pressed={listening}
        onClick={toggleListening}
        disabled={busy}
      >
        <span className="composer-mic-dot" aria-hidden="true" />
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 13.5a3 3 0 0 0 3-3V6.5a3 3 0 1 0-6 0v4a3 3 0 0 0 3 3Z" />
          <path d="M5.5 9.5v1a4.5 4.5 0 0 0 9 0v-1M10 14.5v2.5M7.5 17h5" />
        </svg>
      </button>

      <button
        type="button"
        className="composer-send"
        aria-label={generateLabel}
        title={generateLabel}
        disabled={busy || !prompt.trim()}
        onClick={submit}
      >
        {busy ? (
          <span className="composer-spinner" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 15.5V4.5M10 4.5 5.5 9M10 4.5 14.5 9" />
          </svg>
        )}
      </button>

      {notice ? (
        <div className="composer-notice" role="status">
          {notice}
        </div>
      ) : null}
    </div>
  );
}
