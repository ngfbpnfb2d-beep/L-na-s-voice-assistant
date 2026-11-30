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

function createAudioContext(preferredSampleRate?: number): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (preferredSampleRate) {
    try {
      return new AudioCtx({ sampleRate: preferredSampleRate });
    } catch {
      // Fallback to native device sample rate
    }
  }
  return new AudioCtx();
}

function unlockAudioContext(ctx: AudioContext) {
  try {
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore unlock errors
  }
}

function buildAppUrl(pathWithQuery: string): string {
  try {
    return new URL(pathWithQuery, window.location.origin).toString();
  } catch {
    return pathWithQuery;
  }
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
  try {
    const normalized = base64
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .replace(/\s+/g, "");
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padLength);
    const binary = atob(padded);
    const byteLength = binary.length - (binary.length % 2);
    const bytes = new Uint8Array(byteLength);
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 0x8000;
    }
    return float32;
  } catch {
    return new Float32Array(0);
  }
}

function formatTimeNow(): string {
  const now = new Date();
  return now.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function safeReadJson<T>(res: Response): Promise<T | null> {
  const raw = await res.text();
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function useLiveVoice({ onUiAction }: UseLiveVoiceOptions = {}) {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const sseAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const httpSessionIdRef = useRef<string | null>(null);
  const transportRef = useRef<"none" | "ws" | "http">("none");
  const connectTokenRef = useRef<number>(0);
  const httpSendChainRef = useRef<Promise<void>>(Promise.resolve());
  const greetingSentRef = useRef<boolean>(false);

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

    if (transportRef.current === "http" && httpSessionIdRef.current) {
      const sid = httpSessionIdRef.current;
      httpSendChainRef.current = httpSendChainRef.current.then(() => {
        if (httpSessionIdRef.current !== sid) return;
        return fetch(buildAppUrl("/api/live/input"), {
          method: "POST",
          credentials: "same-origin",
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

    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }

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

    if (sseAbortRef.current) {
      sseAbortRef.current.abort();
      sseAbortRef.current = null;
    }

    if (httpSessionIdRef.current) {
      const sid = httpSessionIdRef.current;
      httpSessionIdRef.current = null;
      void fetch(buildAppUrl("/api/live/stop"), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => undefined);
    }

    transportRef.current = "none";
    isLiveReadyRef.current = false;
    greetingSentRef.current = false;
    activeTurnRef.current = null;
  }, [stopQueuedOutput]);

  const disconnect = useCallback(() => {
    connectTokenRef.current += 1;
    cleanup();
    setStatus("idle");
    setIsMuted(false);
    setMicNotice(null);
  }, [cleanup]);

  const playAudioChunk = useCallback((base64Data: string) => {
    const outCtx = outputAudioCtxRef.current;
    const outAnalyser = outputAnalyserRef.current;
    if (!outCtx || !outAnalyser) return;

    if (outCtx.state === "suspended") {
      outCtx.resume().catch(() => undefined);
    }

    const float32 = base64ToFloat32(base64Data);
    if (float32.length === 0) return;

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
        if (!greetingSentRef.current) {
          greetingSentRef.current = true;
          if (initialPrompt && initialPrompt.trim()) {
            appendTranscriptChunk("user", initialPrompt.trim());
            activeTurnRef.current = null;
            sendPayloadToServer({ text: initialPrompt.trim() });
          } else {
            sendPayloadToServer({
              text: "Bonjour ! Présente-toi brièvement en une courte phrase et invite l'utilisateur à poser sa question en français, anglais ou espagnol.",
            });
          }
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

  const startHttpPolling = useCallback(
    (token: number, sessionId: string, initialPrompt?: string) => {
      const pollOnce = async () => {
        if (connectTokenRef.current !== token || httpSessionIdRef.current !== sessionId) {
          return;
        }
        try {
          const res = await fetch(
            buildAppUrl(`/api/live/poll?sessionId=${encodeURIComponent(sessionId)}`),
            { method: "GET", credentials: "same-origin" }
          );
          if (connectTokenRef.current !== token) return;
          if (!res.ok) {
            throw new Error(`Session vocale interrompue (statut ${res.status}).`);
          }
          const data = await safeReadJson<{
            events?: LiveServerEvent[];
            closed?: boolean;
          }>(res);
          if (data?.events?.length) {
            for (const ev of data.events) {
              handleServerEvent(ev, initialPrompt);
            }
          }
          if (data?.closed) {
            handleServerEvent({ closed: true }, initialPrompt);
            return;
          }
          if (connectTokenRef.current === token && httpSessionIdRef.current === sessionId) {
            pollTimerRef.current = window.setTimeout(() => {
              void pollOnce();
            }, 140);
          }
        } catch (err) {
          if (connectTokenRef.current !== token) return;
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Connexion vocale interrompue."
          );
          cleanup();
          setStatus("error");
        }
      };

      pollTimerRef.current = window.setTimeout(() => {
        void pollOnce();
      }, 100);
    },
    [cleanup, handleServerEvent]
  );

  const connectViaHttp = useCallback(
    async (
      token: number,
      voice: VoiceName,
      mode: AssistantMode,
      initialPrompt?: string
    ) => {
      if (connectTokenRef.current !== token) return;

      try {
        const res = await fetch(buildAppUrl("/api/live/start"), {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ voice, mode }),
        });

        const data = await safeReadJson<{
          sessionId?: string;
          ready?: boolean;
          error?: string;
        }>(res);

        if (connectTokenRef.current !== token) {
          if (data?.sessionId) {
            void fetch(buildAppUrl("/api/live/stop"), {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId: data.sessionId }),
            }).catch(() => undefined);
          }
          return;
        }

        if (!res.ok || !data?.sessionId) {
          if (res.status === 404) {
            let healthOk = false;
            try {
              const healthRes = await fetch(buildAppUrl("/api/health"), {
                credentials: "same-origin",
              });
              healthOk = healthRes.ok;
            } catch {
              healthOk = false;
            }

            const host = window.location.hostname;
            const origin = window.location.origin;
            if (!healthOk) {
              const devHint = host.startsWith("ais-pre-")
                ? ` Ouvrez l’URL de développement : ${window.location.protocol}//${host.replace(
                    /^ais-pre-/,
                    "ais-dev-"
                  )}`
                : " Ouvrez l’aperçu de développement (ais-dev) ou déployez avec Node.js (`npm run start`).";
              throw new Error(
                `Aucun serveur Node.js actif sur ${origin} (/api/live/start → 404).${devHint}`
              );
            }

            throw new Error(
              `Route /api/live/start introuvable (404) sur ${origin}.`
            );
          }
          throw new Error(
            data?.error ||
              `Le serveur vocal a répondu avec le statut ${res.status}.`
          );
        }

        const sessionId = data.sessionId;
        httpSessionIdRef.current = sessionId;
        transportRef.current = "http";

        // Mark session ready immediately since /api/live/start already completed Gemini Live handshake
        handleServerEvent({ ready: true }, initialPrompt);

        // Try SSE streaming first, and fall back seamlessly to JSON polling if stream isn't available
        const abortController = new AbortController();
        sseAbortRef.current = abortController;

        try {
          const streamRes = await fetch(
            buildAppUrl(
              `/api/live/stream?sessionId=${encodeURIComponent(sessionId)}`
            ),
            {
              method: "GET",
              credentials: "same-origin",
              signal: abortController.signal,
            }
          );

          if (!streamRes.ok || !streamRes.body) {
            startHttpPolling(token, sessionId, initialPrompt);
            return;
          }

          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (connectTokenRef.current === token) {
            const { done, value } = await reader.read();
            if (done) {
              // If proxy closed stream early while session is still active, seamlessly continue via polling
              if (
                connectTokenRef.current === token &&
                httpSessionIdRef.current === sessionId
              ) {
                startHttpPolling(token, sessionId, initialPrompt);
              }
              break;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmedLine = line.trim();
              if (!trimmedLine.startsWith("data: ")) continue;
              const jsonPart = trimmedLine.slice(6);
              try {
                const msg = JSON.parse(jsonPart) as LiveServerEvent;
                handleServerEvent(msg, initialPrompt);
              } catch {
                // Ignore malformed SSE JSON frame
              }
            }
          }
        } catch (streamErr) {
          if (
            connectTokenRef.current === token &&
            httpSessionIdRef.current === sessionId &&
            !(streamErr instanceof Error && streamErr.name === "AbortError")
          ) {
            startHttpPolling(token, sessionId, initialPrompt);
          }
        }
      } catch (err) {
        if (connectTokenRef.current !== token) return;
        if (err instanceof Error && err.name === "AbortError") return;
        const msg =
          err instanceof Error
            ? err.message
            : "Impossible de démarrer l'assistant vocal.";
        setErrorMessage(msg);
        cleanup();
        setStatus("error");
      }
    },
    [cleanup, handleServerEvent, startHttpPolling]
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
      setMicNotice(null);
      setElapsedSeconds(0);
      setIsMuted(false);
      isMutedRef.current = false;
      setStatus("connecting");

      try {
        // Create and unlock AudioContexts synchronously inside the user click gesture
        const outputCtx = createAudioContext(24000);
        unlockAudioContext(outputCtx);
        outputAudioCtxRef.current = outputCtx;

        const outputAnalyser = outputCtx.createAnalyser();
        outputAnalyser.fftSize = 128;
        outputAnalyser.connect(outputCtx.destination);
        outputAnalyserRef.current = outputAnalyser;

        const inputCtx = createAudioContext(16000);
        if (inputCtx.state === "suspended") {
          void inputCtx.resume();
        }
        inputAudioCtxRef.current = inputCtx;

        // Request microphone asynchronously WITHOUT blocking session connection
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          void navigator.mediaDevices
            .getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            })
            .then((stream) => {
              if (connectTokenRef.current !== token) {
                for (const track of stream.getTracks()) track.stop();
                return;
              }
              mediaStreamRef.current = stream;

              try {
                const inputAnalyser = inputCtx.createAnalyser();
                inputAnalyser.fftSize = 128;
                inputAnalyserRef.current = inputAnalyser;

                const source = inputCtx.createMediaStreamSource(stream);
                sourceNodeRef.current = source;
                source.connect(inputAnalyser);

                const processor = inputCtx.createScriptProcessor(4096, 1, 1);
                processorRef.current = processor;

                const silentGain = inputCtx.createGain();
                silentGain.gain.value = 0;
                source.connect(processor);
                processor.connect(silentGain);
                silentGain.connect(inputCtx.destination);

                processor.onaudioprocess = (event) => {
                  if (isMutedRef.current || !isLiveReadyRef.current) {
                    return;
                  }
                  const rawData = event.inputBuffer.getChannelData(0);
                  const resampled = downsampleTo16k(rawData, inputCtx.sampleRate);
                  const base64 = pcmToBase64(resampled);
                  sendPayloadToServer({ audio: base64 });
                };
              } catch {
                setIsMuted(true);
                isMutedRef.current = true;
                setMicNotice(
                  "Capture micro indisponible : vous pouvez écrire vos questions et écouter les réponses vocales."
                );
              }
            })
            .catch(() => {
              if (connectTokenRef.current !== token) return;
              setIsMuted(true);
              isMutedRef.current = true;
              setMicNotice(
                "Micro non autorisé ou absent : vous pouvez écrire vos questions et écouter les réponses vocales."
              );
            });
        } else {
          setIsMuted(true);
          isMutedRef.current = true;
          setMicNotice(
            "Capture micro non disponible sur ce navigateur : utilisez les questions écrites pour écouter les réponses vocales."
          );
        }

        // Try WebSocket first; automatically fall back to HTTP + SSE/Poll if blocked or slow
        let fellBackToHttp = false;
        const triggerHttpFallback = () => {
          if (fellBackToHttp || connectTokenRef.current !== token) return;
          fellBackToHttp = true;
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
          void connectViaHttp(token, voice, mode, initialPrompt);
        };

        const isHttps = window.location.protocol === "https:";
        const hasValidHost =
          Boolean(window.location.host) &&
          (window.location.protocol === "https:" ||
            window.location.protocol === "http:");

        if (!hasValidHost) {
          triggerHttpFallback();
          return true;
        }

        const wsUrl = `${isHttps ? "wss:" : "ws:"}//${
          window.location.host
        }/live?voice=${encodeURIComponent(voice)}&mode=${encodeURIComponent(
          mode
        )}`;

        let ws: WebSocket;
        try {
          ws = new WebSocket(wsUrl);
        } catch {
          triggerHttpFallback();
          return true;
        }

        wsRef.current = ws;
        transportRef.current = "ws";

        const wsHandshakeTimeout = window.setTimeout(() => {
          if (!isLiveReadyRef.current && connectTokenRef.current === token) {
            triggerHttpFallback();
          }
        }, 1800);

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
            triggerHttpFallback();
            return;
          }
          setErrorMessage("La connexion WebSocket vocale a été interrompue.");
          cleanup();
          setStatus("error");
        };

        ws.onclose = () => {
          window.clearTimeout(wsHandshakeTimeout);
          if (!isLiveReadyRef.current && !fellBackToHttp) {
            triggerHttpFallback();
            return;
          }
          if (!fellBackToHttp) {
            setStatus((curr) => (curr === "error" ? "error" : "idle"));
          }
        };

        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? `Initialisation audio impossible : ${err.message}`
            : "Impossible d'initialiser le système audio du navigateur.";
        setErrorMessage(msg);
        cleanup();
        setStatus("error");
        return false;
      }
    },
    [cleanup, connectViaHttp, handleServerEvent, sendPayloadToServer]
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
    micNotice,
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
