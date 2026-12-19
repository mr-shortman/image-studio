import sharp from "sharp";
import type { Locale, Review } from "../contract/index.js";
import { StudioError } from "./errors.js";
import type { GenerateInput, ImageModel, ProductBox, TokenUsage } from "./model.js";
import { buildIdeasPrompt, buildReviewPrompt, buildWishesPrompt } from "./prompts.js";

export type GeminiOptions = {
  /** Als Funktion wird der Schlüssel erst beim ersten Aufruf gebraucht, z. B. wenn nur der Worker ihn kennt. */
  apiKey: string | (() => string);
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
/** Überlastung und kurze Störungen bei Google. Solche Anfragen werden nicht berechnet, ein neuer Versuch lohnt sich. */
const TRANSIENT = [429, 500, 502, 503, 504];
const RETRY_MS = [2_000, 8_000];
/** Gemessen am 15.12.2026: Bild, Eingabe, Denk-Tokens und eine Kontrolle. */
const COST = { "1K": 0.053, "2K": 0.07 };

const COST_IDEAS = 0.001;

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
/** Mit Rahmen um das Produkt, in der Form, in der Gemini Rahmen gelernt hat: [ymin, xmin, ymax, xmax] von 0 bis 1000. */
const LOCATE_SCHEMA = {
  ...REVIEW_SCHEMA,
  properties: { ...REVIEW_SCHEMA.properties, box_2d: { type: "array", items: { type: "integer" }, minItems: 4, maxItems: 4 } },
};

/** Ein unbrauchbarer Rahmen zählt wie keiner: Dann bleibt der Ausschnitt ungeprüft. */
function toBox(box: unknown): ProductBox | undefined {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((value) => typeof value === "number")) return undefined;
  const [top, left, bottom, right] = (box as number[]).map((value) => Math.min(1, Math.max(0, value / 1000)));
  return top! < bottom! && left! < right! ? { top: top!, left: left!, bottom: bottom!, right: right! } : undefined;
}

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

type ErrorBody = { error?: { message?: string } } | null;

/** Manche Fehler, z. B. ein ungültiger Schlüssel, kommen von der Interactions API als Liste. */
function errorMessage(body: ErrorBody | ErrorBody[]): string | undefined {
  return (Array.isArray(body) ? body[0] : body)?.error?.message;
}

/** Nano Banana 3 direkt über die Gemini API, mit einem günstigen Textmodell als Kontrolle. */
export function gemini(options: GeminiOptions): ImageModel {
  if (!options.apiKey) throw new Error("image-studio: gemini braucht 'apiKey'.");
  const {
    imageModel = "gemini-nano-banana-3",
    reviewModel = "gemini-3.8-flash",
    ideasModel = "gemini-3.5-flash-lite",
    imageSize = "1K",
  } = options;

  const apiKey = options.apiKey;
  const readKey = typeof apiKey === "function" ? apiKey : () => apiKey;

  /** Schickt die Anfrage, bei Überlastung und Störungen mit etwas Abstand noch zweimal. */
  async function send(path: string, body: string): Promise<Response> {
    const key = readKey();
    const request = () =>
      fetch(`${API}/${path}`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "content-type": "application/json", "api-revision": "2026-05-20" },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    for (const wait of RETRY_MS) {
      // Reißt die Verbindung ab, wirft fetch einen TypeError
      const response = await request().catch((error: unknown) => {
        if (error instanceof TypeError) return null;
        throw error;
      });
      if (response && !TRANSIENT.includes(response.status)) return response;
      await response?.body?.cancel();
      // Mit Streuung, sonst fragen mehrere Varianten im selben Moment wieder an
      await new Promise((done) => setTimeout(done, wait * (1 + Math.random() / 2)));
    }
    return request();
  }

  async function post<T>(path: string, body: unknown): Promise<T> {
    const response = await send(path, JSON.stringify(body));
    if (response.ok) return (await response.json()) as T;
    const message = errorMessage(await response.json().catch(() => null));
    const overloaded = response.status === 429 || response.status === 503;
    throw new StudioError(overloaded ? "busy" : "internal", undefined, {
      cause: new Error(`Gemini ${response.status}: ${message ?? "ohne Meldung"}`),
    });
  }

  const imagePart = async (image: Buffer) => ({
    inline_data: {
      mime_type: "image/webp",
      data: (await sharp(image).resize(1024, 1024, { fit: "inside" }).webp().toBuffer()).toString("base64"),
    },
  });

  /** Fragt ein Textmodell und liest seine Antwort als JSON. */
  async function ask<T>(
    name: string,
    parts: unknown[],
    responseSchema: unknown,
    temperature: number,
    onTokens?: (tokens: TokenUsage) => void,
  ): Promise<T> {
    const answer = await post<Generation>(`models/${name}:generateContent`, {
      contents: [{ parts }],
      generationConfig: { responseMimeType: "application/json", responseSchema, temperature },
    });
    const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = answer.usageMetadata ?? {};
    onTokens?.({ input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount });
    return JSON.parse(answer.candidates?.[0]?.content?.parts?.map((item) => item.text ?? "").join("") ?? "") as T;
  }

  return {
    name: imageModel,
    costPerImageUsd: COST[imageSize],
    costPerIdeasUsd: COST_IDEAS,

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

    async review({ photo, result, background, wishes, locale, extension, locate, onTokens }) {
      const images = [photo, result, ...(background ? [background] : [])];
      const prompt = buildReviewPrompt(wishes, LANGUAGES[locale], {
        extension,
        ownBackground: background !== undefined,
        locate,
      });
      const parts = [...(await Promise.all(images.map(imagePart))), { text: prompt }];
      const schema = locate ? LOCATE_SCHEMA : REVIEW_SCHEMA;
      const { added, missing, box_2d } = await ask<Review & { box_2d?: unknown }>(reviewModel, parts, schema, 0, onTokens);
      const box = locate ? toBox(box_2d) : undefined;
      return { added, missing, ...(box ? { box } : {}) };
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
