import sharp, { type Metadata } from "sharp";
import { StudioError } from "./errors.js";

const MAX_PIXELS = 50_000_000;
const MIN_EDGE = 256;
/** Größer bringt dem Bildmodell nichts, kostet aber Übertragungszeit. */
const MODEL_EDGE = 1536;

/** Prüft beim Hochladen, ob die Datei wirklich ein brauchbares Bild ist. */
export async function checkImage(bytes: Uint8Array): Promise<void> {
  let metadata: Metadata;
  try {
    metadata = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch (error) {
    const tooLarge = error instanceof Error && error.message.includes("pixel limit");
    throw new StudioError(tooLarge ? "image-too-large" : "unsupported-image");
  }
  if (!["jpeg", "png", "webp"].includes(metadata.format)) throw new StudioError("unsupported-image");
  if (Math.min(metadata.width, metadata.height) < MIN_EDGE) throw new StudioError("image-too-small");
}

/** Dreht nach EXIF, entfernt Metadaten inkl. GPS und verkleinert für das Bildmodell. */
export async function forModel(bytes: Uint8Array): Promise<Buffer> {
  await checkImage(bytes);
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(MODEL_EDGE, MODEL_EDGE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .webp({ quality: 92 })
    .toBuffer();
}

/** Leichte Vorschau für die Oberfläche, rund ein Zwanzigstel der Originalgröße. */
export function preview(bytes: Uint8Array, width: number): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(width, undefined, { withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer();
}
