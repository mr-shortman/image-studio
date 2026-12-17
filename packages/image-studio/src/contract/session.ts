import type { AspectRatio, CropFrame, CropRatio, ErrorCode, ImagesJob, StudioResult, Variant } from "./index.js";

export type Step = 1 | 2 | 3;

/** Bei Zuschnitten: Ausgangsbild, Format und Rahmen. Dialog und Wiederholung brauchen dieselben Angaben. */
export type ShotCrop = {
  baseAssetId: string;
  baseWidth: number;
  baseHeight: number;
  ratio: CropRatio;
  frame: CropFrame;
};

/** Ein Bild, das entsteht oder fertig ist. jobId fehlt, solange es nur geplant ist. */
export type Shot = {
  id: string;
  text: string;
  jobId?: string;
  index?: number;
  /** Das Bild, aus dem dieses durch eine Änderung oder Korrektur entstand. Vorschläge und Varianten haben keines. */
  baseAssetId?: string;
  variant?: Pick<Variant, "status" | "step" | "previewAssetId" | "error" | "result">;
  /** Nur bei Zuschnitten: das Bild, das zugeschnitten wurde. */
  crop?: ShotCrop;
};

/** Alles, was nötig ist, um einen Durchlauf des Wizards an derselben Stelle fortzusetzen. */
export type SessionState = {
  step: Step;
  photoAssetId?: string;
  withoutPhoto: boolean;
  lookId?: string;
  /** Der zuletzt hochgeladene eigene Hintergrund. Er gilt, solange lookId OWN_LOOK ist. */
  backgroundAssetId?: string;
  aspectRatio: AspectRatio;
  text: string;
  /** Vorschlag und alle Änderungen daran, die neueste zuletzt. */
  versions: Shot[];
  currentId?: string;
  /** Das Bild, zu dem die Varianten gehören. */
  approvedId?: string;
  shots: Shot[];
  /** Das Bild ist freigegeben, die Ideen für seine Varianten stehen aber noch aus. */
  awaitingIdeas?: boolean;
  selected: string[];
  /** Der Nutzer hat Bilder übernommen und seitdem keine neuen erstellt. */
  takenOver?: boolean;
};

/** Ein Durchlauf des Wizards. Zeiten in Millisekunden seit 1970. */
export type Session = {
  id: string;
  productId: string | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  state: SessionState;
};

export type SessionPage = {
  sessions: Session[];
  /** Marke für die nächste Seite oder null, wenn es keine älteren gibt. */
  next: string | null;
};
/** Ohne productId kommen die Durchläufe ohne Produkt. */
export type SessionsRequest = { productId?: string | null; archived?: boolean; after?: string };
export type SessionWrite = Omit<Session, "id" | "updatedAt">;

export const EMPTY_STATE: SessionState = {
  step: 1,
  withoutPhoto: false,
  aspectRatio: "1:1",
  text: "",
  versions: [],
  shots: [],
  selected: [],
};

export const isPlanned = (shot: Shot): boolean => !shot.jobId && !shot.variant;
export const isRunning = (shot: Shot): boolean => shot.variant?.status === "running";

/** Der Nutzer hat noch nichts getan, was sich aufzuheben lohnt. */
export const isEmpty = (state: SessionState): boolean =>
  !state.photoAssetId && !state.text.trim() && state.versions.length === 0;

export const currentVersion = (state: SessionState): Shot | undefined =>
  state.versions.find((shot) => shot.id === state.currentId) ?? state.versions.at(-1);

/** Das Bild, aus dem eine Version durch eine Änderung entstand. Ein Vorschlag hat keines. */
export const baseOf = (state: SessionState, { baseAssetId }: Shot): StudioResult | undefined =>
  baseAssetId === undefined
    ? undefined
    : state.versions.find((shot) => shot.variant?.result?.assetId === baseAssetId)?.variant?.result;

export const runningJobs = (state: SessionState): string[] => [
  ...new Set([...state.versions, ...state.shots].flatMap((shot) => (isRunning(shot) && shot.jobId ? [shot.jobId] : []))),
];

/** Was der Nutzer als Nächstes tun kann. "working" heißt: gerade nichts, es entstehen Bilder. */
export type SessionStatus = "draft" | "working" | "failed" | "review" | "plan" | "pick" | "done";

export function statusOf(state: SessionState): SessionStatus {
  if (runningJobs(state).length > 0) return "working";
  if (state.takenOver) return "done";
  if (state.shots.some((shot) => shot.variant?.result)) return "pick";
  if (state.shots.some((shot) => shot.variant?.status === "failed")) return "failed";
  const current = currentVersion(state);
  if (!current) return "draft";
  if (current.variant?.status === "failed") return "failed";
  return state.approvedId ? "plan" : "review";
}

/** Ändert alle Bilder eines Jobs. Liefert dasselbe Objekt zurück, wenn sich nichts geändert hat. */
function mapJob(state: SessionState, jobId: string, change: (shot: Shot) => Shot): SessionState {
  let changed = false;
  const each = (shot: Shot) => {
    const next = shot.jobId === jobId ? change(shot) : shot;
    changed ||= next !== shot;
    return next;
  };
  const versions = state.versions.map(each);
  const shots = state.shots.map(each);
  return changed ? { ...state, versions, shots } : state;
}

/** Überträgt den Stand eines Jobs auf alle zugehörigen Bilder. */
export function applyJob(state: SessionState, job: ImagesJob): SessionState {
  const next = mapJob(state, job.id, (shot) => {
    const variant = job.variants[shot.index ?? 0];
    if (!variant) return shot;
    const { status, step, previewAssetId, error, result } = variant;
    const before = shot.variant;
    if (status === before?.status && step === before.step && previewAssetId === before.previewAssetId) return shot;
    return { ...shot, variant: { status, step, previewAssetId, error, result } };
  });
  if (next === state) return state;
  // Frisch fertige Varianten sind vorausgewählt, abwählen geht schneller als suchen.
  // Fertiger Zuschnitt, fertige Korrektur: das Ausgangsbild wird abgewählt, beide Auswahlen lassen sich ändern.
  const finished = next.shots.filter((shot, i) => shot.variant?.result && !state.shots[i]?.variant?.result);
  if (finished.length === 0) return next;
  const fresh = finished.map((shot) => shot.variant!.result!.assetId);
  const dropped = finished.map((shot) => shot.crop?.baseAssetId ?? shot.baseAssetId);
  const kept = next.selected.filter((assetId) => !dropped.includes(assetId));
  return { ...next, selected: [...new Set([...kept, ...fresh])] };
}

/** Der Job ist verloren: Seine noch laufenden Bilder gelten als fehlgeschlagen. */
export const failJob = (state: SessionState, jobId: string, error: ErrorCode): SessionState =>
  mapJob(state, jobId, (shot) => (isRunning(shot) ? { ...shot, variant: { status: "failed", error } } : shot));
