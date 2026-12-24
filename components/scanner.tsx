"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { adoptOffProduct, resolveBarcode, saveFood } from "@/app/actions";
import { FoodForm } from "./food-form";
import type { OffProduct } from "@/lib/off";
import type { Food } from "@/lib/types";
import { Button, Card, inputClass } from "./ui";

/**
 * The camera.
 *
 * Two decoders, because one of them is not everywhere: Chrome on Android has a
 * native `BarcodeDetector`, and Safari does not. When it is missing the page
 * lazy-loads @zxing/browser, which owns its own camera loop — so the support
 * matrix stops mattering and the WASM only downloads on the phones that need
 * it.
 *
 * `getUserMedia` needs a secure context. This screen cannot work from a
 * file:// page — it is localhost or HTTPS, or nothing.
 */

type Phase =
  | { k: "idle" }
  | { k: "scanning" }
  | { k: "looking"; barcode: string }
  | { k: "unknown"; barcode: string }
  | { k: "suspect"; product: OffProduct }
  | { k: "error"; message: string };

type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];

/** Back camera at a real resolution: the default 640×480 is too coarse to read
 *  a barcode unless the box is right against the lens. */
const CAMERA: MediaStreamConstraints = {
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
};

/**
 * Phones' main lenses cannot focus closer than ~10–15 cm, which is why a
 * barcode had to be held far away. A little zoom lets the pack sit at a normal
 * distance and still fill the frame. Both settings are skipped where the
 * browser does not offer them.
 */
async function tuneCamera(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  if (!track?.getCapabilities) return;
  const caps = track.getCapabilities() as MediaTrackCapabilities & {
    zoom?: { min: number; max: number }; focusMode?: string[];
  };
  const advanced: Record<string, unknown>[] = [];
  if (caps.focusMode?.includes("continuous")) advanced.push({ focusMode: "continuous" });
  if (caps.zoom && caps.zoom.max >= 1.5) advanced.push({ zoom: Math.min(2, caps.zoom.max) });
  if (advanced.length) await track.applyConstraints({ advanced } as MediaTrackConstraints).catch(() => {});
}

export function Scanner({ day, meal }: { day: string; meal: string }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [typed, setTyped] = useState("");

  const stop = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
  }, []);

  const handleCode = useCallback(async (barcode: string) => {
    stop();
    setPhase({ k: "looking", barcode });
    const result = await resolveBarcode(barcode);
    if (result.status === "known") {
      router.push(`/add/${result.food.id}?d=${day}&meal=${encodeURIComponent(meal)}`);
      return;
    }
    if (result.status === "found" && result.product.problem) {
      setPhase({ k: "suspect", product: result.product });
      return;
    }
    if (result.status === "found") {
      // Straight through to the portion step, taking the product in on the way.
      const fd = new FormData();
      const p: OffProduct = result.product;
      fd.set("day", day); fd.set("meal", meal);
      fd.set("barcode", p.barcode); fd.set("name", p.name);
      fd.set("brand", p.brand ?? "");
      fd.set("kcal", String(p.kcal)); fd.set("protein", String(p.protein));
      fd.set("carb", String(p.carb)); fd.set("fat", String(p.fat)); fd.set("servingLabel", p.servingLabel);
      fd.set("fiber", p.fiber === null ? "" : String(p.fiber));
      fd.set("satFat", p.satFat === null ? "" : String(p.satFat));
      fd.set("sugar", p.sugar === null ? "" : String(p.sugar));
      fd.set("servingGrams", p.servingGrams === null ? "" : String(p.servingGrams));
      await adoptOffProduct(fd);
      return;
    }
    // Open Food Facts has patchy coverage of US shelves. A miss is ordinary —
    // he types the numbers once and owns that barcode from then on.
    setPhase({ k: "unknown", barcode });
  }, [day, meal, router, stop]);

  const start = useCallback(async () => {
    setPhase({ k: "scanning" });
    try {
      const video = videoRef.current;
      if (!video) return;

      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector })
        .BarcodeDetector;

      if (BD) {
        const stream = await navigator.mediaDevices.getUserMedia(CAMERA);
        void tuneCamera(stream);
        video.srcObject = stream;
        await video.play();

        const detector = new BD({ formats: FORMATS });
        let live = true;
        stopRef.current = () => {
          live = false;
          stream.getTracks().forEach((t) => t.stop());
          video.srcObject = null;
        };
        // Every animation frame would be ~60 detections a second and would
        // cook the phone. A barcode does not move that fast.
        const tick = async () => {
          if (!live) return;
          try {
            const [hit] = await detector.detect(video);
            if (hit?.rawValue) { void handleCode(hit.rawValue); return; }
          } catch { /* a dropped frame is not a failure; try the next one */ }
          if (live) setTimeout(tick, 150);
        };
        setTimeout(tick, 150);
        return;
      }

      // Safari, and anything else without the native detector.
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      // decodeFromVideoDevice(undefined, …) takes whatever camera the library
      // picks first, which on a phone is usually the selfie one. Ask for the
      // back camera by constraint instead; the controls object is the same.
      const controls = await reader.decodeFromConstraints(
        CAMERA, video,
        (result) => { if (result) void handleCode(result.getText()); },
      );
      stopRef.current = () => controls.stop();
      if (video.srcObject instanceof MediaStream) void tuneCamera(video.srcObject);
    } catch (err) {
      const name = (err as { name?: string })?.name;
      setPhase({
        k: "error",
        message: name === "NotAllowedError"
          ? "Camera access was refused. Allow it for this site in Settings, then try again."
          : !window.isSecureContext
            ? "The camera only works over https — open the deployed site, not a local file."
            : "Could not start the camera. Type the number instead.",
      });
    }
  }, [handleCode]);

  // "Scan barcode" already said what he wants — the camera starts on arrival.
  // Run once; `start` changes identity with handleCode but must not restart.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) { started.current = true; void start(); }
    return stop;
  }, [start, stop]);

  if (phase.k === "unknown") {
    return <UnknownBarcode barcode={phase.barcode} day={day} meal={meal} />;
  }
  if (phase.k === "suspect") {
    return <SuspectProduct product={phase.product} day={day} meal={meal} />;
  }

  return (
    <div className="space-y-4">
      <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-black shadow-card">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />
        {/* A guide, not a crop — the whole frame is read. Wide, like a barcode. */}
        <div className="pointer-events-none absolute inset-x-4 inset-y-[22%] rounded-2xl border-2 border-white/80" />
        {phase.k === "idle" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 px-6 text-center text-sm text-white/85">
            Starting camera…
          </div>
        )}
        {phase.k === "looking" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-sm text-white">
            Looking up {phase.barcode}…
          </div>
        )}
      </div>

      {phase.k === "error" && (
        <Card className="p-4">
          <p className="text-sm text-bad">{phase.message}</p>
          <Button onClick={start} className="mt-3 w-full">Try again</Button>
        </Card>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void handleCode(typed.trim()); }}
        className="flex items-end gap-2"
      >
        <label className="flex-1 text-[0.8125rem] font-medium text-ink-dim">
          <span className="px-1">Or type the number under the barcode</span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            inputMode="numeric"
            placeholder="0038000138416"
            className={`${inputClass} tnum mt-1`}
          />
        </label>
        <Button type="submit" disabled={!typed.trim()}>Look up</Button>
      </form>
    </div>
  );
}

/**
 * Not in Open Food Facts. This form is the whole point of the screen being
 * honest about coverage: it is as fast as the happy path, and it keeps the
 * barcode, so the same product is one tap next week. It is the same food form
 * as Create food, so the label can be copied per serving as printed.
 */
function UnknownBarcode(
  { barcode, day, meal }: { barcode: string; day: string; meal: string },
) {
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="font-semibold">Not found</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-dim">
          Copy the label once and this barcode is yours from now on.
        </p>
        <p className="tnum mt-2 text-xs text-ink-faint">Barcode {barcode}</p>
      </Card>
      <FoodForm action={saveFood} hidden={{ barcode, day, meal }} submitLabel="Save and choose amount" />
    </div>
  );
}

/**
 * Found in Open Food Facts, but the numbers fail the same checks the store
 * foods went through — usually a per-serving value typed into the per-100 g box.
 * The form opens with OFF's numbers so only the wrong ones need retyping.
 */
function SuspectProduct(
  { product: p, day, meal }: { product: OffProduct; day: string; meal: string },
) {
  const food: Food = {
    id: 0, name: p.name, brand: p.brand, barcode: p.barcode,
    kcal: p.kcal, protein: p.protein, carb: p.carb, fat: p.fat, fiber: p.fiber,
    satFat: p.satFat, sugar: p.sugar, omega3Fish: null, omega3Plant: null,
    source: "off", store: null,
    servings: p.servingGrams ? [{ id: 0, label: p.servingLabel, grams: p.servingGrams }] : [],
  };
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="font-semibold">Check the numbers</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-dim">
          Open Food Facts has this product, but its numbers don&apos;t add up: {p.problem}.
          Compare them with the label before saving.
        </p>
        <p className="tnum mt-2 text-xs text-ink-faint">Barcode {p.barcode}</p>
      </Card>
      <FoodForm action={saveFood} hidden={{ barcode: p.barcode, day, meal }} food={food} submitLabel="Save and choose amount" />
    </div>
  );
}
