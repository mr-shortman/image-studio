/**
 * Zuschneiden und Rand ergänzen.
 *
 * Weg A: Der Rahmen liegt im Bild. `sharp.extract` auf dem Original in voller Auflösung, kein Modell.
 * Weg B: Der Rahmen ragt hinaus. Der Server legt eine Fläche im Zielformat an (vorhandener Bildteil
 * an der richtigen Stelle, Rest neutral grau), das Modell schreibt nur das Graue fort, und darüber
 * kommt der originale Bildteil mit weichem Übergang. Außerhalb des Übergangs ist er unverändert.
 * Ist der Rand des Originals einfarbig, genügt diese Farbe statt des Modells.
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
/** So breit ist der Streifen je Seite der Naht, in dem die Farben verglichen werden. */
const SEAM_PX = 8;
/** In so viele Abschnitte wird eine Naht dafür geteilt. */
const SEAM_SEGMENTS = 16;
/**
 * Erlaubte Farbabweichung an der Naht (0–255). Größer gilt der Ergänzungversuch als misslungen.
 * Vorabtest vom 15.12.2026: passende Ränder 0,7 bis 4,6, der Rand einer anderen Stimmung ab 17,9.
 */
export const TRANSITION_TOLERANCE = 12;
/**
 * So weit dürfen 99,5 % der Randpixel höchstens vom Mittel abweichen (0–255), damit der Rand als einfarbig gilt.
 * Gemessen am 17.12.2026: Freisteller auf Weiß mit Rauschen bis 6,5, zwölf Bilder mit Kulisse ab 10,5.
 */
const PLAIN_TOLERANCE = 7;
const PLAIN_OUTLIERS = 0.005;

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

/**
 * Der originale Bildteil in Canvas-Größe, Transparenz auf Weiß gelegt wie in `forModel`. Sonst schiene das
 * Füllgrau durch: Das Modell sähe keinen Rand, und die Naht würde gegen unsichtbare Farben gemessen.
 */
function originalPart(bytes: Uint8Array, plan: CropPlan) {
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .extract(plan.partSource)
    .resize(plan.part.width, plan.part.height, { fit: "fill" })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb");
}

/**
 * Weg B ohne Modell: Ist das Original an allen offenen Seiten einfarbig, etwa ein freigestelltes Produkt auf Weiß,
 * setzt diese Farbe den Rand fort. Sonst null. Mit Modell blieb das Füllgrau dort vermutlich stehen: Am 16.12.2026
 * scheiterte ein Auftrag in Produktion zweimal mit einer Abweichung von 127, so weit liegt Grau von Weiß entfernt.
 */
export async function extendPlain(bytes: Uint8Array, plan: CropPlan): Promise<Buffer | null> {
  const color = plainEdge(await originalPart(bytes, plan).raw().toBuffer(), plan);
  if (!color) return null;
  const [r, g, b] = color;
  const fill = await sharp({ create: { ...plan.canvas, channels: 3, background: { r, g, b } } }).png().toBuffer();
  return (await composeExtended(fill, bytes, plan)).image;
}

/** Die gemeinsame Farbe aller offenen Ränder oder null, wenn sie nicht einfarbig sind. */
function plainEdge(data: Uint8Array, { part: { width, height }, seams }: CropPlan): Color | null {
  const edge: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const open =
        (seams.left && x < SEAM_PX) ||
        (seams.right && x >= width - SEAM_PX) ||
        (seams.top && y < SEAM_PX) ||
        (seams.bottom && y >= height - SEAM_PX);
      if (open) edge.push((y * width + x) * 3);
    }
  }
  const mean = [0, 1, 2].map((channel) => edge.reduce((sum, i) => sum + data[i + channel]!, 0) / edge.length) as Color;
  const differs = (i: number) => mean.some((value, channel) => Math.abs(data[i + channel]! - value) > PLAIN_TOLERANCE);
  return edge.filter(differs).length <= edge.length * PLAIN_OUTLIERS ? (mean.map(Math.round) as Color) : null;
}

/**
 * Weg B, Schritt 1: Fläche im Zielformat, vorhandener Bildteil an der richtigen Stelle, Rest neutral grau. Als WebP wie
 * alle Eingabebilder, aber verlustfrei: Schon quality 92 verschiebt satte Flächen, und die Naht misst gegen das Original.
 */
export async function buildCanvas(bytes: Uint8Array, plan: CropPlan): Promise<Buffer> {
  const { width, height, x, y } = plan.part;
  const part = await originalPart(bytes, plan).raw().toBuffer();
  return sharp({ create: { ...plan.canvas, channels: 3, background: NEUTRAL_GRAY } })
    .composite([{ input: part, raw: { width, height, channels: 3 }, left: x, top: y }])
    .webp({ lossless: true, effort: 0 })
    .toBuffer();
}

/**
 * Weg B, Schritt 3: Die Antwort kommt auf die Zielgröße, darüber der originale Bildteil mit weichem
 * Übergang von etwa 24 px nach innen. `deviation` ist die Farbabweichung an der Naht;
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
  const original = await originalPart(source, plan).raw().toBuffer({ resolveWithObject: true });

  const mask = transitionMask(plan);
  const rgba = Buffer.alloc(part.width * part.height * 4);
  for (let i = 0; i < mask.length; i++) {
    rgba[i * 4] = original.data[i * 3]!;
    rgba[i * 4 + 1] = original.data[i * 3 + 1]!;
    rgba[i * 4 + 2] = original.data[i * 3 + 2]!;
    rgba[i * 4 + 3] = mask[i]!;
  }
  const image = await sharp(answer.data, { raw: { ...canvas, channels: 3 } })
    .composite([{ input: rgba, raw: { width: part.width, height: part.height, channels: 4 }, left: part.x, top: part.y }])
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
 * Farbabweichung an der Naht: das Original direkt innen gegen die Antwort direkt außen.
 * Gemessen wird in Abschnitten entlang der Naht, es gilt deren Median und davon die schlechteste Seite.
 * Ein Durchschnitt über die ganze Naht schlägt falsch an, wenn ein angeschnittenes Produkt kurz dahinter
 * endet. Ein falscher Rand weicht dagegen in fast allen Abschnitten ab.
 */
function seamDeviation(plan: CropPlan, answer: { data: Uint8Array }, original: { data: Uint8Array }): number {
  const { canvas, part, seams } = plan;
  const inside = (x: number, y: number, w: number, h: number) => meanColor(original.data, part.width, x, y, w, h);
  const outside = (x: number, y: number, w: number, h: number) =>
    meanColor(answer.data, canvas.width, part.x + x, part.y + y, w, h);
  const right = canvas.width - part.x - part.width;
  const bottom = canvas.height - part.y - part.height;

  const vertical = (gap: number, insideX: (w: number) => number, outsideX: (w: number) => number) => {
    const w = Math.min(SEAM_PX, gap, part.width);
    return medianOfSegments(part.height, (y, h) => distance(inside(insideX(w), y, w, h), outside(outsideX(w), y, w, h)));
  };
  const horizontal = (gap: number, insideY: (h: number) => number, outsideY: (h: number) => number) => {
    const h = Math.min(SEAM_PX, gap, part.height);
    return medianOfSegments(part.width, (x, w) => distance(inside(x, insideY(h), w, h), outside(x, outsideY(h), w, h)));
  };
  return Math.max(
    0,
    seams.left ? vertical(part.x, () => 0, (w) => -w) : 0,
    seams.right ? vertical(right, (w) => part.width - w, () => part.width) : 0,
    seams.top ? horizontal(part.y, () => 0, (h) => -h) : 0,
    seams.bottom ? horizontal(bottom, (h) => part.height - h, () => part.height) : 0,
  );
}

type Color = [number, number, number];

const distance = (a: Color, b: Color) =>
  (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

function meanColor(data: Uint8Array, rowWidth: number, left: number, top: number, w: number, h: number): Color {
  const sum: Color = [0, 0, 0];
  for (let y = top; y < top + h; y++) {
    for (let x = left; x < left + w; x++) {
      const i = (y * rowWidth + x) * 3;
      sum[0] += data[i]!;
      sum[1] += data[i + 1]!;
      sum[2] += data[i + 2]!;
    }
  }
  const n = w * h;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

/** Teilt die Naht in gleich lange Abschnitte und liefert den Median ihrer Werte. */
function medianOfSegments(length: number, measure: (start: number, size: number) => number): number {
  const count = Math.min(SEAM_SEGMENTS, length);
  const edge = (index: number) => Math.round((index * length) / count);
  const values = Array.from({ length: count }, (_, i) => measure(edge(i), edge(i + 1) - edge(i))).sort((a, b) => a - b);
  return values[Math.floor(count / 2)]!;
}
