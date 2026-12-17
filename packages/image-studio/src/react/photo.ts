import { ApiError } from "./api.js";

/** Diese Formate nimmt der Server an. */
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
/** Das Bildmodell bekommt höchstens 1536 px. Mehr als etwas Reserve kostet nur Zeit beim Hochladen. */
const MAX_EDGE = 2048;
const MIN_EDGE = 256;

/**
 * Rechnet ein Bild vor dem Hochladen im Browser um. Ein Handyfoto hat mehrere MB, das Studio braucht davon einen
 * Bruchteil. Dabei fallen auch die Metadaten samt Aufnahmeort weg, und Formate wie HEIC oder AVIF gehen, sofern der
 * Browser sie lesen kann. Klappt das Umrechnen nicht, geht die Datei unverändert an den Server.
 */
export async function preparePhoto(file: File): Promise<Blob> {
  const image = await decode(file);
  try {
    if (image && Math.min(image.width, image.height) < MIN_EDGE) throw new ApiError("image-too-small");
    const converted = image && (await toJpeg(image));
    if (converted) return converted;
    if (!ACCEPTED.includes(file.type)) throw new ApiError("unsupported-image");
    return file;
  } finally {
    // Ein entpacktes Handyfoto belegt rund 50 MB
    image?.close();
  }
}

async function decode(file: Blob): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== "function") return null;
  // Auch zu wenig Speicher für ein sehr großes Foto endet hier
  return createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
}

async function toJpeg(image: ImageBitmap): Promise<Blob | null> {
  if (!canReadCanvas()) return null;
  const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return null;
  // JPEG kennt keine Transparenz, sie kommt wie auf dem Server auf Weiß
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
}

/** Manche Browser liefern zum Schutz vor Wiedererkennung ein leeres oder verrauschtes Bild zurück. */
function canReadCanvas(): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return false;
  const color = [20, 120, 220];
  context.fillStyle = `rgb(${color.join()})`;
  context.fillRect(0, 0, 1, 1);
  const pixel = context.getImageData(0, 0, 1, 1).data;
  return color.every((value, i) => Math.abs(pixel[i]! - value) <= 4);
}
