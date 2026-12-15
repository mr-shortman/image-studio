import { useState } from "react";
import {
  ASPECT_RATIOS,
  type AspectRatio,
  type Locale,
  type PreviewWidth,
  type Review,
  type StudioConfig,
  type StudioResult,
} from "../contract/index.js";
import type { StudioErrorCode } from "./api.js";
import { mergeText, override, strings, type StudioText, type Strings } from "./strings.js";
import { useWizard, type Shot, type Step, type WizardState } from "./useWizard.js";

export type StudioFeatures = {
  /** Symbolbilder nur nach Beschreibung erlauben. */
  withoutPhoto: boolean;
  /** Feld für einen besonderen Wunsch in Schritt 1. */
  wish: boolean;
  /** Schritt 3. Ohne ihn wird das Bild aus Schritt 2 direkt übernommen. */
  variants: boolean;
};

export type StudioOptions = {
  /** Adresse des Server-Handlers, z. B. "/api/image-studio". */
  endpoint: string;
  locale?: Locale;
  /** Die id trennt begonnene Sitzungen verschiedener Produkte. */
  product?: { id?: string };
  defaultLook?: string;
  /** Angebotene Formate, das erste ist vorausgewählt. Bei nur einem entfällt die Auswahl. */
  aspectRatios?: readonly AspectRatio[];
  /** Teile des Ablaufs abschalten. Standard: alles an. */
  features?: Partial<StudioFeatures>;
  /** Einzelne Texte ersetzen, z. B. für die Anrede oder eine weitere Sprache. */
  text?: StudioText;
  /** Der Nutzer übernimmt ein oder mehrere Bilder. Ein zurückgegebenes Promise hält den Button im Ladezustand. */
  onSelect: (results: StudioResult[]) => void | Promise<void>;
  onError?: (error: { code: StudioErrorCode }) => void;
};

export type StudioStep = { step: Step; label: string; status: "done" | "current" | "open"; reachable: boolean };

export type Studio = {
  text: Strings;
  locale: Locale;
  features: StudioFeatures;
  aspectRatios: readonly AspectRatio[];
  /** Stimmungen und Grenzen vom Server. null, solange sie laden oder wenn loadError gesetzt ist. */
  config: StudioConfig | null;
  loadError: StudioErrorCode | null;
  reload: () => void;

  /** Nur lesen. Geändert wird der Zustand über die Aktionen. */
  state: Readonly<WizardState>;
  steps: StudioStep[];
  /** Wechselt den Schritt, sofern er schon erreichbar ist. */
  goTo: (step: Step) => void;
  /** Fehler der letzten Aktion. */
  error: StudioErrorCode | null;
  clearError: () => void;
  /** Ein Auftrag wird gerade abgeschickt. */
  submitting: boolean;

  /** Schritt 1: Läuft gerade ein Upload, steht hier die lokale Vorschau. */
  upload: { previewUrl: string } | null;
  choosePhoto: (file: File) => Promise<void>;
  update: (change: Partial<Pick<WizardState, "lookId" | "aspectRatio" | "text" | "withoutPhoto">>) => void;
  propose: () => Promise<boolean>;

  /** Schritt 2: die angezeigte Version. */
  current: Shot | undefined;
  showVersion: (id: string) => void;
  refine: (change: string) => Promise<boolean>;
  retryVersion: () => Promise<void>;
  /** Befund der Kontrolle als Satz und als Auftrag, ihn zu beheben. */
  describeReview: (review: Review) => string;
  fixReview: (review: Review) => Promise<boolean>;
  /** Gibt die angezeigte Version frei und geht zu den Varianten. */
  approve: () => void;

  /** Schritt 3: das freigegebene Bild, geplante und entstandene Varianten stehen in state.shots. */
  approved: StudioResult | undefined;
  maxVariants: number;
  addShot: (text: string) => string;
  editShot: (id: string, text: string) => void;
  removeShot: (id: string) => void;
  createShots: (shots: Shot[]) => Promise<boolean>;
  /** Alle fertigen Bilder und die davon ausgewählten. */
  results: StudioResult[];
  chosen: StudioResult[];
  toggle: (assetId: string) => void;

  /** Übergibt Bilder an onSelect, ohne Angabe die ausgewählten. */
  finish: (results?: StudioResult[]) => Promise<void>;
  finishing: boolean;
  /** Anzahl der zuletzt übernommenen Bilder, 0 während der Arbeit. */
  finished: number;
  backToImages: () => void;
  reset: () => void;

  lookUrl: (lookId: string) => string;
  previewUrl: (assetId: string, width: PreviewWidth) => string;
  /** Formatierte Kosten für n Bilder oder nichts, wenn der Server sie nicht zeigt. */
  cost: (images: number) => string | undefined;
};

/** Das ganze Studio ohne Oberfläche, für Apps, die alles selbst zeichnen. */
export function useImageStudio(options: StudioOptions): Studio {
  const { locale = "de", onSelect } = options;
  const text = mergeText(strings[locale], options.text);
  const features = override<StudioFeatures>({ withoutPhoto: true, wish: true, variants: true }, options.features);
  const aspectRatios = options.aspectRatios?.length ? options.aspectRatios : ASPECT_RATIOS;

  const { api, patch, reset, ...wizard } = useWizard({
    endpoint: options.endpoint,
    locale,
    productId: options.product?.id,
    defaultLook: options.defaultLook,
    aspectRatios,
    ideas: text.variantIdeas,
    onError: options.onError,
  });
  const { config } = wizard;
  const [finishing, setFinishing] = useState(false);
  const [finished, setFinished] = useState(0);

  // Eine gespeicherte Sitzung kann aus der Zeit vor einer Abschaltung stammen
  const state: WizardState = {
    ...wizard.state,
    step: features.variants || wizard.state.step < 3 ? wizard.state.step : 2,
    withoutPhoto: features.withoutPhoto && wizard.state.withoutPhoto,
  };
  const chosen = wizard.results.filter((result) => state.selected.includes(result.assetId));
  const reachable = (target: Step) =>
    target === 1 ||
    (target === 2 && state.versions.length > 0) ||
    (target === 3 && features.variants && wizard.approved !== undefined);

  return {
    ...wizard,
    text,
    locale,
    features,
    aspectRatios,
    state,
    chosen,
    steps: text.steps.slice(0, features.variants ? 3 : 2).map((label, i) => {
      const step = (i + 1) as Step;
      const status = step === state.step ? "current" : step < state.step ? "done" : "open";
      return { step, label, status, reachable: reachable(step) };
    }),
    goTo: (step) => {
      if (!reachable(step)) return;
      wizard.clearError();
      patch({ step });
    },
    update: patch,
    showVersion: (currentId) => patch({ currentId }),
    describeReview: ({ added, missing }) =>
      [
        added.length ? text.reviewAdded(added.join(", ")) : "",
        missing.length ? text.reviewMissing(missing.join(", ")) : "",
      ]
        .filter(Boolean)
        .join("; "),
    fixReview: ({ added, missing }) =>
      wizard.refine(
        [added.length ? text.fixAdded(added.join(", ")) : "", missing.length ? text.fixMissing(missing.join(", ")) : ""]
          .join(" ")
          .trim(),
      ),
    finish: async (results = chosen) => {
      if (results.length === 0) return;
      setFinishing(true);
      try {
        await onSelect(results.map((result) => ({ ...result, url: api.absolute(result.url) })));
        setFinished(results.length);
      } catch {
        // Der Host meldet seinen Fehler selbst. Die Auswahl bleibt stehen.
      } finally {
        setFinishing(false);
      }
    },
    finishing,
    finished,
    backToImages: () => setFinished(0),
    reset: () => {
      reset();
      setFinished(0);
    },
    lookUrl: api.lookUrl,
    previewUrl: api.previewUrl,
    cost: (images) =>
      config?.costPerImageUsd === undefined || images === 0
        ? undefined
        : text.cost(
            new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
              config.costPerImageUsd * images,
            ),
          ),
  };
}
