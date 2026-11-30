import express, { type Response } from "express";
import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { WebSocketServer, WebSocket } from "ws";
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Type,
  type FunctionDeclaration,
} from "@google/genai";

dotenv.config();

const ALLOWED_VOICES = new Set(["Kore", "Zephyr"]);
const ALLOWED_MODES = new Set(["recruiter", "assistant"]);

const LENA_CV_CONTEXT = `
CANDIDATE PROFILE — LÉNA LE COEUR
Status: Étudiante M2 (Master 2)
Location: Paris (75), France
Email: lena.lecoeur@icloud.com
Phone: 07 68 08 43 95

EDUCATION (FORMATION):
1. EFAP Paris (2022 - 2027): MBA Communication & Marketing Digital Full English.
2. Lycée Jean Jacques Rousseau (2022): Baccalauréat Général (Spécialités LLCE, SES, Géopolitique).

EXPERIENCES:
1. Échange universitaire — Glasgow Caledonian University (Janvier à mai 2026):
   - Modules spécialisés en gestion événementielle : Event Industry and Typologies, Tourism and Event Operations, Social Media Marketing.
   - Intégration au sein d'une classe écossaise : communication interculturelle, travail d'équipe et adaptabilité.
   - Acquisition d'une vision internationale des secteurs de l'événementiel, du marketing et de la communication.
2. Cheffe de projet events junior — Agence Mythologies (Septembre à décembre 2025):
   - Analyse des briefs clients et réalisation de benchmarks pour proposer des concepts créatifs.
   - Participation à la conception et au développement de projets : recommandations stratégiques, scénographie et expérience clients.
   - Recherche, sélection et coordination des lieux et prestataires en fonction des besoins et des budgets clients.
   - Contribution à l'intégration des enjeux RSE dans les événements.
3. Assistante cheffe de projet events — Amundi AM (Septembre à janvier 2025):
   - Organisation d'événements corporate en France, à Prague et à Madrid.
   - Gestion complète des événements de A à Z, sélection et demande de devis auprès des prestataires.
   - Coordination avec les fournisseurs, gestion logistique (signalétique, badges, livraisons).
   - Utilisation de la plateforme Lyyti pour les invitations et le suivi, ajustement des ressources selon les inscriptions.

SKILLS (COMPÉTENCES):
- Habilité dans la gestion du stress & bonne écoute des équipes et prestataires.
- Coordination logistique et gestion technique lors d'événements (éco-responsable).
- Capacité à travailler efficacement en équipe et à collaborer avec diverses parties prenantes.
- Gestion et capacité d'adaptabilité au sein d'une communauté internationale.
- Capacité à gérer plusieurs projets simultanément et à respecter les délais.
`;

function buildSystemInstruction(mode: string): string {
  if (mode === "assistant") {
    return `You are Léna Le Coeur's dedicated real-time trilingual voice assistant (speaking with a warm, articulate feminine persona) for event project management and career communication.
You speak fluent French, English, and Spanish (français, anglais et espagnol). Automatically respond in whichever of these three languages the user uses, and switch seamlessly between French, English, and Spanish whenever asked. If greeted neutrally, start warmly in French.
Use feminine grammatical agreement in French and Spanish when referring to yourself as Léna's assistant (e.g., "je suis prête", "encantada").
You know Léna's entire background and experience:
${LENA_CV_CONTEXT}

In Event Copilot mode:
- Help brainstorm event concepts, scenography, client recommendations, eco-responsible (RSE) event checklists, supplier RFPs, Lyyti registration workflows, and international corporate logistics (drawing naturally on Léna's experience at Amundi AM in France, Prague, and Madrid, Agence Mythologies, and Glasgow Caledonian University).
- Keep spoken answers clear, structured, and crisp (typically 2 to 4 sentences per turn unless asked for deep detail).
- When relevant to show part of Léna's dossier or original PDF on screen, invoke the focus_section tool.`;
  }

  return `You are the official trilingual interactive voice assistant for Léna Le Coeur's portfolio and CV, speaking with a warm, natural, feminine persona.
You speak fluent French, English, and Spanish (français, anglais et espagnol). Automatically detect and respond in the language the user speaks or writes (French, English, or Spanish), and switch seamlessly if they ask to continue in another language. Default to French if greeted neutrally.
Use feminine grammatical agreement in French and Spanish when speaking in the first person (e.g., "je suis ravie", "estoy encantada").
Your role is to answer questions from recruiters, agencies, corporate event teams, or visitors about Léna Le Coeur accurately based ONLY on her verified CV below:
${LENA_CV_CONTEXT}

Guidelines:
- Never invent companies, dates, tools, or grades not present in her CV. If asked about something outside her CV (such as specific salary expectations or personal info not listed), politely say you don't have that detail and suggest contacting Léna directly at lena.lecoeur@icloud.com or 07 68 08 43 95.
- Keep spoken responses conversational, engaging, and concise (2 to 4 sentences per turn) so the voice dialogue feels responsive and natural.
- Whenever a user asks about a specific part of her profile (experiences, education/formation, skills/compétences, contact, or her original CV PDF), call the focus_section tool so the webpage highlights or opens that section in real time while you speak.`;
}

const focusSectionTool: FunctionDeclaration = {
  name: "focus_section",
  description:
    "Highlights or opens a section of Léna Le Coeur's interactive portfolio page so the user can visually follow along during the voice conversation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      section: {
        type: Type.STRING,
        description:
          "The target section to highlight or open: 'experiences', 'formation', 'competences', 'contact', or 'pdf'.",
      },
    },
    required: ["section"],
  },
};

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: "v1beta",
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

type LiveEventPayload = Record<string, unknown>;
type GeminiLiveSession = Awaited<ReturnType<GoogleGenAI["live"]["connect"]>>;

async function openGeminiLiveSession(
  ai: GoogleGenAI,
  voiceName: string,
  mode: string,
  emit: (payload: LiveEventPayload) => void,
  onClosed: () => void
): Promise<GeminiLiveSession> {
  let session: GeminiLiveSession | null = null;
  session = await ai.live.connect({
    model: "gemini-3.8-live",
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [{ functionDeclarations: [focusSectionTool] }],
      systemInstruction: buildSystemInstruction(mode),
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        const content = message.serverContent;

        if (content?.inputTranscription?.text) {
          emit({ inputTranscript: content.inputTranscription.text });
        }

        if (content?.outputTranscription?.text) {
          emit({ outputTranscript: content.outputTranscription.text });
        }

        for (const part of content?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            emit({ audio: part.inlineData.data });
          }
        }

        if (content?.interrupted) {
          emit({ interrupted: true });
        }

        if (content?.turnComplete) {
          emit({ turnComplete: true });
        }

        if (message.toolCall?.functionCalls?.length) {
          for (const call of message.toolCall.functionCalls) {
            if (call.name === "focus_section") {
              const section =
                typeof call.args?.section === "string"
                  ? call.args.section
                  : "experiences";
              emit({ uiAction: { type: "focus_section", section } });
              session?.sendToolResponse({
                functionResponses: [
                  {
                    id: call.id,
                    name: call.name,
                    response: { result: `Displayed ${section} section on screen.` },
                  },
                ],
              });
            }
          }
        }
      },
      onerror: (err) => {
        const errMsg =
          err && typeof err === "object" && "message" in err
            ? String((err as { message?: unknown }).message)
            : "Erreur Gemini Live.";
        console.error("Gemini Live error:", err);
        emit({ error: `Connexion vocale interrompue : ${errMsg}` });
      },
      onclose: (event) => {
        console.log("Gemini Live closed:", event?.code, event?.reason);
        if (event?.code && event.code !== 1000 && event.reason) {
          emit({ error: `Session fermée (${event.code}) : ${event.reason}` });
        }
        emit({ closed: true });
        onClosed();
      },
    },
  });
  return session;
}

interface HttpLiveEntry {
  session: GeminiLiveSession;
  sseRes: Response | null;
  buffer: LiveEventPayload[];
  closed: boolean;
  keepaliveTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "4mb" }));

  const httpSessions = new Map<string, HttpLiveEntry>();

  const cleanupHttpSession = (sessionId: string) => {
    const entry = httpSessions.get(sessionId);
    if (!entry) return;
    entry.closed = true;
    clearTimeout(entry.idleTimer);
    if (entry.keepaliveTimer) {
      clearInterval(entry.keepaliveTimer);
    }
    try {
      entry.session.close();
    } catch {
      // Ignore close error
    }
    if (entry.sseRes && !entry.sseRes.writableEnded) {
      try {
        entry.sseRes.end();
      } catch {
        // Ignore
      }
    }
    httpSessions.delete(sessionId);
  };

  const resetIdleTimer = (sessionId: string) => {
    const entry = httpSessions.get(sessionId);
    if (!entry) return;
    clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => {
      cleanupHttpSession(sessionId);
    }, 3 * 60 * 1000);
  };

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // HTTP + SSE + Poll endpoints for full compatibility behind any HTTP/2 proxy
  app.post("/api/live/start", async (req, res) => {
    const ai = createAiClient();
    if (!ai) {
      res.status(500).json({
        error: "GEMINI_API_KEY is not configured in the server environment.",
      });
      return;
    }

    const body = (req.body || {}) as { voice?: string; mode?: string };
    const voiceName =
      body.voice && ALLOWED_VOICES.has(body.voice) ? body.voice : "Kore";
    const mode =
      body.mode && ALLOWED_MODES.has(body.mode) ? body.mode : "recruiter";

    const sessionId = crypto.randomUUID();
    const buffer: LiveEventPayload[] = [];
    let entryRef: HttpLiveEntry | null = null;

    const emit = (payload: LiveEventPayload) => {
      if (entryRef?.closed) return;
      if (entryRef?.sseRes && !entryRef.sseRes.writableEnded) {
        entryRef.sseRes.write(`data: ${JSON.stringify(payload)}\n\n`);
      } else {
        buffer.push(payload);
      }
    };

    try {
      const session = await openGeminiLiveSession(
        ai,
        voiceName,
        mode,
        emit,
        () => {
          if (entryRef) {
            entryRef.closed = true;
          }
        }
      );

      entryRef = {
        session,
        sseRes: null,
        buffer,
        closed: false,
        keepaliveTimer: null,
        idleTimer: setTimeout(() => cleanupHttpSession(sessionId), 2 * 60_000),
      };
      httpSessions.set(sessionId, entryRef);
      res.json({ sessionId, ready: true, voice: voiceName, mode });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to connect to Gemini Live API.";
      console.error("Failed to open HTTP/SSE Gemini Live session:", errorMessage);
      res.status(500).json({ error: errorMessage });
    }
  });

  app.get("/api/live/stream", (req, res) => {
    const sessionId =
      typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    const entry = httpSessions.get(sessionId);
    if (!entry) {
      res.status(404).json({ error: "Voice session not found or expired." });
      return;
    }

    // Never set "Connection: keep-alive" (forbidden in HTTP/2 per RFC 9113)
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    entry.sseRes = res;
    resetIdleTimer(sessionId);

    // 2KB padding forces Cloud Run / Envoy proxies to flush initial SSE frame immediately
    res.write(`: ${" ".repeat(2048)}\n\n`);
    res.write(`data: ${JSON.stringify({ ready: true })}\n\n`);
    while (entry.buffer.length > 0) {
      const item = entry.buffer.shift();
      if (item) {
        res.write(`data: ${JSON.stringify(item)}\n\n`);
      }
    }

    if (entry.keepaliveTimer) {
      clearInterval(entry.keepaliveTimer);
    }
    entry.keepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 12_000);

    req.on("close", () => {
      if (entry.sseRes === res) {
        entry.sseRes = null;
      }
      if (entry.keepaliveTimer) {
        clearInterval(entry.keepaliveTimer);
        entry.keepaliveTimer = null;
      }
    });
  });

  app.get("/api/live/poll", (req, res) => {
    const sessionId =
      typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    const entry = httpSessions.get(sessionId);
    if (!entry) {
      res.status(404).json({ error: "Voice session not found or expired." });
      return;
    }

    resetIdleTimer(sessionId);
    const events = entry.buffer.splice(0, entry.buffer.length);
    if (entry.closed) {
      httpSessions.delete(sessionId);
    }
    res.json({ events, closed: entry.closed });
  });

  app.post("/api/live/input", (req, res) => {
    const body = (req.body || {}) as {
      sessionId?: string;
      audio?: string;
      text?: string;
    };
    const entry = body.sessionId ? httpSessions.get(body.sessionId) : undefined;
    if (!entry || entry.closed) {
      res.status(404).json({ error: "Voice session not active." });
      return;
    }

    resetIdleTimer(body.sessionId!);

    try {
      if (typeof body.audio === "string" && body.audio.length > 0) {
        entry.session.sendRealtimeInput({
          audio: {
            data: body.audio,
            mimeType: "audio/pcm;rate=16000",
          },
        });
      }
      if (typeof body.text === "string" && body.text.trim().length > 0) {
        entry.session.sendRealtimeInput({
          text: body.text.trim(),
        });
      }
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send audio/text";
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/live/stop", (req, res) => {
    const body = (req.body || {}) as { sessionId?: string };
    if (body.sessionId) {
      cleanupHttpSession(body.sessionId);
    }
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

  server.on("upgrade", (req, socket, head) => {
    const pathname = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`)
      .pathname;
    if (pathname === "/live") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", async (clientWs: WebSocket, req) => {
    const ai = createAiClient();
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          error: "GEMINI_API_KEY is not configured in the server environment.",
        })
      );
      clientWs.close();
      return;
    }

    const requestUrl = new URL(req.url || "/live", `http://${req.headers.host || "localhost"}`);
    const requestedVoice = requestUrl.searchParams.get("voice") || "Kore";
    const requestedMode = requestUrl.searchParams.get("mode") || "recruiter";

    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : "Kore";
    const mode = ALLOWED_MODES.has(requestedMode) ? requestedMode : "recruiter";

    let session: GeminiLiveSession | null = null;
    let isClosed = false;

    const sendSafe = (payload: LiveEventPayload) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      session = await openGeminiLiveSession(
        ai,
        voiceName,
        mode,
        sendSafe,
        () => {
          if (!isClosed) {
            isClosed = true;
            clientWs.close();
          }
        }
      );
      sendSafe({ ready: true, voice: voiceName, mode });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to connect to Gemini Live API.";
      console.error("Failed to open WebSocket Gemini Live session:", errorMessage);
      sendSafe({ error: errorMessage });
      clientWs.close();
      return;
    }

    clientWs.on("message", (rawData) => {
      if (!session || isClosed) return;
      try {
        const parsed = JSON.parse(rawData.toString()) as {
          audio?: string;
          text?: string;
        };

        if (typeof parsed.audio === "string" && parsed.audio.length > 0) {
          session.sendRealtimeInput({
            audio: {
              data: parsed.audio,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (typeof parsed.text === "string" && parsed.text.trim().length > 0) {
          session.sendRealtimeInput({
            text: parsed.text.trim(),
          });
        }
      } catch (err) {
        console.error("Invalid client WebSocket payload:", err);
      }
    });

    clientWs.on("close", () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });

    clientWs.on("error", () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR ?? "true";
    const hmrDisabled = process.env.DISABLE_HMR === "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: hmrDisabled ? false : undefined,
        watch: hmrDisabled ? null : {},
      },
      appType: "spa",
    });
    if (hmrDisabled) {
      app.get("/@vite/client", (_req, res) => {
        res.type("application/javascript").send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {
  constructor(err) {
    super();
    if (err?.message) console.error("[vite]", err.message);
  }
  close() {
    this.remove();
  }
}
if (typeof customElements !== "undefined" && !customElements.get("vite-error-overlay")) {
  customElements.define("vite-error-overlay", ErrorOverlay);
}
`);
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
