import { useEffect, useRef, type RefObject } from "react";
import type { ConnectionStatus } from "../hooks/useLiveVoice";

interface VoiceVisualizerProps {
  status: ConnectionStatus;
  isMuted: boolean;
  inputAnalyserRef: RefObject<AnalyserNode | null>;
  outputAnalyserRef: RefObject<AnalyserNode | null>;
}

export function VoiceVisualizer({
  status,
  isMuted,
  inputAnalyserRef,
  outputAnalyserRef,
}: VoiceVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let animationId = 0;
    let phase = 0;
    const barCount = 40;
    const smoothed = new Float32Array(barCount);

    const renderFrame = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetWidth = Math.max(1, Math.floor(rect.width * dpr));
      const targetHeight = Math.max(1, Math.floor(rect.height * dpr));

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const width = rect.width;
      const height = rect.height;
      ctx.clearRect(0, 0, width, height);

      const analyser =
        status === "speaking"
          ? outputAnalyserRef.current
          : status === "listening" && !isMuted
          ? inputAnalyserRef.current
          : null;

      let freqData: Uint8Array<ArrayBuffer> | null = null;
      if (analyser) {
        freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analyser.getByteFrequencyData(freqData);
      }

      phase += prefersReducedMotion ? 0 : 0.04;

      const gap = 4;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      const centerY = height / 2;
      const maxBarHeight = height * 0.78;

      for (let i = 0; i < barCount; i++) {
        let targetNorm = 0.08;

        if (freqData && freqData.length > 0) {
          const binIndex = Math.min(
            freqData.length - 1,
            Math.floor((i / barCount) * (freqData.length * 0.75))
          );
          const raw = freqData[binIndex] / 255;
          const envelope = Math.sin((i / (barCount - 1)) * Math.PI);
          targetNorm = 0.08 + raw * 0.92 * (0.45 + 0.55 * envelope);
        } else if (status === "connecting") {
          const wave = Math.sin(phase * 1.6 + i * 0.35) * 0.5 + 0.5;
          targetNorm = 0.12 + wave * 0.35;
        } else if (status === "listening" && !isMuted) {
          const wave = Math.sin(phase + i * 0.25) * 0.5 + 0.5;
          targetNorm = 0.1 + wave * 0.12;
        } else {
          targetNorm = 0.07;
        }

        smoothed[i] += (targetNorm - smoothed[i]) * 0.26;
        const barHeight = Math.max(3, smoothed[i] * maxBarHeight);
        const x = i * (barWidth + gap);
        const y = centerY - barHeight / 2;

        if (status === "speaking") {
          ctx.fillStyle = "#D93870";
        } else if (status === "listening" && !isMuted) {
          ctx.fillStyle = "#141413";
        } else if (status === "connecting") {
          ctx.fillStyle = "#6B6965";
        } else {
          ctx.fillStyle = "#D6D3CD";
        }

        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        } else {
          ctx.rect(x, y, barWidth, barHeight);
        }
        ctx.fill();
      }

      ctx.restore();
      animationId = window.requestAnimationFrame(renderFrame);
    };

    animationId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(animationId);
  }, [status, isMuted, inputAnalyserRef, outputAnalyserRef]);

  return (
    <div
      className="w-full h-20 rounded-xl bg-[#FAF9F6] border border-[#E4E2DD] px-4 flex items-center justify-center"
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="w-full h-14 block" />
    </div>
  );
}
