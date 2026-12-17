import {
  ASPECT_RATIOS,
  type AspectRatio,
  type CropFrame,
  type CropRatio,
  type Locale,
  type PreviewWidth,
  type Review,
  type SessionState,
  type Shot,
  type Step,
  type StudioConfig,
  type StudioResult,
} from "../contract/index.js";
import type { StudioClient, StudioErrorCode } from "./api.js";
import type { SessionList } from "./session-store.js";
import { mergeText, override, strings, type StudioText, type Strings } from "./strings.js";
import { useSessions } from "./useSessions.js";
import { useWizard } from "./useWizard.js";

export type StudioFeatures = {
  /** Symbolbilder nur nach Beschreibung erlauben. */
  withoutPhoto: boolean;
  /** Feld für einen besonderen Wunsch in Schritt 1. */
  wish: boolean;
  /** Eigenes Bild als Hintergrund hochladen, zusätzlich zu den Stimmungen des Servers. */
  ownBackground: boolean;
  /** Schritt 3. Ohne ihn wird das Bild aus Schritt 2 direkt übernommen. */
  variants: boolean;
};

export type StudioOptions = {
  /**
   * Adresse des Server-Handlers, z. B. "/api/image-studio", oder ein eigener Client, z. B. für tRPC.
   * Den Client außerhalb des Renderns oder mit useMemo anlegen, ein neues Objekt lädt das Studio neu.
   */
  endpoint: string | StudioClient;
  locale?: Locale;
  /** Die Liste der Durchläufe zeigt nur solche mit derselben id. */
  product?: { id?: string };
  defaultLook?: string;
  /** Angebotene Formate, das erste ist vorausgewählt. Bei nur einem entfällt die Auswahl. */
  aspectRatios?: readonly AspectRatio[];
  /** So viele Bilder kann der Host noch aufnehmen. Sind mehr ausgewählt, lassen sie sich nicht übernehmen. */
  maxImages?: number;
  /** Teile des Ablaufs abschalten. Standard: alles an. */
  features?: Partial<StudioFeatures>;
  /** Seitenleiste mit allen Durchläufen. false blendet sie aus, es geht dann mit dem letzten Durchlauf weiter. */
  sidebar?: boolean;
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

  /** Alle Durchläufe und welcher offen ist. Alles Weitere hier unten gehört zum offenen. null, solange sie laden. */
  sessions: SessionList | null;
  sidebar: boolean;
  openSession: (id: string) => void;
  archiveSession: (id: string, archived: boolean) => void;
  /** Lädt ältere Durchläufe nach, das Archiv auch beim ersten Öffnen. */
  loadMoreSessions: (archived: boolean) => Promise<void>;

  /** Nur lesen. Geändert wird der Zustand über die Aktionen. */
  state: Readonly<SessionState>;
  steps: StudioStep[];
  /** Wechselt den Schritt, sofern er schon erreichbar ist. */
  goTo: (step: Step) => void;
  /** Fehler der letzten Aktion. */
  error: StudioErrorCode | null;
  clearError: () => void;
  /** Ein Auftrag wird gerade abgeschickt. */
  submitting: boolean;

  /** Schritt 1: Läuft gerade ein Upload, stehen hier die lokale Vorschau und der übertragene Anteil (0 bis 1). */
  upload: { previewUrl: string; progress: number } | null;
  choosePhoto: (file: File) => Promise<void>;
  /** Dasselbe für den eigenen Hintergrund. Er ist sofort gewählt, state.lookId ist dann OWN_LOOK. */
  backgroundUpload: { previewUrl: string; progress: number } | null;
  chooseBackground: (file: File) => Promise<void>;
  update: (change: Partial<Pick<SessionState, "lookId" | "aspectRatio" | "text" | "withoutPhoto">>) => void;
  /** Vorschläge für den besonderen Wunsch, passend zum Foto. Leer, solange sie noch kommen oder es keine gibt. */
  wishIdeas: string[];
  /** Das Foto lädt noch hoch oder wird gerade angesehen, Vorschläge folgen. */
  findingWishes: boolean;
  /** Übernimmt einen Vorschlag zusätzlich zu dem, was schon im Wunsch steht. */
  addWish: (idea: string) => void;
  /** Geht auch, während Foto oder Hintergrund noch hochladen. */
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
  /** Ideen für Varianten, passend zum Bild. Leer, solange sie noch kommen. */
  ideas: string[];
  /** So viele Varianten werden gleich noch eingeplant, sobald die Ideen da sind. */
  pendingIdeas: number;
  addShot: (text: string) => string;
  editShot: (id: string, text: string) => void;
  removeShot: (id: string) => void;
  createShots: (shots: Shot[]) => Promise<boolean>;
  /** Lässt ein bemängeltes Bild korrigieren, als eigenes Bild in state.shots. Zuschnitte gehen nicht, nur ihr Ausgangsbild. */
  correctResult: (result: StudioResult) => Promise<boolean>;
  /** Wiederholt eine fehlgeschlagene Korrektur. */
  restartCorrection: (shot: Shot) => Promise<boolean>;
  /** Schneidet ein Bild zu, als eigenes Bild in state.shots. Ragt der Rahmen hinaus, ergänzt das Modell den Rand. */
  startCrop: (base: StudioResult, ratio: CropRatio, frame: CropFrame) => Promise<boolean>;
  /** Wiederholt einen fehlgeschlagenen Zuschnitt. */
  restartCrop: (shot: Shot) => Promise<boolean>;
  /** Alle fertigen Bilder und die davon ausgewählten. */
  results: StudioResult[];
  chosen: StudioResult[];
  /** Höchstens so viele nimmt der Host an, undefined heißt beliebig viele. */
  maxImages: number | undefined;
  toggle: (assetId: string) => void;

  /** Übergibt Bilder an onSelect, ohne Angabe die ausgewählten. */
  finish: (results?: StudioResult[]) => Promise<void>;
  finishing: boolean;
  /** Anzahl der zuletzt übernommenen Bilder, 0 während der Arbeit. */
  finished: number;
  backToImages: () => void;
  /** Beginnt einen neuen Durchlauf, der bisherige bleibt in der Liste. */
  reset: () => void;

  /** Bild einer Stimmung, mit OWN_LOOK das des eigenen Hintergrunds. */
  lookUrl: (lookId: string) => string;
  previewUrl: (assetId: string, width: PreviewWidth) => string;
  /** Formatierte Kosten für n Bilder oder nichts, wenn der Server sie nicht zeigt. */
  cost: (images: number) => string | undefined;
};

const withWish = (text: string, idea: string) => {
  const before = text.trim();
  if (!before) return idea;
  return /[.,;:!?]$/.test(before) ? `${before} ${idea}` : `${before}, ${idea}`;
};

/** Das ganze Studio ohne Oberfläche, für Apps, die alles selbst zeichnen. */
export function useImageStudio(options: StudioOptions): Studio {
  const { locale = "de", sidebar = true } = options;
  const text = mergeText(strings[locale], options.text);
  const features = override<StudioFeatures>(
    { withoutPhoto: true, wish: true, ownBackground: true, variants: true },
    options.features,
  );
  const aspectRatios = options.aspectRatios?.length ? options.aspectRatios : ASPECT_RATIOS;

  const { api, config, store, list, fail, loadError, reload } = useSessions({
    endpoint: options.endpoint,
    productId: options.product?.id,
    resumeLatest: !sidebar,
    aspectRatio: aspectRatios[0]!,
    onError: options.onError,
  });
  const { patch, finish, pending, correct, ...wizard } = useWizard({
    api,
    config,
    store,
    session: list ? store?.get(list.openId) : undefined,
    locale,
    defaultLook: options.defaultLook,
    ownBackground: features.ownBackground,
    aspectRatios,
    fixedIdeas: text.variantIdeas,
    // Wer eigene Ideen vorgibt, will genau diese
    matchIdeas: features.variants && options.text?.variantIdeas === undefined,
    fixedWishes: text.wishIdeas,
    matchWishes: features.wish && options.text?.wishIdeas === undefined,
    fail,
    onSelect: options.onSelect,
  });

  // Ein gespeicherter Durchlauf kann aus der Zeit vor einer Abschaltung stammen
  const state: SessionState = {
    ...wizard.state,
    step: features.variants || wizard.state.step < 3 ? wizard.state.step : 2,
    withoutPhoto: features.withoutPhoto && wizard.state.withoutPhoto,
  };
  const chosen = wizard.results.filter((result) => state.selected.includes(result.assetId));
  const fixOf = ({ added, missing }: Review) =>
    [added.length ? text.fixAdded(added.join(", ")) : "", missing.length ? text.fixMissing(missing.join(", ")) : ""]
      .filter(Boolean)
      .join(" ");
  const reachable = (target: Step) =>
    target === state.step ||
    (!pending &&
      (target === 1 ||
        (target === 2 && state.versions.length > 0) ||
        (target === 3 && features.variants && wizard.approved !== undefined)));

  return {
    ...wizard,
    text,
    locale,
    features,
    aspectRatios,
    config: config ?? null,
    loadError,
    reload,
    sessions: list,
    sidebar,
    openSession: (id) => store?.open(id),
    archiveSession: (id, archived) => store?.archive(id, archived),
    loadMoreSessions: async (archived) => store?.loadMore(archived),
    state,
    chosen,
    maxImages: options.maxImages,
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
    // Was schon im Wunsch steht oder nicht mehr hineinpasst, wird nicht angeboten
    wishIdeas: wizard.wishIdeas.filter(
      (idea) =>
        !state.text.includes(idea) && withWish(state.text, idea).length <= (config?.limits.maxTextLength ?? Infinity),
    ),
    addWish: (idea) => patch({ text: withWish(state.text, idea) }),
    showVersion: (currentId) => patch({ currentId }),
    describeReview: ({ added, missing }) =>
      [
        added.length ? text.reviewAdded(added.join(", ")) : "",
        missing.length ? text.reviewMissing(missing.join(", ")) : "",
      ]
        .filter(Boolean)
        .join("; "),
    fixReview: (review) => wizard.refine(fixOf(review)),
    correctResult: (result) => (result.review ? correct(result, fixOf(result.review)) : Promise.resolve(false)),
    finish: (results = chosen) => finish(results),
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
