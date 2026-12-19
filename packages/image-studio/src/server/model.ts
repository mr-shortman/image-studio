import sharp from "sharp";
import { ratioOf, type CropRatio, type IdeaKind, type Locale, type Review } from "../contract/index.js";
import type { CropSeams } from "./crop.js";
import type { ReviewExtension } from "./prompts.js";

/** Wo der vorhandene Bildteil auf der Ergänigungsfläche sitzt und welche Ränder fortzuschreiben sind. */
export type ExtendHint = {
  part: { x: number; y: number; width: number; height: number };
  seams: CropSeams;
};

export type TokenUsage = { input: number; output: number };
/** Meldet den Verbrauch eines Aufrufs, sofern der Anbieter ihn nennt. */
type TokenReport = { onTokens?: (tokens: TokenUsage) => void };

export type GenerateInput = TokenReport & {
  /** Reihenfolge wie im Prompt benannt: Produktfoto, dann Kulisse oder Ausgangsbild. */
  images: Buffer[];
  prompt: string;
  aspectRatio: CropRatio;
  /** Nur bei "crop" mit ergänztem Rand: das letzte Bild ist die graue Fläche, die fortgeschrieben werden soll. */
  extend?: ExtendHint;
};
export type ReviewInput = TokenReport & {
  photo: Buffer;
  result: Buffer;
  /** Der eigene Hintergrund des Nutzers. Was darauf zu sehen ist, ist kein Fehler. */
  background?: Buffer;
  wishes: string[];
  locale: Locale;
  /** Nur bei "crop" mit ergänztem Rand: Zu prüfen sind dann allein die neuen Ränder. */
  extension?: ReviewExtension;
  /** Die Kontrolle nennt zusätzlich, wo das Produkt im Bild steht. */
  locate?: boolean;
};
/** Rahmen um das ganze Produkt, jeweils 0 bis 1 vom oberen bzw. linken Bildrand. */
export type ProductBox = { top: number; left: number; bottom: number; right: number };
/** Befund der Kontrolle, mit `locate` auch der Rahmen um das Produkt, sofern das Modell ihn erkennt. */
export type ReviewOutcome = Review & { box?: ProductBox };
export type IdeasInput = {
  /** Was gesucht ist: Wünsche für den ersten Vorschlag oder Varianten eines fertigen Bildes. */
  kind: IdeaKind;
  /** Bei "wishes" das Foto des Nutzers, bei "variants" das fertige Bild. */
  image: Buffer;
  /** Was der Nutzer bisher gewünscht hat. */
  wishes: string[];
  /** So viele Ideen sollen es sein, die besten zuerst. */
  count: number;
  locale: Locale;
};

export type ImageModel = {
  name: string;
  /** Liefert nur Platzhalter, die Oberfläche weist darauf hin. */
  demo?: boolean;
  /** Kosten pro Bild inklusive Kontrolle. */
  costPerImageUsd: number;
  /**
   * Erzeugt ein Bild. Ein `StudioError` mit "busy" oder "internal" heißt: Der Anbieter hat die Anfrage abgelehnt und
   * nichts berechnet. Dann zählt der Aufruf nicht zu den Kosten.
   */
  generate(input: GenerateInput): Promise<Buffer>;
  /** Vergleicht das Ergebnis mit dem Foto. Ohne diese Methode entfällt die Kontrolle. */
  review?(input: ReviewInput): Promise<ReviewOutcome>;
  /** Schlägt Wünsche oder Varianten vor, die zum Bild passen. Ohne diese Methode gelten die festen Ideen aus den Texten. */
  ideas?(input: IdeasInput): Promise<string[]>;
  /** Kosten für einen Aufruf von `ideas`. */
  costPerIdeasUsd?: number;
};

/** Platzhalter für die Entwicklung der Oberfläche. Ruft kein Bildmodell auf und kostet nichts. */
export function demoModel(options: { delayMs?: number } = {}): ImageModel {
  let count = 0;
  return {
    name: "demo",
    demo: true,
    costPerImageUsd: 0,
    async generate({ images, aspectRatio, extend }) {
      await new Promise((done) => setTimeout(done, options.delayMs ?? 1500));
      if (extend) return extendPlaceholder(images[images.length - 1]!, extend);
      const number = ++count;
      const ratio = ratioOf(aspectRatio);
      const width = Math.round(ratio >= 1 ? 1024 : 1024 * ratio);
      const height = Math.round(ratio >= 1 ? 1024 / ratio : 1024);
      const label = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="32" y="64" font-family="sans-serif" font-size="34" font-weight="600" fill="#fff" stroke="#000" stroke-opacity=".4" paint-order="stroke">PLATZHALTER ${number}</text></svg>`;
      return sharp(images[0])
        .resize(width, height, { fit: "cover" })
        .modulate({ brightness: 0.8 + (number % 5) * 0.1 })
        .composite([{ input: Buffer.from(label) }])
        .png()
        .toBuffer();
    },
  };
}

/**
 * Platzhalter für Weg B: schreibt die grauen Ränder aus dem Bildrand fort, indem jeweils der
 * letzte Pixelstreifen an der Naht in die Fläche gezogen wird. Ein echter Modellaufruf wäre hier zu teuer;
 * die Fläche reicht für die Oberfläche und die Tests.
 */
async function extendPlaceholder(canvas: Uint8Array, { part, seams }: ExtendHint): Promise<Buffer> {
  const { width, height } = await sharp(canvas).metadata();
  const { x, y, width: pw, height: ph } = part;
  const right = width - (x + pw);
  const bottom = height - (y + ph);
  const strip = async (left: number, top: number, w: number, h: number) =>
    sharp(canvas).extract({ left, top, width: w, height: h }).png().toBuffer();
  const ops: { input: Buffer; left: number; top: number }[] = [];

  // Ecken zuerst, damit die Streifen darüber liegen
  if (seams.left && seams.top && x > 0 && y > 0)
    ops.push({ input: await strip(x, y, 1, 1).then((b) => sharp(b).resize(x, y).toBuffer()), left: 0, top: 0 });
  if (seams.right && seams.top && right > 0 && y > 0)
    ops.push({
      input: await strip(x + pw - 1, y, 1, 1).then((b) => sharp(b).resize(right, y).toBuffer()),
      left: x + pw,
      top: 0,
    });
  if (seams.left && seams.bottom && x > 0 && bottom > 0)
    ops.push({
      input: await strip(x, y + ph - 1, 1, 1).then((b) => sharp(b).resize(x, bottom).toBuffer()),
      left: 0,
      top: y + ph,
    });
  if (seams.right && seams.bottom && right > 0 && bottom > 0)
    ops.push({
      input: await strip(x + pw - 1, y + ph - 1, 1, 1).then((b) => sharp(b).resize(right, bottom).toBuffer()),
      left: x + pw,
      top: y + ph,
    });
  if (seams.left && x > 0)
    ops.push({
      input: await sharp(await strip(x, y, 1, ph)).resize(x, ph, { fit: "fill" }).toBuffer(),
      left: 0,
      top: y,
    });
  if (seams.right && right > 0)
    ops.push({
      input: await sharp(await strip(x + pw - 1, y, 1, ph)).resize(right, ph, { fit: "fill" }).toBuffer(),
      left: x + pw,
      top: y,
    });
  if (seams.top && y > 0)
    ops.push({
      input: await sharp(await strip(x, y, pw, 1)).resize(pw, y, { fit: "fill" }).toBuffer(),
      left: x,
      top: 0,
    });
  if (seams.bottom && bottom > 0)
    ops.push({
      input: await sharp(await strip(x, y + ph - 1, pw, 1)).resize(pw, bottom, { fit: "fill" }).toBuffer(),
      left: x,
      top: y + ph,
    });

  return ops.length === 0 ? Buffer.from(canvas) : sharp(canvas).composite(ops).png().toBuffer();
}