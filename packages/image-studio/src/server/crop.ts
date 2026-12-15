/**
 * Zuschneiden und Rand ergänzen.
 *
 * Weg A: Der Rahmen liegt im Bild. `sharp.extract` auf dem Original in voller Auflösung, kein Modell.
 * Weg B: Der Rahmen ragt hinaus. Der Server legt eine Fläche im Zielformat an (vorhandener Bildteil
 * an der richtigen Stelle, Rest neutral grau), das Modell schreibt nur das Graue fort, und darüber
 * kommt der originale Bildteil mit weichem Übergang. Außerhalb des Übergangs ist er unverändert.
 */
import sharp from "sharp";
import { ratioOf, type CropFrame, type CropRatio } from "../contract/index.js";
import { StudioError } from "./errors.js";

const MAX_PIXELS = 50_000_000;
/** Die lange Kante der Ergänigungsfläche ist höchstens so groß. */
const CANVAS_MAX_EDGE = 2048;
/** Unter dieser langen Kante endet der Zoom; der Server lehnt kleinere Ausgaben ab. */
export const CROP_MIN_EDGE = 512;
/** Der originale Bildteil muss mindestens so viel der Zielfläche füllen. */
const MIN_ORIGINAL_SHARE = 0.3;
/** Breite des weichen Übergangs vom Modellergebnis zum Original, in Canvas-Pixeln. */
const TRANSITION_PX = 24;
/**
 * Erlaubte mittlere Farbabweichung im Randstreifen (0–255). Größer gilt der Ergänzungversuch als misslungen.
 * Vorabtest vom 15.12.2026: passende Ränder 0,7 bis 4,6, der Rand einer anderen Stimmung ab 17,9.
 */
export const TRANSITION_TOLERANCE = 12;

const NEUTRAL_GRAY = { r: 128, g: 128, b: 128 } as const;

export type CropSeams = { left: boolean; top: boolean; right: boolean; bottom: boolean };

export type CropPlan = {
  /** Rahmen in Pixeln des Originals. */
  frame: { x: number; y: number; width: number; height: number };
  /** Der originale Bildteil in Pixeln des Originals. */
  partSource: { left: number; top: number; width: number; height: number };
  /** Zielgröße der Fläche (Weg B), lange Kante höchstens 2048 px. */
  canvas: { width: number; height: number };
  /** Der originale Bildteil auf der Fläche, in Canvas-Pixeln. */
  part: { x: number; y: number; width: number; height: number };
  /** Ränder, an denen auf der Fläche mindestens ein Pixel fehlt. */
  seams: CropSeams;
  /** true: es fehlt Fläche, Weg B. */
  extended: boolean;
};

const invalid = (message: string) => new StudioError("invalid-request", message);

/**
 * Rechnet den Rahmen auf das Original, prüft ihn und legt den Plan für Weg A oder B fest.
 * Ungültig: nicht endliche Zahlen, falsches Seitenverhältnis (1 % Toleranz), zu klein, unter 30 % Original.
 */
export async function planCrop(bytes: Uint8Array, frame: CropFrame, ratio: CropRatio): Promise<CropPlan> {
  const values = [frame?.x, frame?.y, frame?.width, frame?.height];
  if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) {
    throw invalid("Rahmen enthält keine endlichen Zahlen");
  }
  if (frame.width <= 0 || frame.height <= 0) throw invalid("Rahmen ist leer");

  // Maße nach EXIF-Drehung, denn zugeschnitten wird das gedrehte Bild
  const { autoOrient } = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  const srcW = autoOrient.width;
  const srcH = autoOrient.height;
  if (!srcW || !srcH) throw invalid("Ausgangsbild hat keine Maße");

  const fx = Math.round(frame.x * srcW);
  const fy = Math.round(frame.y * srcH);
  const fw = Math.round(frame.width * srcW);
  const fh = Math.round(frame.height * srcH);

  const target = ratioOf(ratio);
  if (Math.abs(fw / fh - target) > 0.01 * target) throw invalid("Rahmen hat nicht das Zielseitenverhältnis");
  if (Math.max(fw, fh) < CROP_MIN_EDGE) throw invalid(`Ausgabe ist kleiner als ${CROP_MIN_EDGE} px`);

  const left = Math.max(0, fx);
  const top = Math.max(0, fy);
  const partW = Math.min(srcW, fx + fw) - left;
  const partH = Math.min(srcH, fy + fh) - top;
  if (partW <= 0 || partH <= 0) throw invalid("Rahmen trifft das Bild nicht");
  if ((partW * partH) / (fw * fh) < MIN_ORIGINAL_SHARE) throw invalid("Zu wenig Original im Ausschnitt");

  const scale = Math.min(1, CANVAS_MAX_EDGE / Math.max(fw, fh));
  const canvas = { width: Math.round(fw * scale), height: Math.round(fh * scale) };
  // Kanten statt Breiten runden, damit der Bildteil nie über die Fläche hinausragt
  const x = Math.round((left - fx) * scale);
  const y = Math.round((top - fy) * scale);
  const right = Math.round((left - fx + partW) * scale);
  const bottom = Math.round((top - fy + partH) * scale);
  // Ein Überstand, der auf der Fläche keinen Pixel ergibt, ist keine Naht und kein Grund für einen Modellaufruf
  const seams: CropSeams = { left: x > 0, top: y > 0, right: right < canvas.width, bottom: bottom < canvas.height };

  return {
    frame: { x: fx, y: fy, width: fw, height: fh },
    partSource: { left, top, width: partW, height: partH },
    canvas,
    part: { x, y, width: right - x, height: bottom - y },
    seams,
    extended: seams.left || seams.top || seams.right || seams.bottom,
  };
}

/** Weg A: reiner Zuschnitt auf dem Original in voller Auflösung. */
export async function cropBytes(bytes: Uint8Array, plan: CropPlan): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .extract(plan.partSource)
    .png()
    .toBuffer();
}

/** Weg B, Schritt 1: Fläche im Zielformat, vorhandener Bildteil an der richtigen Stelle, Rest neutral grau. */
export async function buildCanvas(bytes: Uint8Array, plan: CropPlan): Promise<Buffer> {
  const part = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .extract(plan.partSource)
    .resize(plan.part.width, plan.part.height, { fit: "fill" })
    .png()
    .toBuffer();
  return sharp({
    create: { width: plan.canvas.width, height: plan.canvas.height, channels: 3, background: NEUTRAL_GRAY },
  })
    .composite([{ input: part, left: plan.part.x, top: plan.part.y }])
    .png()
    .toBuffer();
}

/**
 * Weg B, Schritt 3: Die Antwort kommt auf die Zielgröße, darüber der originale Bildteil mit weichem
 * Übergang von etwa 24 px nach innen. `deviation` ist die mittlere Farbabweichung im Randstreifen;
 * über TRANSITION_TOLERANCE passt die Antwort nicht zum Original und der Versuch ist misslungen.
 */
export async function composeExtended(
  modelOutput: Uint8Array,
  source: Uint8Array,
  plan: CropPlan,
): Promise<{ image: Buffer; deviation: number }> {
  const { canvas, part } = plan;
  const answer = await sharp(modelOutput, { limitInputPixels: MAX_PIXELS })
    .resize(canvas.width, canvas.height, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const original = await sharp(source, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .extract(plan.partSource)
    .resize(part.width, part.height, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const mask = transitionMask(plan);
  const rgba = Buffer.alloc(part.width * part.height * 4);
  for (let i = 0; i < mask.length; i++) {
    rgba[i * 4] = original.data[i * 3]!;
    rgba[i * 4 + 1] = original.data[i * 3 + 1]!;
    rgba[i * 4 + 2] = original.data[i * 3 + 2]!;
    rgba[i * 4 + 3] = mask[i]!;
  }
  const overlay = await sharp(rgba, { raw: { width: part.width, height: part.height, channels: 4 } })
    .png()
    .toBuffer();
  const image = await sharp(answer.data, { raw: { width: canvas.width, height: canvas.height, channels: 3 } })
    .composite([{ input: overlay, left: part.x, top: part.y }])
    .png()
    .toBuffer();

  return { image, deviation: seamDeviation(plan, answer, original) };
}

/** Deckkraft des originalen Bildteils auf der Fläche: 255 im Inneren, sanfter Übergang an den Nähten. */
function transitionMask(plan: CropPlan): Uint8Array {
  const { width, height } = plan.part;
  const t = Math.max(1, Math.min(TRANSITION_PX, Math.floor(Math.min(width, height) / 2)));
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let alpha = 255;
      if (plan.seams.left) alpha = Math.min(alpha, Math.round((x / t) * 255));
      if (plan.seams.right) alpha = Math.min(alpha, Math.round(((width - 1 - x) / t) * 255));
      if (plan.seams.top) alpha = Math.min(alpha, Math.round((y / t) * 255));
      if (plan.seams.bottom) alpha = Math.min(alpha, Math.round(((height - 1 - y) / t) * 255));
      mask[y * width + x] = alpha;
    }
  }
  return mask;
}

/**
 * Mittlere Farbabweichung im Randstreifen: die Durchschnittsfarbe des Originals direkt an der Naht
 * im Vergleich mit der Durchschnittsfarbe der Antwort direkt daneben (im ergänzten Bereich).
 */
function seamDeviation(plan: CropPlan, answer: { data: Uint8Array }, original: { data: Uint8Array }): number {
  const { canvas, part } = plan;
  const t = Math.max(1, Math.min(TRANSITION_PX, Math.floor(Math.min(part.width, part.height) / 2)));
  const mean = (data: Uint8Array, width: number, x0: number, y0: number, w: number, h: number) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * width + x) * 3;
        r += data[i]!;
        g += data[i + 1]!;
        b += data[i + 2]!;
      }
    }
    const n = w * h;
    return { r: r / n, g: g / n, b: b / n };
  };
  let worst = 0;
  const compare = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
    worst = Math.max(worst, (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)) / 3);
  };

  // Originalstreifen aus dem Bildteil, Antwortstreifen aus der Fläche direkt daneben
  if (plan.seams.left) {
    const w = Math.min(t, part.x);
    compare(
      mean(original.data, part.width, 0, 0, w, part.height),
      mean(answer.data, canvas.width, part.x - w, part.y, w, part.height),
    );
  }
  if (plan.seams.right) {
    const w = Math.min(t, canvas.width - (part.x + part.width));
    compare(
      mean(original.data, part.width, part.width - w, 0, w, part.height),
      mean(answer.data, canvas.width, part.x + part.width, part.y, w, part.height),
    );
  }
  if (plan.seams.top) {
    const h = Math.min(t, part.y);
    compare(
      mean(original.data, part.width, 0, 0, part.width, h),
      mean(answer.data, canvas.width, part.x, part.y - h, part.width, h),
    );
  }
  if (plan.seams.bottom) {
    const h = Math.min(t, canvas.height - (part.y + part.height));
    compare(
      mean(original.data, part.width, 0, part.height - h, part.width, h),
      mean(answer.data, canvas.width, part.x, part.y + part.height, part.width, h),
    );
  }
  return worst;
}