import express from "express";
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

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/live" });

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

    let session: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let isClosed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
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
              sendSafe({ inputTranscript: content.inputTranscription.text });
            }

            if (content?.outputTranscription?.text) {
              sendSafe({ outputTranscript: content.outputTranscription.text });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendSafe({ audio: part.inlineData.data });
              }
            }

            if (content?.interrupted) {
              sendSafe({ interrupted: true });
            }

            if (content?.turnComplete) {
              sendSafe({ turnComplete: true });
            }

            if (message.toolCall?.functionCalls?.length) {
              for (const call of message.toolCall.functionCalls) {
                if (call.name === "focus_section") {
                  const section =
                    typeof call.args?.section === "string"
                      ? call.args.section
                      : "experiences";
                  sendSafe({ uiAction: { type: "focus_section", section } });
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
                : "Erreur WebSocket Gemini Live.";
            console.error("Gemini Live error:", err);
            sendSafe({
              error: `Connexion vocale interrompue : ${errMsg}`,
            });
          },
          onclose: (event) => {
            console.log("Gemini Live closed:", event?.code, event?.reason);
            if (!isClosed) {
              if (event?.code && event.code !== 1000 && event.reason) {
                sendSafe({ error: `Session fermée (${event.code}) : ${event.reason}` });
              }
              sendSafe({ closed: true });
              clientWs.close();
            }
          },
        },
      });
      sendSafe({ ready: true, voice: voiceName, mode });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to connect to Gemini Live API.";
      console.error("Failed to open Gemini Live session:", errorMessage);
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
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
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
