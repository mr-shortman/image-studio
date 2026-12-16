import sharp from "sharp";
import type { CropRatio, Locale, Review } from "../contract/index.js";
import { StudioError } from "./errors.js";
import type { ImageModel } from "./model.js";
import { buildIdeasPrompt, buildReviewPrompt, buildWishesPrompt } from "./prompts.js";

export type GeminiOptions = {
  apiKey: string;
  imageModel?: string;
  /** Vergleicht jedes Ergebnis mit dem Foto. */
  reviewModel?: string;
  /** Schlägt passende Wünsche und Varianten vor. Dafür genügt ein kleines Modell. */
  ideasModel?: string;
  /** 1K reicht für Shopbilder um 1000 px und ist am günstigsten. */
  imageSize?: "1K" | "2K";
};

const API = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT_MS = 120_000;
/** Gemessen am 15.12.2026: Bild, Eingabe, Denk-Tokens und eine Kontrolle. */
const COST = { "1K": 0.053, "2K": 0.07 };

const COST_IDEAS = 0.001;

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

const IDEAS_SCHEMA = { type: "array", items: { type: "string" } };
/** Erst benennen, was zu sehen ist, dann wünschen. Sonst erfindet das kleine Modell Schleifen und Preisschilder. */
const WISHES_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: { seen: { type: "string" }, onProduct: { type: "boolean" }, wish: { type: "string" } },
    required: ["seen", "onProduct", "wish"],
    propertyOrdering: ["seen", "onProduct", "wish"],
  },
};
const LANGUAGES = { de: "German", en: "English" } as const satisfies Record<Locale, string>;

/** Nano Banana 3 direkt über die Gemini API, mit einem günstigen Textmodell als Kontrolle. */
export function gemini(options: GeminiOptions): ImageModel {
  if (!options.apiKey) throw new Error("image-studio: gemini braucht 'apiKey'.");
  const {
    imageModel = "gemini-nano-banana-3",
    reviewModel = "gemini-3.8-flash",
    ideasModel = "gemini-3.5-flash-lite",
    imageSize = "1K",
  } = options;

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

  const imagePart = async (image: Buffer) => ({
    inline_data: {
      mime_type: "image/webp",
      data: (await sharp(image).resize(1024, 1024, { fit: "inside" }).webp().toBuffer()).toString("base64"),
    },
  });

  /** Fragt ein Textmodell und liest seine Antwort als JSON. */
  async function ask<T>(name: string, parts: unknown[], responseSchema: unknown, temperature: number): Promise<T> {
    const answer = await post<Generation>(`models/${name}:generateContent`, {
      contents: [{ parts }],
      generationConfig: { responseMimeType: "application/json", responseSchema, temperature },
    });
    return JSON.parse(answer.candidates?.[0]?.content?.parts?.map((item) => item.text ?? "").join("") ?? "") as T;
  }

  return {
    name: imageModel,
    costPerImageUsd: COST[imageSize],
    costPerIdeasUsd: COST_IDEAS,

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
      const images = [photo, result, ...(background ? [background] : [])];
      const prompt = buildReviewPrompt(wishes, LANGUAGES[locale], {
        extension,
        ownBackground: background !== undefined,
      });
      const parts = [...(await Promise.all(images.map(imagePart))), { text: prompt }];
      const { added, missing } = await ask<Review>(reviewModel, parts, REVIEW_SCHEMA, 0);
      return { added, missing };
    },

    async ideas({ kind, image, wishes, count, locale }) {
      const part = await imagePart(image);
      if (kind === "wishes") {
        const prompt = buildWishesPrompt(count, LANGUAGES[locale]);
        const found = await ask<{ onProduct: boolean; wish: string }[]>(ideasModel, [part, { text: prompt }], WISHES_SCHEMA, 0.2);
        return found.filter(({ onProduct }) => onProduct).map(({ wish }) => wish);
      }
      const prompt = buildIdeasPrompt(wishes, count, LANGUAGES[locale]);
      return ask<string[]>(ideasModel, [part, { text: prompt }], IDEAS_SCHEMA, 0.7);
    },
  };
}
