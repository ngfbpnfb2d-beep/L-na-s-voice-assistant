import { useCallback, useState } from "react";
import { ArrowUpRight, FileText, Mail, MapPin, Mic, Phone } from "lucide-react";
import { PdfModal } from "./components/PdfModal";
import { VoiceStudio } from "./components/VoiceStudio";
import { LENA_PROFILE } from "./data/lenaProfile";
import {
  useLiveVoice,
  type AssistantMode,
  type VoiceName,
} from "./hooks/useLiveVoice";

type ExperienceFilter = "all" | "events" | "international";

export default function App() {
  const [voice, setVoice] = useState<VoiceName>("Kore");
  const [mode, setMode] = useState<AssistantMode>("recruiter");
  const [experienceFilter, setExperienceFilter] =
    useState<ExperienceFilter>("all");
  const [highlightedSection, setHighlightedSection] = useState<string | null>(
    null
  );
  const [isPdfOpen, setIsPdfOpen] = useState(false);

  const handleUiAction = useCallback(
    (action: { type: string; section: string }) => {
      if (action.type !== "focus_section") return;
      if (action.section === "pdf") {
        setIsPdfOpen(true);
        return;
      }
      setHighlightedSection(action.section);
      const element = document.getElementById(action.section);
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      window.setTimeout(() => {
        setHighlightedSection((prev) => (prev === action.section ? null : prev));
      }, 3200);
    },
    []
  );

  const {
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
  } = useLiveVoice({ onUiAction: handleUiAction });

  const handleConnect = useCallback(
    (initialPrompt?: string) => {
      void connect(voice, mode, initialPrompt);
    },
    [connect, voice, mode]
  );

  const handleVoiceChange = useCallback(
    (nextVoice: VoiceName) => {
      setVoice(nextVoice);
      if (status === "listening" || status === "speaking") {
        void connect(nextVoice, mode);
      }
    },
    [connect, mode, status]
  );

  const handleModeChange = useCallback(
    (nextMode: AssistantMode) => {
      setMode(nextMode);
      if (status === "listening" || status === "speaking") {
        void connect(voice, nextMode);
      }
    },
    [connect, status, voice]
  );

  const askAboutExperience = useCallback(
    (prompt: string) => {
      const studioEl = document.getElementById("voice-studio");
      studioEl?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (status === "listening" || status === "speaking") {
        sendTextMessage(prompt);
      } else {
        void connect(voice, mode, prompt);
      }
    },
    [connect, mode, sendTextMessage, status, voice]
  );

  const filteredExperiences = LENA_PROFILE.experiences.filter((exp) => {
    if (experienceFilter === "all") return true;
    return exp.category === experienceFilter;
  });

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-[#E4E2DD]">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-serif text-xl font-semibold tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            Léna Le Coeur
          </a>

          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#575550]"
          >
            <a
              href="#voice-studio"
              className="hover:text-[#141413] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Studio vocal
            </a>
            <a
              href="#experiences"
              className="hover:text-[#141413] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Expériences
            </a>
            <a
              href="#formation"
              className="hover:text-[#141413] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Formation
            </a>
            <a
              href="#competences"
              className="hover:text-[#141413] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Compétences
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setIsPdfOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#141413] hover:bg-[#2A2A28] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Voir le CV PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="max-w-[1200px] mx-auto px-6">
        {/* Hero Split */}
        <section className="py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#575550]">
                <span>Étudiante M2 · EFAP Paris</span>
                <span aria-hidden="true">·</span>
                <span>Paris & Glasgow</span>
                <span aria-hidden="true">·</span>
                <span>Français · English · Español</span>
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-[#141413] leading-[1.08] text-balance">
                Échangez de vive voix avec l’assistant de Léna Le Coeur.
              </h1>

              <p className="text-base text-[#575550] leading-relaxed max-w-xl">
                {LENA_PROFILE.summary} Interrogez l’assistant vocal en temps réel
                en français, en anglais ou en espagnol sur ses expériences chez
                Amundi AM, Agence Mythologies ou son échange à Glasgow.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={status === "connecting"}
                  onClick={() =>
                    status === "listening" || status === "speaking"
                      ? disconnect()
                      : handleConnect()
                  }
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#D93870] hover:bg-[#BE2C60] disabled:opacity-70 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>
                    {status === "connecting"
                      ? "Connexion en cours…"
                      : status === "listening" || status === "speaking"
                      ? "Appel vocal en cours"
                      : "Lancer l’assistant vocal"}
                  </span>
                </button>
                <a
                  href={`mailto:${LENA_PROFILE.email}`}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#E4E2DD] bg-white hover:bg-[#F2F0EC] text-[#141413] text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <span>Contacter Léna</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>

            {/* Direct Contact Strip inside Left Column */}
            <div className="pt-6 border-t border-[#E4E2DD] flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#575550]">
              <span className="inline-flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#D93870] shrink-0" />
                <span>{LENA_PROFILE.location}</span>
              </span>
              <a
                href={`mailto:${LENA_PROFILE.email}`}
                className="inline-flex items-center gap-2 hover:text-[#141413] transition-colors"
              >
                <Mail className="w-4 h-4 text-[#D93870] shrink-0" />
                <span>{LENA_PROFILE.email}</span>
              </a>
              <a
                href={LENA_PROFILE.phoneHref}
                className="inline-flex items-center gap-2 font-mono text-xs hover:text-[#141413] transition-colors tabular-nums"
              >
                <Phone className="w-4 h-4 text-[#D93870] shrink-0" />
                <span>{LENA_PROFILE.phone}</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <VoiceStudio
              status={status}
              isMuted={isMuted}
              errorMessage={errorMessage}
              micNotice={micNotice}
              transcript={transcript}
              elapsedSeconds={elapsedSeconds}
              voice={voice}
              mode={mode}
              onVoiceChange={handleVoiceChange}
              onModeChange={handleModeChange}
              onConnect={handleConnect}
              onDisconnect={disconnect}
              onToggleMute={toggleMute}
              onSendText={sendTextMessage}
              onClearTranscript={clearTranscript}
              inputAnalyserRef={inputAnalyserRef}
              outputAnalyserRef={outputAnalyserRef}
            />
          </div>
        </section>

        {/* Full-Width 4-Column Highlights Strip */}
        <section
          aria-label="Repères clés"
          className="border-y border-[#E4E2DD] py-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8"
        >
          {LENA_PROFILE.metrics.map((metric) => (
            <div key={metric.value} className="flex flex-col gap-1">
              <span className="font-serif text-xl font-semibold text-[#141413] tabular-nums">
                {metric.value}
              </span>
              <span className="text-xs text-[#575550]">{metric.label}</span>
            </div>
          ))}
        </section>

        {/* Experiences Section */}
        <section
          id="experiences"
          className={`py-14 transition-colors duration-200 rounded-2xl ${
            highlightedSection === "experiences"
              ? "bg-[#FEF7C3]/40 px-6 -mx-6"
              : ""
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#D93870]">
                Parcours professionnel & international
              </span>
              <h2 className="font-serif text-3xl font-semibold tracking-tight text-[#141413]">
                Expériences
              </h2>
            </div>

            <div
              role="group"
              aria-label="Filtrer les expériences"
              className="inline-flex items-center gap-1 p-1 bg-[#F2F0EC] rounded-lg self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setExperienceFilter("all")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  experienceFilter === "all"
                    ? "bg-white text-[#141413] shadow-xs"
                    : "text-[#575550] hover:text-[#141413]"
                }`}
              >
                Toutes
              </button>
              <button
                type="button"
                onClick={() => setExperienceFilter("events")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  experienceFilter === "events"
                    ? "bg-white text-[#141413] shadow-xs"
                    : "text-[#575550] hover:text-[#141413]"
                }`}
              >
                Événementiel
              </button>
              <button
                type="button"
                onClick={() => setExperienceFilter("international")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  experienceFilter === "international"
                    ? "bg-white text-[#141413] shadow-xs"
                    : "text-[#575550] hover:text-[#141413]"
                }`}
              >
                International
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {filteredExperiences.map((exp) => (
              <article
                key={exp.id}
                className="bg-white border border-[#E4E2DD] rounded-2xl p-6 flex flex-col justify-between gap-6"
              >
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#575550]">
                    <span className="font-mono tabular-nums">{exp.period}</span>
                    <span aria-hidden="true">·</span>
                    <span>{exp.location}</span>
                  </div>

                  <div>
                    <h3 className="font-serif text-xl font-semibold text-[#141413]">
                      {exp.role}
                    </h3>
                    <p className="text-sm font-medium text-[#D93870] mt-1">
                      {exp.organization}
                    </p>
                  </div>

                  <ul className="flex flex-col gap-2.5 text-sm text-[#575550] leading-relaxed">
                    {exp.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="text-[#D93870] mt-1 text-xs leading-none"
                        >
                          ✦
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-4 border-t border-[#E4E2DD]">
                  <button
                    type="button"
                    onClick={() => askAboutExperience(exp.voicePrompt)}
                    className="inline-flex items-center gap-2 text-xs font-medium text-[#141413] hover:text-[#D93870] transition-colors cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5 shrink-0" />
                    <span>Poser une question vocale sur ce poste</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Education & Skills Split */}
        <section className="py-14 border-t border-[#E4E2DD] grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Education */}
          <div
            id="formation"
            className={`lg:col-span-5 flex flex-col gap-6 transition-colors duration-200 rounded-2xl ${
              highlightedSection === "formation"
                ? "bg-[#FEF7C3]/40 p-5 -m-5"
                : ""
            }`}
          >
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#D93870]">
                Parcours académique
              </span>
              <h2 className="font-serif text-3xl font-semibold tracking-tight text-[#141413]">
                Formation
              </h2>
            </div>

            <div className="flex flex-col divide-y divide-[#E4E2DD] border-y border-[#E4E2DD]">
              {LENA_PROFILE.education.map((edu) => (
                <div key={edu.id} className="py-6 flex flex-col gap-2">
                  <span className="font-mono text-xs text-[#575550] tabular-nums">
                    {edu.period}
                  </span>
                  <h3 className="font-serif text-xl font-semibold text-[#141413]">
                    {edu.institution}
                  </h3>
                  <p className="text-sm font-medium text-[#D93870]">
                    {edu.degree}
                  </p>
                  <p className="text-sm text-[#575550] leading-relaxed mt-1">
                    {edu.details}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Competencies */}
          <div
            id="competences"
            className={`lg:col-span-7 flex flex-col gap-6 transition-colors duration-200 rounded-2xl ${
              highlightedSection === "competences"
                ? "bg-[#FEF7C3]/40 p-5 -m-5"
                : ""
            }`}
          >
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#D93870]">
                Savoir-faire & posture professionnelle
              </span>
              <h2 className="font-serif text-3xl font-semibold tracking-tight text-[#141413]">
                Compétences
              </h2>
            </div>

            <div className="flex flex-col divide-y divide-[#E4E2DD] border-y border-[#E4E2DD]">
              {LENA_PROFILE.competencies.map((skill) => (
                <div
                  key={skill.index}
                  className="py-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-baseline"
                >
                  <span className="sm:col-span-1 font-mono text-xs text-[#D93870] tabular-nums">
                    {skill.index}
                  </span>
                  <div className="sm:col-span-11 flex flex-col gap-1">
                    <h3 className="text-base font-semibold text-[#141413]">
                      {skill.title}
                    </h3>
                    <p className="text-sm text-[#575550] leading-relaxed">
                      {skill.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Contact & Footer */}
        <footer
          id="contact"
          className={`py-12 border-t border-[#E4E2DD] flex flex-col md:flex-row items-start md:items-center justify-between gap-6 transition-colors duration-200 rounded-2xl ${
            highlightedSection === "contact" ? "bg-[#FEF7C3]/40 px-6 -mx-6" : ""
          }`}
        >
          <div className="flex flex-col gap-1">
            <span className="font-serif text-xl font-semibold text-[#141413]">
              {LENA_PROFILE.fullName}
            </span>
            <span className="text-sm text-[#575550]">
              {LENA_PROFILE.title} · {LENA_PROFILE.location}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-[#575550]">
            <a
              href={`mailto:${LENA_PROFILE.email}`}
              className="hover:text-[#141413] hover:underline underline-offset-4 transition-colors"
            >
              {LENA_PROFILE.email}
            </a>
            <a
              href={LENA_PROFILE.phoneHref}
              className="font-mono text-xs hover:text-[#141413] hover:underline underline-offset-4 transition-colors tabular-nums"
            >
              {LENA_PROFILE.phone}
            </a>
            <button
              type="button"
              onClick={() => setIsPdfOpen(true)}
              className="text-sm font-medium text-[#D93870] hover:underline underline-offset-4 cursor-pointer"
            >
              Ouvrir le CV original (PDF)
            </button>
          </div>
        </footer>
      </main>

      <PdfModal isOpen={isPdfOpen} onClose={() => setIsPdfOpen(false)} />
    </div>
  );
}
