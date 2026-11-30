import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceName = "Zephyr" | "Kore" | "Puck" | "Charon" | "Fenrir";
export type AssistantMode = "recruiter" | "assistant";
export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "error";

export interface TranscriptEntry {
  id: string;
  speaker: "user" | "assistant";
  text: string;
  timestamp: string;
}

interface UseLiveVoiceOptions {
  onUiAction?: (action: { type: string; section: string }) => void;
}

function downsampleTo16k(
  input: Float32Array,
  inputSampleRate: number
): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

function pcmToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

function formatTimeNow(): string {
  const now = new Date();
  return now.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function useLiveVoice({ onUiAction }: UseLiveVoiceOptions = {}) {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef<boolean>(false);
  const isLiveReadyRef = useRef<boolean>(false);
  const onUiActionRef = useRef(onUiAction);
  const activeTurnRef = useRef<{ speaker: "user" | "assistant"; id: string } | null>(
    null
  );

  useEffect(() => {
    onUiActionRef.current = onUiAction;
  }, [onUiAction]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    if (status !== "listening" && status !== "speaking") {
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  const stopQueuedOutput = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const appendTranscriptChunk = useCallback(
    (speaker: "user" | "assistant", chunkText: string) => {
      if (!chunkText) return;
      setTranscript((prev) => {
        const currentTurn = activeTurnRef.current;
        if (currentTurn && currentTurn.speaker === speaker && prev.length > 0) {
          const last = prev[prev.length - 1];
          if (last.id === currentTurn.id) {
            const needsSpace =
              last.text.length > 0 &&
              !last.text.endsWith(" ") &&
              !chunkText.startsWith(" ") &&
              !/^[.,!?;:’']/.test(chunkText);
            return [
              ...prev.slice(0, -1),
              {
                ...last,
                text: last.text + (needsSpace ? " " : "") + chunkText,
              },
            ];
          }
        }
        const id = `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        activeTurnRef.current = { speaker, id };
        return [
          ...prev,
          {
            id,
            speaker,
            text: chunkText.trimStart(),
            timestamp: formatTimeNow(),
          },
        ];
      });
    },
    []
  );

  const cleanup = useCallback(() => {
    stopQueuedOutput();

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => undefined);
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => undefined);
      outputAudioCtxRef.current = null;
    }
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      if (
        wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING
      ) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
    isLiveReadyRef.current = false;
    activeTurnRef.current = null;
  }, [stopQueuedOutput]);

  const disconnect = useCallback(() => {
    cleanup();
    setStatus("idle");
    setIsMuted(false);
  }, [cleanup]);

  const playAudioChunk = useCallback((base64Data: string) => {
    const outCtx = outputAudioCtxRef.current;
    const outAnalyser = outputAnalyserRef.current;
    if (!outCtx || !outAnalyser) return;

    if (outCtx.state === "suspended") {
      outCtx.resume().catch(() => undefined);
    }

    const float32 = base64ToFloat32(base64Data);
    const audioBuffer = outCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = outCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outAnalyser);

    const now = outCtx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    setStatus("speaking");

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setStatus("listening");
      }
    };
  }, []);

  const connect = useCallback(
    async (
      voice: VoiceName,
      mode: AssistantMode,
      initialPrompt?: string
    ): Promise<boolean> => {
      cleanup();
      setErrorMessage(null);
      setElapsedSeconds(0);
      setIsMuted(false);
      isMutedRef.current = false;
      setStatus("connecting");

      try {
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        if (outputCtx.state === "suspended") await outputCtx.resume();
        outputAudioCtxRef.current = outputCtx;

        const outputAnalyser = outputCtx.createAnalyser();
        outputAnalyser.fftSize = 128;
        outputAnalyser.connect(outputCtx.destination);
        outputAnalyserRef.current = outputAnalyser;

        let inputCtx: AudioContext | null = null;
        let processor: ScriptProcessorNode | null = null;

        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          mediaStreamRef.current = stream;

          inputCtx = new AudioContext({ sampleRate: 16000 });
          if (inputCtx.state === "suspended") await inputCtx.resume();
          inputAudioCtxRef.current = inputCtx;

          const inputAnalyser = inputCtx.createAnalyser();
          inputAnalyser.fftSize = 128;
          inputAnalyserRef.current = inputAnalyser;

          const source = inputCtx.createMediaStreamSource(stream);
          sourceNodeRef.current = source;
          source.connect(inputAnalyser);

          processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          // Route through silent gain so ScriptProcessor fires without mic feedback
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;
          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);
        } catch {
          setIsMuted(true);
          isMutedRef.current = true;
          setErrorMessage(
            "Micro inaccessible ou non autorisé : vous pouvez écouter les réponses vocales et poser vos questions par écrit."
          );
        }

        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${protocol}//${window.location.host}/live?voice=${encodeURIComponent(
          voice
        )}&mode=${encodeURIComponent(mode)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        if (processor && inputCtx) {
          const activeInputCtx = inputCtx;
          processor.onaudioprocess = (event) => {
            if (
              isMutedRef.current ||
              !isLiveReadyRef.current ||
              !wsRef.current ||
              wsRef.current.readyState !== WebSocket.OPEN
            ) {
              return;
            }
            const rawData = event.inputBuffer.getChannelData(0);
            const resampled = downsampleTo16k(rawData, activeInputCtx.sampleRate);
            const base64 = pcmToBase64(resampled);
            wsRef.current.send(JSON.stringify({ audio: base64 }));
          };
        }

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              ready?: boolean;
              audio?: string;
              inputTranscript?: string;
              outputTranscript?: string;
              interrupted?: boolean;
              turnComplete?: boolean;
              uiAction?: { type: string; section: string };
              error?: string;
              closed?: boolean;
            };

            if (msg.ready) {
              isLiveReadyRef.current = true;
              setStatus("listening");
              if (initialPrompt && initialPrompt.trim()) {
                appendTranscriptChunk("user", initialPrompt.trim());
                activeTurnRef.current = null;
                ws.send(JSON.stringify({ text: initialPrompt.trim() }));
              }
            }

            if (msg.audio) {
              playAudioChunk(msg.audio);
            }

            if (msg.inputTranscript) {
              appendTranscriptChunk("user", msg.inputTranscript);
            }

            if (msg.outputTranscript) {
              appendTranscriptChunk("assistant", msg.outputTranscript);
            }

            if (msg.interrupted) {
              stopQueuedOutput();
              activeTurnRef.current = null;
              setStatus("listening");
            }

            if (msg.turnComplete) {
              activeTurnRef.current = null;
            }

            if (msg.uiAction && onUiActionRef.current) {
              onUiActionRef.current(msg.uiAction);
            }

            if (msg.error) {
              setErrorMessage(msg.error);
              cleanup();
              setStatus("error");
            }

            if (msg.closed) {
              cleanup();
              setStatus((curr) => (curr === "error" ? "error" : "idle"));
            }
          } catch {
            // Ignore malformed message
          }
        };

        ws.onerror = () => {
          setErrorMessage(
            "Impossible d'établir la connexion WebSocket avec le serveur vocal."
          );
          cleanup();
          setStatus("error");
        };

        ws.onclose = () => {
          setStatus((current) => (current === "error" ? "error" : "idle"));
        };

        return true;
      } catch (err) {
        const message =
          err instanceof Error && err.name === "NotAllowedError"
            ? "L'accès au microphone a été refusé. Veuillez autoriser le micro dans votre navigateur."
            : "Impossible d'initialiser le microphone ou la session audio.";
        setErrorMessage(message);
        cleanup();
        setStatus("error");
        return false;
      }
    },
    [appendTranscriptChunk, cleanup, playAudioChunk, stopQueuedOutput]
  );

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        appendTranscriptChunk("user", trimmed);
        activeTurnRef.current = null;
        wsRef.current.send(JSON.stringify({ text: trimmed }));
      }
    },
    [appendTranscriptChunk]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const clearTranscript = useCallback(() => {
    setTranscript([]);
    activeTurnRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    status,
    isMuted,
    errorMessage,
    transcript,
    elapsedSeconds,
    inputAnalyserRef,
    outputAnalyserRef,
    connect,
    disconnect,
    toggleMute,
    sendTextMessage,
    clearTranscript,
  };
}
