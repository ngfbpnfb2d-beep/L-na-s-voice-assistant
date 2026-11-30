import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  AlertCircle,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Trash2,
  Volume2,
} from "lucide-react";
import { LENA_PROFILE } from "../data/lenaProfile";
import type {
  AssistantMode,
  ConnectionStatus,
  TranscriptEntry,
  VoiceName,
} from "../hooks/useLiveVoice";
import { VoiceVisualizer } from "./VoiceVisualizer";

interface VoiceStudioProps {
  status: ConnectionStatus;
  isMuted: boolean;
  errorMessage: string | null;
  micNotice: string | null;
  transcript: TranscriptEntry[];
  elapsedSeconds: number;
  voice: VoiceName;
  mode: AssistantMode;
  onVoiceChange: (voice: VoiceName) => void;
  onModeChange: (mode: AssistantMode) => void;
  onConnect: (initialPrompt?: string) => void;
  onDisconnect: () => void;
  onToggleMute: () => void;
  onSendText: (text: string) => void;
  onClearTranscript: () => void;
  inputAnalyserRef: RefObject<AnalyserNode | null>;
  outputAnalyserRef: RefObject<AnalyserNode | null>;
}

const VOICES: { value: VoiceName; label: string }[] = [
  { value: "Kore", label: "Kore (Féminine · Claire)" },
  { value: "Zephyr", label: "Zephyr (Féminine · Douce)" },
];

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function VoiceStudio({
  status,
  isMuted,
  errorMessage,
  micNotice,
  transcript,
  elapsedSeconds,
  voice,
  mode,
  onVoiceChange,
  onModeChange,
  onConnect,
  onDisconnect,
  onToggleMute,
  onSendText,
  onClearTranscript,
  inputAnalyserRef,
  outputAnalyserRef,
}: VoiceStudioProps) {
  const [textInput, setTextInput] = useState("");
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const isConnected = status === "listening" || status === "speaking";
  const isBusy = status === "connecting";

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  const handleSubmitText = (e: FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    if (isConnected) {
      onSendText(textInput);
    } else {
      onConnect(textInput);
    }
    setTextInput("");
  };

  const handlePromptClick = (promptText: string) => {
    if (isConnected) {
      onSendText(promptText);
    } else {
      onConnect(promptText);
    }
  };

  const statusDescriptor = (() => {
    if (status === "error") {
      return {
        label: "Erreur de session",
        tone: "text-[#B42318]",
        icon: <AlertCircle className="w-4 h-4 shrink-0" />,
      };
    }
    if (status === "connecting") {
      return {
        label: "Connexion audio…",
        tone: "text-[#575550]",
        icon: <Volume2 className="w-4 h-4 shrink-0" />,
      };
    }
    if (status === "speaking") {
      return {
        label: "Réponse vocale en cours",
        tone: "text-[#D93870]",
        icon: <Volume2 className="w-4 h-4 shrink-0" />,
      };
    }
    if (status === "listening") {
      return isMuted
        ? {
            label: "Microphone coupé",
            tone: "text-[#575550]",
            icon: <MicOff className="w-4 h-4 shrink-0" />,
          }
        : {
            label: "Écoute active · Parlez",
            tone: "text-[#141413]",
            icon: <Mic className="w-4 h-4 shrink-0" />,
          };
    }
    return {
      label: "Prêt à converser",
      tone: "text-[#575550]",
      icon: <Mic className="w-4 h-4 shrink-0" />,
    };
  })();

  return (
    <section
      id="voice-studio"
      aria-label="Studio vocal interactif"
      className="bg-white border border-[#E4E2DD] rounded-2xl p-6 flex flex-col justify-between gap-5 h-full"
    >
      {/* Top Status & Controls Row */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className={`flex items-center gap-2 text-sm font-medium ${statusDescriptor.tone}`}>
            {statusDescriptor.icon}
            <span className="truncate">{statusDescriptor.label}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-[#575550] tabular-nums">
              {formatDuration(elapsedSeconds)}
            </span>
            {transcript.length > 0 && (
              <button
                type="button"
                onClick={onClearTranscript}
                title="Effacer la transcription"
                aria-label="Effacer la transcription"
                className="p-1.5 rounded-lg text-[#575550] hover:text-[#141413] hover:bg-[#F2F0EC] transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mode Segmented Control & Voice Select */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Mode de conversation"
            className="inline-flex items-center gap-1 p-1 bg-[#F2F0EC] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "recruiter"}
              onClick={() => onModeChange("recruiter")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === "recruiter"
                  ? "bg-white text-[#141413] shadow-xs"
                  : "text-[#575550] hover:text-[#141413]"
              }`}
            >
              Entretien & CV
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "assistant"}
              onClick={() => onModeChange("assistant")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === "assistant"
                  ? "bg-white text-[#141413] shadow-xs"
                  : "text-[#575550] hover:text-[#141413]"
              }`}
            >
              Copilote Événementiel
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#575550]">
            <span className="whitespace-nowrap">Voix</span>
            <select
              value={voice}
              onChange={(e) => onVoiceChange(e.target.value as VoiceName)}
              aria-label="Choisir la voix de l'assistant"
              className="bg-[#FAF9F6] border border-[#E4E2DD] rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#141413] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D93870] cursor-pointer"
            >
              {VOICES.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Audio Waveform Canvas */}
        <VoiceVisualizer
          status={status}
          isMuted={isMuted}
          inputAnalyserRef={inputAnalyserRef}
          outputAnalyserRef={outputAnalyserRef}
        />

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-[#F3C6C3] bg-[#FEF3F2] px-4 py-3 text-xs text-[#912018] flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {micNotice && !errorMessage && (
          <div
            role="status"
            className="rounded-xl border border-[#E4E2DD] bg-[#FAF9F6] px-4 py-2.5 text-xs text-[#575550] flex items-start gap-2.5"
          >
            <MicOff className="w-4 h-4 shrink-0 mt-0.5 text-[#D93870]" />
            <span>{micNotice}</span>
          </div>
        )}
      </div>

      {/* Live Transcript or Starter Prompts */}
      <div className="flex-1 min-h-[210px] max-h-[280px] overflow-y-auto rounded-xl bg-[#FAF9F6] border border-[#E4E2DD] p-4 flex flex-col gap-3">
        {transcript.length === 0 ? (
          <div className="flex flex-col justify-between h-full gap-4">
            <div className="text-xs text-[#575550] leading-relaxed">
              {mode === "recruiter"
                ? "Lancez l’appel vocal ou sélectionnez une question ci-dessous pour dialoguer avec une voix féminine en français, en anglais ou en espagnol."
                : "Passez en mode copilote vocal trilingue (FR · EN · ES) pour brainstormer une scénographie, un rétroplanning ou une checklist RSE."}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {LENA_PROFILE.starterPrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handlePromptClick(item.prompt)}
                  className="text-left px-3 py-2.5 rounded-lg bg-white border border-[#E4E2DD] hover:border-[#D93870] text-xs font-medium text-[#141413] transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {transcript.map((entry) => (
              <div key={entry.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-[11px] text-[#575550]">
                  <span
                    className={
                      entry.speaker === "assistant"
                        ? "font-semibold text-[#D93870]"
                        : "font-semibold text-[#141413]"
                    }
                  >
                    {entry.speaker === "assistant" ? "Assistant Léna" : "Vous"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{entry.timestamp}</span>
                </div>
                <p className="text-sm text-[#141413] leading-relaxed">{entry.text}</p>
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>
        )}
      </div>

      {/* Bottom Controls: Call CTA + Mute + Text Prompt */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          {!isConnected && !isBusy ? (
            <button
              type="button"
              onClick={() => onConnect()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#141413] hover:bg-[#2A2A28] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Mic className="w-4 h-4 shrink-0" />
              <span>Démarrer la conversation</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onDisconnect}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#D93870] hover:bg-[#BE2C60] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <PhoneOff className="w-4 h-4 shrink-0" />
                <span>Terminer l’échange</span>
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                disabled={isBusy}
                aria-label={isMuted ? "Réactiver le microphone" : "Couper le microphone"}
                className={`inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isMuted
                    ? "bg-[#F2F0EC] border-[#141413] text-[#141413]"
                    : "bg-white border-[#E4E2DD] text-[#141413] hover:bg-[#FAF9F6]"
                }`}
              >
                {isMuted ? (
                  <>
                    <MicOff className="w-4 h-4 shrink-0" />
                    <span>Muet</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 shrink-0" />
                    <span>Micro</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>

        <form onSubmit={handleSubmitText} className="flex items-center gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={
              isConnected
                ? "Envoyer aussi un message écrit à l’assistant…"
                : "Ou posez une question écrite pour démarrer l’appel…"
            }
            className="flex-1 bg-[#FAF9F6] border border-[#E4E2DD] rounded-xl px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#78756E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D93870]"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || isBusy}
            aria-label="Envoyer le message"
            className="inline-flex items-center justify-center px-3.5 py-2.5 rounded-xl bg-[#F2F0EC] hover:bg-[#E4E2DD] disabled:opacity-40 text-[#141413] transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </section>
  );
}
