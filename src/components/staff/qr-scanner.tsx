"use client";

import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { normalizeQrToken } from "@/lib/qr-token";
import { AlertIcon } from "./icons";

/** Romanian message for a getUserMedia failure. */
function cameraMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Accesul la cameră a fost refuzat. Permite camera pentru acest site din setările browserului sau folosește codul manual.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Nu am găsit o cameră pe acest telefon. Folosește codul manual.";
  if (name === "NotReadableError") return "Camera este folosită de altă aplicație. Închide aplicația și încearcă din nou.";
  return "Camera nu a pornit. Folosește codul manual.";
}

/**
 * Live QR reader. Mounted only after the employee taps "Scanează cardul", so the browser asks for
 * camera permission at that moment and not before. Decodes with jsQR (iOS Safari has no
 * BarcodeDetector) and stops the camera as soon as it reads a card code or unmounts.
 * The token is only passed on: the server and the database decide whether it is a valid card.
 */
export function QrScanner({ onToken }: { onToken: (token: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [notACard, setNotACard] = useState(false);
  const [live, setLive] = useState(false);
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let frame = 0;
    let stopped = false;
    let lastDecode = 0;
    const canvas = document.createElement("canvas");
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };

    const tick = (now: number) => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && now - lastDecode > 120) {
        lastDecode = now;
        const scale = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
          if (code) {
            const token = normalizeQrToken(code.data);
            if (token) {
              stop();
              navigator.vibrate?.(40);
              onTokenRef.current(token);
              return;
            }
            setNotACard(true);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };

    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera funcționează doar pe o conexiune sigură (HTTPS). Folosește codul manual.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e) {
        if (!stopped) setError(cameraMessage(e));
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) return stop();
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setLive(true);
      frame = requestAnimationFrame(tick);
    })();

    return stop;
  }, []);

  if (error) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-4 text-red-900">
        <AlertIcon className="mt-0.5 shrink-0" />
        <span>{error}</span>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-ink">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" aria-label="Imaginea camerei" />
        <svg aria-hidden="true" viewBox="0 0 100 100" className="pointer-events-none absolute inset-[14%] text-accent">
          <path
            d="M2 16V6a4 4 0 0 1 4-4h10M84 2h10a4 4 0 0 1 4 4v10M98 84v10a4 4 0 0 1-4 4H84M16 98H6a4 4 0 0 1-4-4V84"
            fill="none"
            stroke="currentColor"
            strokeWidth={4}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {!live && <p className="absolute inset-0 grid place-items-center text-surface/80">Se pornește camera…</p>}
      </div>
      <p role="status" className="text-center text-ink/75">
        {notACard ? "Acest cod QR nu este un card Amici di Cannoleria." : "Îndreaptă camera spre codul QR de pe telefonul clientului."}
      </p>
    </div>
  );
}
