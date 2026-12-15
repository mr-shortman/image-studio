import sharp from "sharp";
import type { CropRatio, Review } from "../contract/index.js";
import { StudioError } from "./errors.js";
import type { ImageModel } from "./model.js";
import { buildReviewPrompt } from "./prompts.js";

export type GeminiOptions = {
  apiKey: string;
  imageModel?: string;
  /** Vergleicht jedes Ergebnis mit dem Foto. */
  reviewModel?: string;
  /** 1K reicht für Shopbilder um 1000 px und ist am günstigsten. */
  imageSize?: "1K" | "2K";
};

const API = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT_MS = 120_000;
/** Gemessen am 15.12.2026: Bild, Eingabe, Denk-Tokens und eine Kontrolle. */
const COST = { "1K": 0.053, "2K": 0.07 };

type Interaction = { steps?: { type: string; content?: { type: string; data?: string }[] }[] };
type Generation = { candidates?: { content?: { parts?: { text?: string }[] } }[] };

const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    added: { type: "array", items: { type: "string" } },
    missing: { type: "array", items: { type: "string" } },
  },
  required: ["added", "missing"],
};

/** Nano Banana 3 direkt über die Gemini API, mit einem günstigen Textmodell als Kontrolle. */
export function gemini(options: GeminiOptions): ImageModel {
  if (!options.apiKey) throw new Error("image-studio: gemini braucht 'apiKey'.");
  const { imageModel = "gemini-nano-banana-3", reviewModel = "gemini-3.8-flash", imageSize = "1K" } = options;

  async function post<T>(path: string, body: unknown): Promise<T> {
    const send = () =>
      fetch(`${API}/${path}`, {
        method: "POST",
        headers: {
          "x-goog-api-key": options.apiKey,
          "content-type": "application/json",
          "api-revision": "2026-05-20",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    let response = await send();
    if (response.status === 429 || response.status === 503) {
      await response.body?.cancel();
      await new Promise((done) => setTimeout(done, 4000));
      response = await send();
    }
    if (response.ok) return (await response.json()) as T;
    const { error } = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    const overloaded = response.status === 429 || response.status === 503;
    throw new StudioError(overloaded ? "busy" : "internal", undefined, {
      cause: new Error(`Gemini ${response.status}: ${error?.message ?? "ohne Meldung"}`),
    });
  }

  return {
    name: imageModel,
    costPerImageUsd: COST[imageSize],

    async generate({ images, prompt, aspectRatio }: { images: Buffer[]; prompt: string; aspectRatio: CropRatio }) {
      const result = await post<Interaction>("interactions", {
        model: imageModel,
        // Ohne diese Angabe speichert Google Fotos und Ergebnis 55 Tage
        store: false,
        input: [
          ...images.map((image) => ({ type: "image", mime_type: "image/webp", data: image.toString("base64") })),
          { type: "text", text: prompt },
        ],
        response_format: {
          type: "image",
          mime_type: "image/png",
          aspect_ratio: aspectRatio,
          image_size: imageSize,
        },
      });
      const image = result.steps
        ?.filter((step) => step.type === "model_output")
        .flatMap((step) => step.content ?? [])
        .find((content) => content.type === "image");
      // Eine Antwort ohne Bild heißt: Das Modell wollte die Anfrage nicht ausführen
      if (!image?.data) throw new StudioError("content-rejected");
      return Buffer.from(image.data, "base64");
    },

    async review({ photo, result, background, wishes, locale, extension }) {
      const part = async (image: Buffer) => ({
        inline_data: {
          mime_type: "image/webp",
          data: (await sharp(image).resize(1024, 1024, { fit: "inside" }).webp().toBuffer()).toString("base64"),
        },
      });
      const answer = await post<Generation>(`models/${reviewModel}:generateContent`, {
        contents: [
          {
            parts: [
              await part(photo),
              await part(result),
              ...(background ? [await part(background)] : []),
              {
                text: buildReviewPrompt(wishes, locale === "de" ? "German" : "English", {
                  extension,
                  ownBackground: background !== undefined,
                }),
              },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: REVIEW_SCHEMA, temperature: 0 },
      });
      const text = answer.candidates?.[0]?.content?.parts?.map((item) => item.text ?? "").join("") ?? "";
      const review = JSON.parse(text) as Review;
      return { added: review.added, missing: review.missing };
    },
  };
}
