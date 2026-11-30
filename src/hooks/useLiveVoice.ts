import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceName = "Kore" | "Zephyr";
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

interface LiveServerEvent {
  ready?: boolean;
  audio?: string;
  inputTranscript?: string;
  outputTranscript?: string;
  interrupted?: boolean;
  turnComplete?: boolean;
  uiAction?: { type: string; section: string };
  error?: string;
  closed?: boolean;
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
  const sseRef = useRef<EventSource | null>(null);
  const httpSessionIdRef = useRef<string | null>(null);
  const transportRef = useRef<"none" | "ws" | "sse">("none");
  const connectTokenRef = useRef<number>(0);
  const sseSendChainRef = useRef<Promise<void>>(Promise.resolve());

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

  const sendPayloadToServer = useCallback((payload: { audio?: string; text?: string }) => {
    if (
      transportRef.current === "ws" &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify(payload));
      return;
    }

    if (transportRef.current === "sse" && httpSessionIdRef.current) {
      const sid = httpSessionIdRef.current;
      sseSendChainRef.current = sseSendChainRef.current.then(() => {
        if (httpSessionIdRef.current !== sid) return;
        return fetch("/api/live/input", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: sid,
            ...payload,
          }),
        })
          .then(() => undefined)
          .catch(() => undefined);
      });
    }
  }, []);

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

    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }

    if (httpSessionIdRef.current) {
      const sid = httpSessionIdRef.current;
      httpSessionIdRef.current = null;
      void fetch("/api/live/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => undefined);
    }

    transportRef.current = "none";
    isLiveReadyRef.current = false;
    activeTurnRef.current = null;
  }, [stopQueuedOutput]);

  const disconnect = useCallback(() => {
    connectTokenRef.current += 1;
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
      if (activeSourcesRef.current.size === 0 && isLiveReadyRef.current) {
        setStatus("listening");
      }
    };
  }, []);

  const handleServerEvent = useCallback(
    (msg: LiveServerEvent, initialPrompt?: string) => {
      if (msg.ready && !isLiveReadyRef.current) {
        isLiveReadyRef.current = true;
        setStatus("listening");
        if (initialPrompt && initialPrompt.trim()) {
          appendTranscriptChunk("user", initialPrompt.trim());
          activeTurnRef.current = null;
          sendPayloadToServer({ text: initialPrompt.trim() });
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
    },
    [
      appendTranscriptChunk,
      cleanup,
      playAudioChunk,
      sendPayloadToServer,
      stopQueuedOutput,
    ]
  );

  const connectViaSse = useCallback(
    async (
      token: number,
      voice: VoiceName,
      mode: AssistantMode,
      initialPrompt?: string
    ) => {
      if (connectTokenRef.current !== token) return;

      try {
        const res = await fetch("/api/live/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ voice, mode }),
        });
        const data = (await res.json()) as { sessionId?: string; error?: string };

        if (connectTokenRef.current !== token) {
          if (data.sessionId) {
            void fetch("/api/live/stop", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId: data.sessionId }),
            }).catch(() => undefined);
          }
          return;
        }

        if (!res.ok || !data.sessionId) {
          throw new Error(
            data.error || "Impossible de démarrer la session vocale HTTP."
          );
        }

        httpSessionIdRef.current = data.sessionId;
        transportRef.current = "sse";

        const es = new EventSource(
          `/api/live/stream?sessionId=${encodeURIComponent(data.sessionId)}`
        );
        sseRef.current = es;

        es.onmessage = (event) => {
          if (connectTokenRef.current !== token) return;
          try {
            const msg = JSON.parse(event.data) as LiveServerEvent;
            handleServerEvent(msg, initialPrompt);
          } catch {
            // Ignore malformed chunk
          }
        };

        es.onerror = () => {
          if (connectTokenRef.current !== token) return;
          if (!isLiveReadyRef.current) {
            setErrorMessage(
              "Impossible d'établir la connexion temps réel avec le serveur vocal."
            );
            cleanup();
            setStatus("error");
          }
        };
      } catch (err) {
        if (connectTokenRef.current !== token) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Impossible de démarrer l'assistant vocal.";
        setErrorMessage(msg);
        cleanup();
        setStatus("error");
      }
    },
    [cleanup, handleServerEvent]
  );

  const connect = useCallback(
    async (
      voice: VoiceName,
      mode: AssistantMode,
      initialPrompt?: string
    ): Promise<boolean> => {
      const token = connectTokenRef.current + 1;
      connectTokenRef.current = token;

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
          if (connectTokenRef.current !== token) {
            for (const track of stream.getTracks()) track.stop();
            return false;
          }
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

        if (processor && inputCtx) {
          const activeInputCtx = inputCtx;
          processor.onaudioprocess = (event) => {
            if (isMutedRef.current || !isLiveReadyRef.current) {
              return;
            }
            const rawData = event.inputBuffer.getChannelData(0);
            const resampled = downsampleTo16k(rawData, activeInputCtx.sampleRate);
            const base64 = pcmToBase64(resampled);
            sendPayloadToServer({ audio: base64 });
          };
        }

        // Try WebSocket first; automatically fall back to HTTP + SSE if proxy blocks WS
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${protocol}//${window.location.host}/live?voice=${encodeURIComponent(
          voice
        )}&mode=${encodeURIComponent(mode)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        transportRef.current = "ws";

        let fellBackToSse = false;
        const triggerSseFallback = () => {
          if (fellBackToSse || connectTokenRef.current !== token) return;
          fellBackToSse = true;
          if (wsRef.current) {
            wsRef.current.onclose = null;
            wsRef.current.onerror = null;
            wsRef.current.onmessage = null;
            try {
              wsRef.current.close();
            } catch {
              // Ignore
            }
            wsRef.current = null;
          }
          void connectViaSse(token, voice, mode, initialPrompt);
        };

        const wsHandshakeTimeout = window.setTimeout(() => {
          if (!isLiveReadyRef.current && connectTokenRef.current === token) {
            triggerSseFallback();
          }
        }, 3500);

        ws.onmessage = (event) => {
          if (connectTokenRef.current !== token) return;
          try {
            const msg = JSON.parse(event.data as string) as LiveServerEvent;
            if (msg.ready) {
              window.clearTimeout(wsHandshakeTimeout);
            }
            handleServerEvent(msg, initialPrompt);
          } catch {
            // Ignore malformed message
          }
        };

        ws.onerror = () => {
          window.clearTimeout(wsHandshakeTimeout);
          if (!isLiveReadyRef.current) {
            triggerSseFallback();
            return;
          }
          setErrorMessage("La connexion WebSocket vocale a été interrompue.");
          cleanup();
          setStatus("error");
        };

        ws.onclose = () => {
          window.clearTimeout(wsHandshakeTimeout);
          if (!isLiveReadyRef.current && !fellBackToSse) {
            triggerSseFallback();
            return;
          }
          if (!fellBackToSse) {
            setStatus((curr) => (curr === "error" ? "error" : "idle"));
          }
        };

        return true;
      } catch {
        setErrorMessage("Impossible d'initialiser le système audio du navigateur.");
        cleanup();
        setStatus("error");
        return false;
      }
    },
    [cleanup, connectViaSse, handleServerEvent, sendPayloadToServer]
  );

  const sendTextMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !isLiveReadyRef.current) return;
      appendTranscriptChunk("user", trimmed);
      activeTurnRef.current = null;
      sendPayloadToServer({ text: trimmed });
    },
    [appendTranscriptChunk, sendPayloadToServer]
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
      connectTokenRef.current += 1;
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
