import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMPTY_STATE,
  currentVersion,
  isPlanned,
  type AspectRatio,
  type CropFrame,
  type CropRatio,
  type ImagesJob,
  type Locale,
  type Session,
  type SessionState,
  type Shot,
  type StudioConfig,
  type StudioResult,
} from "../contract/index.js";
import { ApiError, type Api, type StudioErrorCode } from "./api.js";
import type { SessionStore } from "./session-store.js";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const PLANNED_AT_START = 3;

const newShot = (text: string): Shot => ({ id: crypto.randomUUID(), text });

/** Was nur diese Seite angeht und nicht gespeichert wird. */
type Local = {
  upload: { previewUrl: string } | null;
  error: StudioErrorCode | null;
  submitting: boolean;
  finishing: boolean;
  /** Anzahl der zuletzt übernommenen Bilder, 0 während der Arbeit. */
  finished: number;
};
const IDLE: Local = { upload: null, error: null, submitting: false, finishing: false, finished: 0 };

/**
 * Die Schritte des geöffneten Durchlaufs. Jede Aktion gehört zu dem Durchlauf, in dem sie begann, auch wenn der
 * Nutzer inzwischen einen anderen geöffnet hat. Solange noch geladen wird, fehlen config, store und session.
 */
export function useWizard(options: {
  api: Api;
  config: StudioConfig | undefined;
  store: SessionStore | undefined;
  session: Session | undefined;
  locale: Locale;
  defaultLook?: string;
  aspectRatios: readonly AspectRatio[];
  ideas: string[];
  fail: (reason: unknown) => StudioErrorCode;
  onSelect: (results: StudioResult[]) => void | Promise<void>;
}) {
  const { api, config, store, session, locale, aspectRatios, ideas, fail, onSelect } = options;
  const sessionId = session?.id ?? "";
  const saved = session?.state ?? EMPTY_STATE;

  const [locals, setLocals] = useState<Readonly<Record<string, Local>>>({});
  const local = locals[sessionId] ?? IDLE;
  const setLocal = (change: Partial<Local>) =>
    setLocals((all) => ({ ...all, [sessionId]: { ...(all[sessionId] ?? IDLE), ...change } }));
  // Wer einen Durchlauf verlässt, findet ihn später ohne alte Meldung wieder
  useEffect(
    () => () =>
      setLocals((all) =>
        all[sessionId] ? { ...all, [sessionId]: { ...all[sessionId], error: null, finished: 0 } } : all,
      ),
    [sessionId],
  );
  /** Die lokale Vorschau des letzten Fotos je Durchlauf. */
  const previews = useRef(new Map<string, string>());

  // Stimmung oder Format kann es beim Host inzwischen nicht mehr geben
  const known = (lookId: string | undefined) => config?.looks.some((look) => look.id === lookId);
  const state: SessionState = {
    ...saved,
    lookId: [saved.lookId, options.defaultLook].find(known) ?? config?.looks[0]?.id,
    aspectRatio: aspectRatios.includes(saved.aspectRatio) ? saved.aspectRatio : aspectRatios[0]!,
  };

  const setState = useCallback(
    (update: (state: SessionState) => SessionState) => store?.update(sessionId, update),
    [store, sessionId],
  );
  const patch = useCallback((change: Partial<SessionState>) => setState((s) => ({ ...s, ...change })), [setState]);

  const current = currentVersion(state);
  const approved = state.versions.find((shot) => shot.id === state.approvedId)?.variant?.result;
  const maxVariants = config?.limits.maxVariants ?? 8;

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const choosePhoto = async (file: File) => {
    if (!store) return;
    setLocal({ error: null });
    if (!ACCEPTED.includes(file.type)) return setLocal({ error: fail(new ApiError("unsupported-image")) });
    const previewUrl = URL.createObjectURL(file);
    URL.revokeObjectURL(previews.current.get(sessionId) ?? "");
    previews.current.set(sessionId, previewUrl);
    // Bei zwei Fotos kurz hintereinander zählt nur das letzte
    const isLatest = () => previews.current.get(sessionId) === previewUrl;
    setLocal({ upload: { previewUrl } });
    try {
      const photoAssetId = await api.upload(file);
      if (!isLatest()) return;
      const isOpen = store.getSnapshot().openId === sessionId;
      if (store.get(sessionId)?.state.versions.length === 0) {
        setState((s) => ({ ...s, photoAssetId, withoutPhoto: false, text: s.withoutPhoto ? "" : s.text }));
      } else {
        // Zu diesem Durchlauf gibt es schon Bilder. Das neue Foto bekommt einen eigenen, damit sie erhalten bleiben
        store.create({ photoAssetId, lookId: state.lookId, aspectRatio: state.aspectRatio }, isOpen);
      }
    } catch (reason) {
      if (isLatest()) setLocal({ error: fail(reason) });
    } finally {
      if (isLatest()) setLocal({ upload: null });
    }
  };

  const common = () => ({
    lookId: state.lookId!,
    aspectRatio: state.aspectRatio,
    locale,
    sessionId,
    ...(state.photoAssetId ? { photoAssetId: state.photoAssetId } : {}),
  });

  /** Startet einen Job und meldet, ob er angenommen wurde. */
  const submit = async (request: Parameters<typeof api.start>[0], accept: (job: ImagesJob) => void) => {
    if (!store) return false;
    setLocal({ submitting: true, error: null });
    try {
      const job = await api.start(request);
      accept(job);
      return true;
    } catch (reason) {
      setLocal({ error: fail(reason) });
      return false;
    } finally {
      setLocal({ submitting: false });
    }
  };

  const addVersion = (text: string) => (job: ImagesJob) => {
    const shot: Shot = { ...newShot(text), jobId: job.id, index: 0, variant: { status: "running", step: "generating" } };
    store?.started(sessionId, (s) => ({ ...s, step: 2, versions: [...s.versions, shot], currentId: shot.id }));
  };

  const propose = () =>
    submit({ ...common(), task: "proposal", texts: [state.text] }, addVersion(state.text));

  const refine = (text: string) => {
    const base = current?.variant?.result;
    if (!base) return Promise.resolve(false);
    return submit({ ...common(), task: "refine", baseAssetId: base.assetId, texts: [text] }, addVersion(text));
  };

  /** Ein fehlgeschlagenes Bild wird aus der Liste genommen und mit denselben Angaben neu gestartet. */
  const retryVersion = async () => {
    if (!current) return;
    const { id, text } = current;
    const previous = state.versions[state.versions.findIndex((shot) => shot.id === id) - 1]?.variant?.result;
    const replace = (job: ImagesJob) => {
      setState((s) => ({ ...s, versions: s.versions.filter((shot) => shot.id !== id) }));
      addVersion(text)(job);
    };
    await submit(
      previous
        ? { ...common(), task: "refine", baseAssetId: previous.assetId, texts: [text] }
        : { ...common(), task: "proposal", texts: [text] },
      replace,
    );
  };

  const approve = () => {
    const result = current?.variant?.result;
    if (!current || !result) return;
    setState((s) =>
      s.approvedId === current.id
        ? { ...s, step: 3 }
        : {
            ...s,
            step: 3,
            approvedId: current.id,
            // Bereits erzeugte Bilder bleiben, auch wenn danach eine andere Version freigegeben wird
            shots: [
              ...s.shots.filter((shot) => !isPlanned(shot)),
              ...ideas.slice(0, Math.min(PLANNED_AT_START, maxVariants)).map(newShot),
            ],
            selected: [...new Set([result.assetId, ...s.selected])],
          },
    );
  };

  const createShots = (shots: Shot[]) => {
    if (!approved || shots.length === 0) return Promise.resolve(false);
    const positions = new Map(shots.map((shot, index) => [shot.id, index]));
    return submit(
      { ...common(), task: "variants", baseAssetId: approved.assetId, texts: shots.map((shot) => shot.text.trim()) },
      (job) =>
        store?.started(sessionId, (s) => ({
          ...s,
          shots: s.shots.map((shot) => {
            const index = positions.get(shot.id);
            return index === undefined
              ? shot
              : { ...shot, jobId: job.id, index, variant: { status: "running", step: "generating" } };
          }),
        })),
    );
  };

  /** Schneidet `base` auf `ratio` mit `frame` zuschnitt. Ob ergänzt wird, entscheidet der Server. */
  const startCrop = (base: StudioResult, ratio: CropRatio, frame: CropFrame) => {
    if (!approved) return Promise.resolve(false);
    return submit(
      { ...common(), task: "crop", aspectRatio: ratio, baseAssetId: base.assetId, crop: frame, texts: [""] },
      (job) =>
        store?.started(sessionId, (s) => ({
          ...s,
          shots: [
            ...s.shots,
            {
              ...newShot(""),
              jobId: job.id,
              index: 0,
              variant: { status: "running", step: "generating" },
              crop: { baseAssetId: base.assetId, baseWidth: base.width, baseHeight: base.height, ratio, frame },
            },
          ],
        })),
    );
  };

  /** Ein fehlgeschlagener Zuschnitt wird mit denselben Angaben neu gestartet. */
  const restartCrop = (shot: Shot) => {
    const crop = shot.crop;
    if (!crop) return Promise.resolve(false);
    return submit(
      { ...common(), task: "crop", aspectRatio: crop.ratio, baseAssetId: crop.baseAssetId, crop: crop.frame, texts: [""] },
      (job) =>
        store?.started(sessionId, (s) => ({
          ...s,
          shots: s.shots.map((other) =>
            other.id === shot.id
              ? { ...other, jobId: job.id, index: 0, variant: { status: "running", step: "generating" } }
              : other,
          ),
        })),
    );
  };

  /** Übergibt Bilder an den Host. */
  const finish = async (results: StudioResult[]) => {
    if (!store || results.length === 0) return;
    setLocal({ finishing: true });
    try {
      await onSelect(results.map((result) => ({ ...result, url: api.absolute(result.url) })));
      patch({ takenOver: true });
      // Wer schon woanders weiterarbeitet, soll die Bestätigung nicht später vorfinden
      if (store.getSnapshot().openId === sessionId) setLocal({ finished: results.length });
    } catch {
      // Der Host meldet seinen Fehler selbst. Die Auswahl bleibt stehen.
    } finally {
      setLocal({ finishing: false });
    }
  };

  return {
    ...local,
    state,
    patch,
    clearError: () => setLocal({ error: null }),
    finish,
    backToImages: () => setLocal({ finished: 0 }),
    current,
    approved,
    maxVariants,
    choosePhoto,
    propose,
    refine,
    retryVersion,
    approve,
    createShots,
    startCrop,
    restartCrop,
    addShot: (text: string) => {
      const shot = newShot(text);
      setState((s) => ({ ...s, shots: [...s.shots, shot] }));
      return shot.id;
    },
    editShot: (id: string, text: string) =>
      setState((s) => ({ ...s, shots: s.shots.map((shot) => (shot.id === id ? { ...shot, text } : shot)) })),
    removeShot: (id: string) => setState((s) => ({ ...s, shots: s.shots.filter((shot) => shot.id !== id) })),
    toggle: (assetId: string) =>
      setState((s) => ({
        ...s,
        selected: s.selected.includes(assetId)
          ? s.selected.filter((other) => other !== assetId)
          : [...s.selected, assetId],
      })),
    /** Alle fertigen Bilder in der Reihenfolge, in der sie zu sehen sind. */
    results: [approved, ...state.shots.map((shot) => shot.variant?.result)].filter(
      (result): result is StudioResult => result !== undefined,
    ),
    reset: () => store?.create(),
  };
}
