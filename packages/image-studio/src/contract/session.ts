import type { AspectRatio, ErrorCode, ImagesJob, Variant } from "./index.js";

export type Step = 1 | 2 | 3;

/** Ein Bild, das entsteht oder fertig ist. jobId fehlt, solange es nur geplant ist. */
export type Shot = {
  id: string;
  text: string;
  jobId?: string;
  index?: number;
  variant?: Pick<Variant, "status" | "step" | "error" | "result">;
};

/** Alles, was nötig ist, um einen Durchlauf des Wizards an derselben Stelle fortzusetzen. */
export type SessionState = {
  step: Step;
  photoAssetId?: string;
  withoutPhoto: boolean;
  lookId?: string;
  aspectRatio: AspectRatio;
  text: string;
  /** Vorschlag und alle Änderungen daran, die neueste zuletzt. */
  versions: Shot[];
  currentId?: string;
  /** Das Bild, zu dem die Varianten gehören. */
  approvedId?: string;
  shots: Shot[];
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
    if (!variant || (variant.status === shot.variant?.status && variant.step === shot.variant.step)) return shot;
    const { status, step, error, result } = variant;
    return { ...shot, variant: { status, step, error, result } };
  });
  if (next === state) return state;
  // Frisch fertige Varianten sind vorausgewählt, abwählen geht schneller als suchen
  const fresh = next.shots.flatMap((shot, i) =>
    shot.variant?.result && !state.shots[i]?.variant?.result ? [shot.variant.result.assetId] : [],
  );
  return fresh.length ? { ...next, selected: [...new Set([...next.selected, ...fresh])] } : next;
}

/** Der Job ist verloren: Seine noch laufenden Bilder gelten als fehlgeschlagen. */
export const failJob = (state: SessionState, jobId: string, error: ErrorCode): SessionState =>
  mapJob(state, jobId, (shot) => (isRunning(shot) ? { ...shot, variant: { status: "failed", error } } : shot));
