"use client";

import { useRef, useState } from "react";

type SpeechRecognitionResultLike = ArrayLike<{ transcript: string }>;
type SpeechRecognitionEventLike = {
  results: ArrayLike<SpeechRecognitionResultLike>;
};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

const VOICE_LANGUAGES = [
  { value: "en-IN", label: "English" },
  { value: "hi-IN", label: "हिन्दी" },
  { value: "mr-IN", label: "मराठी" },
];

export function VoiceInputButton({
  onTranscript,
}: {
  onTranscript: (text: string) => void;
}) {
  const [language, setLanguage] = useState("en-IN");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  function toggleListening() {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const speechWindow = window as SpeechWindow;
    const Recognition =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Voice input is not supported in this browser. You can type instead.");
      return;
    }
    if (
      !window.confirm(
        "Voice input may be processed by your browser's speech service. Do not speak Aadhaar, bank, or other sensitive details. Continue?",
      )
    ) {
      return;
    }

    setError("");
    const instance = new Recognition();
    instance.lang = language;
    instance.interimResults = false;
    instance.maxAlternatives = 1;
    instance.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) onTranscript(transcript);
    };
    instance.onerror = (event) => {
      setError(`Voice input failed (${event.error}). You can type instead.`);
      setListening(false);
    };
    instance.onend = () => setListening(false);
    recognition.current = instance;
    try {
      instance.start();
      setListening(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start voice input.");
    }
  }

  return (
    <span className="inline-flex flex-col items-center">
      <span className="flex items-center gap-1">
        <select
          aria-label="Voice input language"
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
          className="h-10 max-w-[94px] rounded border border-gov-grey bg-light-surface px-1 text-[11px]"
        >
          {VOICE_LANGUAGES.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={toggleListening}
          aria-label={listening ? "Stop voice input" : "Start voice input"}
          aria-pressed={listening}
          className={`grid h-10 w-10 place-items-center rounded border text-sm font-semibold ${
            listening
              ? "border-red-400 bg-red-50 text-red-700"
              : "border-gov-grey bg-light-surface text-navy hover:border-gov-primary"
          }`}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {listening ? "mic_off" : "mic"}
          </span>
        </button>
      </span>
      {error && <span className="mt-1 max-w-48 text-[10px] text-red-700" role="alert">{error}</span>}
    </span>
  );
}

export function VoiceResponseButton({
  text,
  label = "Listen to response",
}: {
  text: string;
  label?: string;
}) {
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");

  function toggleSpeech() {
    if (!("speechSynthesis" in window)) {
      setError("Speech playback is not supported in this browser.");
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    setError("");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => {
      setSpeaking(false);
      setError("Could not play this response.");
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }

  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={toggleSpeech}
        disabled={!text.trim()}
        aria-label={speaking ? "Stop reading response" : label}
        className="inline-flex items-center gap-1 rounded border border-gov-grey bg-light-surface px-2.5 py-1 text-xs font-medium text-navy hover:border-gov-primary disabled:opacity-50"
      >
        <span className="material-symbols-outlined text-base" aria-hidden="true">
          {speaking ? "stop_circle" : "volume_up"}
        </span>
        {speaking ? "Stop" : "Listen"}
      </button>
      {error && <span className="mt-1 text-[10px] text-red-700" role="alert">{error}</span>}
    </span>
  );
}
