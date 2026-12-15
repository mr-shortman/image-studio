import { useCallback, useEffect, useRef, useState } from "react";
import {
  currentVersion,
  isPlanned,
  type CropFrame,
  type CropRatio,
  type ImagesJob,
  type Locale,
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

/** Die Schritte eines Durchlaufs. Für jeden geöffneten Durchlauf gibt es eine eigene Instanz. */
export function useWizard(options: {
  api: Api;
  config: StudioConfig;
  store: SessionStore;
  sessionId: string;
  saved: SessionState;
  locale: Locale;
  defaultLook?: string;
  ideas: string[];
  fail: (reason: unknown) => StudioErrorCode;
}) {
  const { api, config, store, sessionId, saved, locale, ideas, fail } = options;
  const [upload, setUpload] = useState<{ previewUrl: string } | null>(null);
  const [error, setError] = useState<StudioErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const uploadRun = useRef(0);
  const previewUrl = useRef<string>(undefined);

  // Eine Stimmung kann es beim Host inzwischen nicht mehr geben
  const known = (lookId: string | undefined) => config.looks.some((look) => look.id === lookId);
  const state: SessionState = {
    ...saved,
    lookId: [saved.lookId, options.defaultLook].find(known) ?? config.looks[0]?.id,
  };

  const setState = useCallback(
    (update: (state: SessionState) => SessionState) => store.update(sessionId, update),
    [store, sessionId],
  );
  const patch = useCallback((change: Partial<SessionState>) => setState((s) => ({ ...s, ...change })), [setState]);

  const current = currentVersion(state);
  const approved = state.versions.find((shot) => shot.id === state.approvedId)?.variant?.result;
  const { maxVariants } = config.limits;

  useEffect(() => () => URL.revokeObjectURL(previewUrl.current ?? ""), []);

  const choosePhoto = async (file: File) => {
    setError(null);
    if (!ACCEPTED.includes(file.type)) return setError(fail(new ApiError("unsupported-image")));
    const run = ++uploadRun.current;
    URL.revokeObjectURL(previewUrl.current ?? "");
    previewUrl.current = URL.createObjectURL(file);
    setUpload({ previewUrl: previewUrl.current });
    try {
      const photoAssetId = await api.upload(file);
      if (run !== uploadRun.current) return;
      const session = store.get(sessionId);
      const isOpen = store.getSnapshot().openId === sessionId;
      if (session && session.state.versions.length === 0) {
        setState((s) => ({ ...s, photoAssetId, withoutPhoto: false, text: s.withoutPhoto ? "" : s.text }));
      } else {
        // Zu diesem Durchlauf gibt es schon Bilder. Das neue Foto bekommt einen eigenen, damit sie erhalten bleiben
        store.create({ photoAssetId, lookId: state.lookId, aspectRatio: state.aspectRatio }, isOpen);
      }
    } catch (reason) {
      if (run === uploadRun.current) setError(fail(reason));
    } finally {
      if (run === uploadRun.current) setUpload(null);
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
    setSubmitting(true);
    setError(null);
    try {
      const job = await api.start(request);
      accept(job);
      return true;
    } catch (reason) {
      setError(fail(reason));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const addVersion = (text: string) => (job: ImagesJob) => {
    const shot: Shot = { ...newShot(text), jobId: job.id, index: 0, variant: { status: "running", step: "generating" } };
    store.started(sessionId, (s) => ({ ...s, step: 2, versions: [...s.versions, shot], currentId: shot.id }));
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
        store.started(sessionId, (s) => ({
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
        store.started(sessionId, (s) => ({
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
        store.started(sessionId, (s) => ({
          ...s,
          shots: s.shots.map((other) =>
            other.id === shot.id
              ? { ...other, jobId: job.id, index: 0, variant: { status: "running", step: "generating" } }
              : other,
          ),
        })),
    );
  };

  return {
    api,
    config,
    state,
    patch,
    upload,
    error,
    clearError: () => setError(null),
    submitting,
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
    /** Merkt sich, dass die Bilder beim Host angekommen sind. */
    markTakenOver: () => patch({ takenOver: true }),
    startOver: () => store.create(),
  };
}

export type Wizard = ReturnType<typeof useWizard>;
