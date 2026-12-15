import sharp from "sharp";
import type { Review } from "../contract/index.js";
import { StudioError } from "./errors.js";
import type { GenerateInput, ImageModel } from "./model.js";
import { buildReviewPrompt } from "./prompts.js";

export type GeminiOptions = {
  /** Als Funktion wird der Schlüssel erst beim ersten Aufruf gebraucht, z. B. wenn nur der Worker ihn kennt. */
  apiKey: string | (() => string);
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

type Interaction = {
  steps?: { type: string; content?: { type: string; data?: string }[] }[];
  usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
};
type Generation = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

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

  const apiKey = options.apiKey;
  const readKey = typeof apiKey === "function" ? apiKey : () => apiKey;

  async function post<T>(path: string, body: unknown): Promise<T> {
    const key = readKey();
    const send = () =>
      fetch(`${API}/${path}`, {
        method: "POST",
        headers: {
          "x-goog-api-key": key,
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

    async generate({ images, prompt, aspectRatio, onTokens }: GenerateInput) {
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
      const { total_input_tokens = 0, total_output_tokens = 0, total_thought_tokens = 0 } = result.usage ?? {};
      onTokens?.({ input: total_input_tokens, output: total_output_tokens + total_thought_tokens });
      const image = result.steps
        ?.filter((step) => step.type === "model_output")
        .flatMap((step) => step.content ?? [])
        .find((content) => content.type === "image");
      // Eine Antwort ohne Bild heißt: Das Modell wollte die Anfrage nicht ausführen
      if (!image?.data) throw new StudioError("content-rejected");
      return Buffer.from(image.data, "base64");
    },

    async review({ photo, result, wishes, locale, extension, onTokens }) {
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
              { text: buildReviewPrompt(wishes, locale === "de" ? "German" : "English", extension) },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: REVIEW_SCHEMA, temperature: 0 },
      });
      const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = answer.usageMetadata ?? {};
      onTokens?.({ input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount });
      const text = answer.candidates?.[0]?.content?.parts?.map((item) => item.text ?? "").join("") ?? "";
      const review = JSON.parse(text) as Review;
      return { added: review.added, missing: review.missing };
    },
  };
}
