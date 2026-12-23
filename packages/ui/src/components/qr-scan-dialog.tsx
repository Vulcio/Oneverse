import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog";

/** How often a frame is read (ms): often enough to feel instant, rarely enough for an old phone. */
const READ_EVERY_MS = 150;
/** Frames are read at most this wide (px): a QR code on a screen is big, and fewer pixels are quicker to read. */
const READ_WIDTH = 640;

type Reader = (frame: HTMLCanvasElement) => Promise<string | null>;

interface Detector {
  detect(source: HTMLCanvasElement): Promise<{ rawValue: string }[]>;
}

/** The browser's own reader where it has one (Chrome on Android), else ZXing's (every iPhone), loaded only when a scan starts. */
async function qrReader(): Promise<Reader> {
  const Native = (globalThis as { BarcodeDetector?: { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  const formats: string[] = (await Native?.getSupportedFormats?.().catch(() => [])) ?? [];
  if (Native && formats.includes("qr_code")) {
    const detector = new Native({ formats: ["qr_code"] });
    return async (frame) => (await detector.detect(frame).catch(() => []))[0]?.rawValue ?? null;
  }
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]);
  // Its WebAssembly comes from the app itself: on its own it asks jsDelivr for it.
  await prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });
  return async (frame) => {
    const image = frame.getContext("2d", { willReadFrequently: true })?.getImageData(0, 0, frame.width, frame.height);
    if (!image) return null;
    return (await readBarcodes(image, { formats: ["QRCode"], maxNumberOfSymbols: 1 }))[0]?.text || null;
  };
}

/**
 * Scan a QR code with the device's camera (issue #406): the back camera, in
 * a dialog, read until `onScan` takes what it found. `onScan` answers
 * whether it was the code wanted; when it wasn't, the dialog says so and
 * keeps reading. Where no camera can be opened, it says so: the code can
 * still be typed.
 */
export function QrScanDialog({ open, onOpenChange, onScan, title, description }: { open: boolean; onOpenChange: (open: boolean) => void; onScan: (text: string) => boolean; title?: string; description?: string }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<"camera" | "other" | null>(null);
  // The latest onScan, without restarting the camera when it changes.
  const take = useRef(onScan);
  take.current = onScan;

  useEffect(() => {
    if (!open) return;
    setProblem(null);
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch {
        if (!stopped) setProblem("camera");
        return;
      }
      if (stopped) return stream.getTracks().forEach((track) => track.stop());
      const element = video.current;
      if (!element) return;
      element.srcObject = stream;
      await element.play().catch(() => undefined);
      const read = await qrReader();
      let lastWrong = "";
      const tick = async () => {
        if (stopped) return;
        if (element.videoWidth > 0) {
          const scale = Math.min(1, READ_WIDTH / element.videoWidth);
          frame.width = Math.round(element.videoWidth * scale);
          frame.height = Math.round(element.videoHeight * scale);
          frame.getContext("2d")?.drawImage(element, 0, 0, frame.width, frame.height);
          const text = await read(frame);
          if (stopped) return;
          if (text && text !== lastWrong) {
            if (take.current(text)) return;
            lastWrong = text;
            setProblem("other");
          }
        }
        timer = setTimeout(tick, READ_EVERY_MS);
      };
      void tick();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="qr-scan-dialog">
        <DialogHeader>
          <DialogTitle>{title ?? t("common.qrScanTitle")}</DialogTitle>
          <DialogDescription>{description ?? t("common.qrScanHint")}</DialogDescription>
        </DialogHeader>
        {problem === "camera" ? (
          <p className="text-sm text-destructive" role="alert" data-testid="qr-scan-no-camera">
            {t("common.qrNoCamera")}
          </p>
        ) : (
          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-black">
            <video ref={video} muted playsInline className="size-full object-cover" data-testid="qr-scan-video" />
            {/* Where to put the code. */}
            <div aria-hidden className="pointer-events-none absolute inset-[15%] rounded-xl border-2 border-white/80 shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]" />
          </div>
        )}
        {problem === "other" ? (
          <p className="text-sm text-muted-foreground" role="status" data-testid="qr-scan-wrong">
            {t("common.qrNotThis")}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
