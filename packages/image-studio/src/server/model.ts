import sharp from "sharp";
import { ratioOf, type AspectRatio, type Locale, type Review } from "../contract/index.js";

export type GenerateInput = {
  /** Reihenfolge wie im Prompt benannt: Produktfoto, dann Kulisse oder Ausgangsbild. */
  images: Buffer[];
  prompt: string;
  aspectRatio: AspectRatio;
};
export type ReviewInput = { photo: Buffer; result: Buffer; wishes: string[]; locale: Locale };

export type ImageModel = {
  name: string;
  /** Liefert nur Platzhalter, die Oberfläche weist darauf hin. */
  demo?: boolean;
  /** Kosten pro Bild inklusive Kontrolle. */
  costPerImageUsd: number;
  generate(input: GenerateInput): Promise<Buffer>;
  /** Vergleicht das Ergebnis mit dem Foto. Ohne diese Methode entfällt die Kontrolle. */
  review?(input: ReviewInput): Promise<Review>;
};

/** Platzhalter für die Entwicklung der Oberfläche. Ruft kein Bildmodell auf und kostet nichts. */
export function demoModel(options: { delayMs?: number } = {}): ImageModel {
  let count = 0;
  return {
    name: "demo",
    demo: true,
    costPerImageUsd: 0,
    async generate({ images, aspectRatio }) {
      const number = ++count;
      await new Promise((done) => setTimeout(done, options.delayMs ?? 1500));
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
