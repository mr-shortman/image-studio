/** Gemeinsamer Vertrag zwischen Komponente und Server. Keine Laufzeit-Abhängigkeiten. */
export const CONTRACT_VERSION = 3;

export const ASPECT_RATIOS = ["1:1", "4:5", "3:4", "16:9"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
export const LOCALES = ["de", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** proposal: erster Vorschlag. refine: ein Bild gezielt ändern. variants: weitere Bilder zum freigegebenen. */
export const TASKS = ["proposal", "refine", "variants"] as const;
export type Task = (typeof TASKS)[number];

/** Vorschaugrößen, die der Server als WebP ausliefert. */
export const PREVIEW_WIDTHS = [480, 1200] as const;
export type PreviewWidth = (typeof PREVIEW_WIDTHS)[number];

export type Look = {
  id: string;
  /** Jede Änderung am Look erhöht die Version. */
  version: number;
  label: Record<Locale, string>;
  /** Bild der leeren Kulisse. Gibt dem Bildmodell Wand, Fläche und Licht vor und dient als Vorschau. */
  setImage: Uint8Array;
};
export type PublicLook = Omit<Look, "setImage">;

export type StudioConfig = {
  contractVersion: number;
  looks: PublicLook[];
  limits: { maxVariants: number; maxUploadBytes: number; maxTextLength: number };
  /** Es ist kein Bildmodell verbunden, Ergebnisse sind Platzhalter. */
  demo: boolean;
  /**
   * Wo die Durchläufe liegen: in der Datenbank des Hosts oder nur in diesem Browser.
   * scope trennt im Browser die Durchläufe verschiedener Mandanten.
   */
  sessions: { storage: "database" | "browser"; scope: string };
  /** Geschätzte Kosten pro Bild in USD, falls der Host sie anzeigen möchte. */
  costPerImageUsd?: number;
};

export type UploadRequest = { contentType: string; size: number };
export type UploadTicket = {
  assetId: string;
  upload: { url: string; method: "PUT"; headers: Record<string, string> };
};

export const ERROR_CODES = [
  "unauthorized",
  "not-found",
  "invalid-request",
  "unsupported-image",
  "image-too-large",
  "image-too-small",
  "busy",
  "budget-exceeded",
  "content-rejected",
  "timeout",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type ImagesRequest = {
  /** Gleicher Schlüssel, gleicher Job: ein Doppelklick kostet nicht doppelt. */
  idempotencyKey: string;
  task: Task;
  lookId: string;
  aspectRatio: AspectRatio;
  locale: Locale;
  /** Das Produktfoto. Ohne Foto entsteht ein Symbolbild nach Beschreibung. */
  photoAssetId?: string;
  /** Das Bild, von dem "refine" und "variants" ausgehen. */
  baseAssetId?: string;
  /** Ein Bild je Eintrag: Wunsch, Änderung oder Beschreibung der Variante. Darf leer sein. */
  texts: string[];
  /** Der Durchlauf, zu dem die Bilder gehören. Der Server trägt fertige Bilder dort selbst ein. */
  sessionId?: string;
};

/** Was die automatische Kontrolle gegenüber dem Foto bemängelt. */
export type Review = { added: string[]; missing: string[] };

export type Recipe = {
  task: Task;
  look: { id: string; version: number };
  aspectRatio: AspectRatio;
  model: string;
  /** Alle Wünsche des Nutzers, die zu diesem Bild geführt haben. */
  texts: string[];
  photoAssetId?: string;
  baseAssetId?: string;
};

export type StudioResult = {
  assetId: string;
  /** Kann zeitlich begrenzt sein. Der Host sollte die Datei in den eigenen Speicher kopieren. */
  url: string;
  width: number;
  height: number;
  mimeType: "image/png";
  /** "ai-product": nach Foto neu gezeichnet. "ai-full": Symbolbild ohne echtes Produkt. */
  origin: "ai-product" | "ai-full" | "placeholder";
  /** Nur gesetzt, wenn die Kontrolle auch nach der Korrektur noch etwas bemängelt. */
  review?: Review;
  recipe: Recipe;
};

export const VARIANT_STEPS = ["generating", "checking", "correcting"] as const;
export type VariantStep = (typeof VARIANT_STEPS)[number];
export type Variant = {
  index: number;
  text: string;
  status: "running" | "done" | "failed";
  step?: VariantStep;
  error?: ErrorCode;
  result?: StudioResult;
};
export type ImagesJob = { id: string; status: "running" | "done" | "failed"; variants: Variant[] };
export * from "./ratio.js";
export * from "./session.js";
