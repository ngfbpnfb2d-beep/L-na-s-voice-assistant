import { useEffect } from "react";
import { Download, X } from "lucide-react";
import { LENA_PROFILE } from "../data/lenaProfile";

interface PdfModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function PdfModal({ isOpen, onClose }: PdfModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CV original de Léna Le Coeur"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[86vh] bg-white rounded-2xl border border-[#E4E2DD] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#E4E2DD]">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-semibold text-[#141413] truncate">
              CV · Léna Le Coeur
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={LENA_PROFILE.pdfPath}
              download="CV_Lena_Le_Coeur.pdf"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#141413] hover:bg-[#2A2A28] text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’aperçu du CV"
              className="p-2 rounded-lg text-[#575550] hover:text-[#141413] hover:bg-[#F2F0EC] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 bg-[#F2F0EC]">
          <iframe
            src={LENA_PROFILE.pdfPath}
            title="CV de Léna Le Coeur"
            className="w-full h-full border-0"
          />
        </div>
      </div>
    </div>
  );
}
