/** Gemeinsamer Vertrag zwischen Komponente und Server. Keine Laufzeit-Abhängigkeiten. */
export const CONTRACT_VERSION = 7;

export const ASPECT_RATIOS = ["1:1", "4:5", "3:4", "16:9"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
/** Zuschnitt-Formate: die Formate aus Schritt 1 plus drei weitere, nur für den Zuschnitt. */
export const CROP_RATIOS = [...ASPECT_RATIOS, "4:3", "3:2", "9:16"] as const;
export type CropRatio = (typeof CROP_RATIOS)[number];
export const LOCALES = ["de", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** proposal: erster Vorschlag. refine: ein Bild gezielt ändern. variants: weitere Bilder zum freigegebenen. crop: ein Bild zuschneiden, ggf. mit ergänztem Rand. */
export const TASKS = ["proposal", "refine", "variants", "crop"] as const;
export type Task = (typeof TASKS)[number];

/**
 * Ausschnitt in Anteilen des Ausgangsbildes. { x: 0, y: 0, width: 1, height: 1 } ist das ganze Bild.
 * Werte unter 0 oder über 1 bedeuten fehlende Fläche, die das Modell ergänzt.
 */
export type CropFrame = { x: number; y: number; width: number; height: number };

/** Vorschaugrößen, die der Server als WebP ausliefert: Miniatur, Kachel und großes Bild. */
export const PREVIEW_WIDTHS = [160, 480, 1200] as const;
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

/** Steht als lookId für den eigenen Hintergrund des Nutzers. Das Bild dazu nennt backgroundAssetId. */
export const OWN_LOOK = "own";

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
  /** Der eigene Hintergrund, nur für "proposal" mit OWN_LOOK. Spätere Aufgaben übernehmen ihn vom Ausgangsbild. */
  backgroundAssetId?: string;
  aspectRatio: CropRatio;
  locale: Locale;
  /** Das Produktfoto. Ohne Foto entsteht ein Symbolbild nach Beschreibung. */
  photoAssetId?: string;
  /** Das Bild, von dem "refine", "variants" und "crop" ausgehen. */
  baseAssetId?: string;
  /** Ein Bild je Eintrag: Wunsch, Änderung oder Beschreibung der Variante. Darf leer sein. */
  texts: string[];
  /** Nur für task "crop": der Ausschnitt. Ob ergänzt wird, entscheidet der Server anhand des Rahmens. */
  crop?: CropFrame;
  /** Der Durchlauf, zu dem die Bilder gehören. Der Server trägt fertige Bilder dort selbst ein. */
  sessionId?: string;
};

/** wishes: besondere Wünsche zum hochgeladenen Foto. variants: weitere Aufnahmen zu einem fertigen Bild. */
export const IDEA_KINDS = ["wishes", "variants"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

/** Bittet um Ideen, die zu einem Bild passen. */
export type IdeasRequest = { kind: IdeaKind; assetId: string; locale: Locale };
/** Leer, wenn der Server keine Ideen liefern kann. Dann gelten die festen aus den Texten. */
export type IdeasResponse = { ideas: string[] };

/** Was die automatische Kontrolle gegenüber dem Foto bemängelt. */
export type Review = { added: string[]; missing: string[] };

export type Recipe = {
  task: Task;
  look: { id: string; version: number };
  /** Nur bei look.id OWN_LOOK: der eigene Hintergrund des Nutzers. */
  backgroundAssetId?: string;
  aspectRatio: CropRatio;
  model: string;
  /** Alle Wünsche des Nutzers, die zu diesem Bild geführt haben. */
  texts: string[];
  photoAssetId?: string;
  baseAssetId?: string;
  /** Nur bei task "crop": der verwendete Rahmen und ob das Modell den Rand ergänzt hat. */
  crop?: CropFrame & { extended: boolean };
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

/** "cropping": reiner Zuschnitt ohne Modellaufruf. */
export const VARIANT_STEPS = ["generating", "checking", "correcting", "cropping"] as const;
export type VariantStep = (typeof VARIANT_STEPS)[number];
export type Variant = {
  index: number;
  text: string;
  status: "running" | "done" | "failed";
  step?: VariantStep;
  /** Das Bild, das gerade geprüft oder korrigiert wird. Es lässt sich schon zeigen, kann aber noch ersetzt werden. */
  previewAssetId?: string;
  error?: ErrorCode;
  result?: StudioResult;
};
export type ImagesJob = { id: string; status: "running" | "done" | "failed"; variants: Variant[] };
export * from "./ratio.js";
export * from "./session.js";
