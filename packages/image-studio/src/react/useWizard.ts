import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMPTY_STATE,
  OWN_LOOK,
  baseOf,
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
import { preparePhoto } from "./photo.js";
import type { SessionStore } from "./session-store.js";
import { useIdeas } from "./useIdeas.js";

const PLANNED_AT_START = 3;

/** Ob der Browser oder der Server das Format lesen kann, zeigt sich erst danach. */
const isImage = (file: File) => file.type.startsWith("image/");

const newShot = (text: string): Shot => ({ id: crypto.randomUUID(), text });
const RUNNING = { status: "running", step: "generating" } as const;
const runningShot = (text: string): Shot => ({ ...newShot(text), variant: RUNNING });
/** Ein Zuschnitt beginnt je nach Rahmen mit einem anderen Arbeitsschritt, den nennt der Server. */
const runningCrop = ({ id, variants }: ImagesJob) =>
  ({ jobId: id, index: 0, variant: { ...RUNNING, step: variants[0]?.step ?? RUNNING.step } }) as const;

/** Plant Varianten nach den besten Ideen. Was der Nutzer inzwischen selbst geplant hat, bleibt. */
const planIdeas = (state: SessionState, ideas: string[], max: number): SessionState => ({
  ...state,
  awaitingIdeas: false,
  shots: [
    ...state.shots,
    ...ideas.slice(0, Math.max(0, Math.min(PLANNED_AT_START, max - state.shots.filter(isPlanned).length))).map(newShot),
  ],
});

type Upload = { previewUrl: string; progress: number };

/** Was nur diese Seite angeht und nicht gespeichert wird. */
type Local = {
  upload: Upload | null;
  backgroundUpload: Upload | null;
  error: StudioErrorCode | null;
  submitting: boolean;
  finishing: boolean;
  /** Anzahl der zuletzt übernommenen Bilder, 0 während der Arbeit. */
  finished: number;
  /** Was schon als laufend gezeigt wird, während der Server den Auftrag noch annimmt. */
  draft: { shot: Shot; replaces?: string } | null;
  starting: readonly string[];
};
const IDLE: Local = {
  upload: null,
  backgroundUpload: null,
  error: null,
  submitting: false,
  finishing: false,
  finished: 0,
  draft: null,
  starting: [],
};

/**
 * Zeigt einen Auftrag sofort nach dem Klick. Gespeichert wird er erst, wenn der Server ihn angenommen hat. Lehnt er
 * ab, steht wieder der gespeicherte Stand da.
 */
function withPending(state: SessionState, { draft, starting }: Local): SessionState {
  let next = state;
  if (draft && !state.versions.some(({ id }) => id === draft.shot.id)) {
    const versions = state.versions.filter(({ id }) => id !== draft.replaces);
    next = { ...next, step: 2, versions: [...versions, draft.shot], currentId: draft.shot.id };
  }
  if (starting.length > 0) {
    const shots = next.shots.map((shot) => (starting.includes(shot.id) ? { ...shot, variant: RUNNING } : shot));
    next = { ...next, shots };
  }
  return next;
}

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
  /** Darf der Nutzer einen eigenen Hintergrund hochladen? */
  ownBackground: boolean;
  aspectRatios: readonly AspectRatio[];
  /** Gilt, wenn es keine passenden Ideen vom Server gibt. */
  fixedIdeas: string[];
  fixedWishes: string[];
  /** Den Server nach Ideen fragen, die zum Bild passen? */
  matchIdeas: boolean;
  matchWishes: boolean;
  fail: (reason: unknown) => StudioErrorCode;
  onSelect: (results: StudioResult[]) => void | Promise<void>;
}) {
  const { api, config, store, session, locale, aspectRatios, fail, onSelect } = options;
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
  /** Laufende Uploads je Durchlauf. Liefern, wo das Foto gelandet ist, oder null, wenn es nicht geklappt hat. */
  const uploads = useRef(new Map<string, Promise<{ id: string; photoAssetId: string } | null>>());
  /** Dasselbe für den eigenen Hintergrund. Seine Vorschau gehört zum Bild, weil neue Durchläufe ihn übernehmen. */
  const backgrounds = useRef(new Map<string, Promise<string | null>>());
  const backgroundPreviews = useRef(new Map<string, string>());

  // Stimmung oder Format kann es beim Host inzwischen nicht mehr geben
  const known = (lookId: string | undefined) =>
    lookId === OWN_LOOK
      ? options.ownBackground && (saved.backgroundAssetId !== undefined || local.backgroundUpload !== null)
      : config?.looks.some((look) => look.id === lookId);
  const stored: SessionState = {
    ...saved,
    lookId: [saved.lookId, options.defaultLook].find(known) ?? config?.looks[0]?.id,
    aspectRatio: aspectRatios.includes(saved.aspectRatio) ? saved.aspectRatio : aspectRatios[0]!,
  };
  const state = withPending(stored, local);

  const setState = useCallback(
    (update: (state: SessionState) => SessionState) => store?.update(sessionId, update),
    [store, sessionId],
  );
  const patch = useCallback((change: Partial<SessionState>) => setState((s) => ({ ...s, ...change })), [setState]);

  const current = currentVersion(state);
  const approved = state.versions.find((shot) => shot.id === state.approvedId)?.variant?.result;
  const maxVariants = config?.limits.maxVariants ?? 8;

  // Während ein anderes Foto hochlädt, gelten die Wünsche zum vorigen nicht mehr
  const wishIdeas = useIdeas({
    api,
    kind: "wishes",
    locale,
    assetId: state.step === 1 && !local.upload ? state.photoAssetId : undefined,
    enabled: options.matchWishes,
    fallback: options.fixedWishes,
  });
  const hasPhoto = local.upload !== null || state.photoAssetId !== undefined;

  const ideas = useIdeas({
    api,
    kind: "variants",
    locale,
    assetId: state.step === 1 ? undefined : (state.step === 2 ? current?.variant?.result : approved)?.assetId,
    enabled: options.matchIdeas,
    fallback: options.fixedIdeas,
  });
  const awaitingIdeas = state.step === 3 && approved !== undefined && state.awaitingIdeas === true;
  // Der Nutzer war schneller als die Ideen, oder er hat die Seite inzwischen neu geladen
  useEffect(() => {
    if (awaitingIdeas && ideas) setState((s) => (s.awaitingIdeas ? planIdeas(s, ideas, maxVariants) : s));
  }, [awaitingIdeas, ideas, maxVariants, setState]);

  useEffect(() => {
    const all = [previews.current, backgroundPreviews.current];
    return () => all.forEach((urls) => urls.forEach((url) => URL.revokeObjectURL(url)));
  }, []);

  const choosePhoto = async (file: File): Promise<void> => {
    if (!store) return;
    setLocal({ error: null });
    if (!isImage(file)) return setLocal({ error: fail(new ApiError("unsupported-image")) });
    const previewUrl = URL.createObjectURL(file);
    URL.revokeObjectURL(previews.current.get(sessionId) ?? "");
    previews.current.set(sessionId, previewUrl);
    // Bei zwei Fotos kurz hintereinander zählt nur das letzte
    const isLatest = () => previews.current.get(sessionId) === previewUrl;
    setLocal({ upload: { previewUrl, progress: 0 } });
    const task = storePhoto(store, file, previewUrl, isLatest);
    uploads.current.set(sessionId, task);
    await task;
    if (uploads.current.get(sessionId) === task) uploads.current.delete(sessionId);
  };

  const storePhoto = async (store: SessionStore, file: File, previewUrl: string, isLatest: () => boolean) => {
    try {
      const photoAssetId = await api.upload(await preparePhoto(file), (progress) => {
        if (isLatest()) setLocal({ upload: { previewUrl, progress } });
      });
      if (!isLatest()) return null;
      if (store.get(sessionId)?.state.versions.length === 0) {
        setState((s) => ({ ...s, photoAssetId, withoutPhoto: false, text: s.withoutPhoto ? "" : s.text }));
        return { id: sessionId, photoAssetId };
      }
      // Zu diesem Durchlauf gibt es schon Bilder. Das neue Foto bekommt einen eigenen, damit sie erhalten bleiben
      await backgrounds.current.get(sessionId);
      const isOpen = store.getSnapshot().openId === sessionId;
      const { lookId, backgroundAssetId, aspectRatio } = store.get(sessionId)?.state ?? state;
      const id = store.create({ photoAssetId, lookId, backgroundAssetId, aspectRatio }, isOpen);
      return { id, photoAssetId };
    } catch (reason) {
      if (isLatest()) setLocal({ error: fail(reason) });
      return null;
    } finally {
      if (isLatest()) setLocal({ upload: null });
    }
  };

  /** Wählt den eigenen Hintergrund sofort aus. Scheitert der Upload, gilt wieder, was vorher gewählt war. */
  const chooseBackground = async (file: File): Promise<void> => {
    if (!store) return;
    setLocal({ error: null });
    if (!isImage(file)) return setLocal({ error: fail(new ApiError("unsupported-image")) });
    const before = saved.lookId;
    const previewUrl = URL.createObjectURL(file);
    setLocal({ backgroundUpload: { previewUrl, progress: 0 } });
    patch({ lookId: OWN_LOOK });
    // Bei zwei Bildern kurz hintereinander zählt nur das letzte
    const isLatest = () => backgrounds.current.get(sessionId) === task;
    const task: Promise<string | null> = preparePhoto(file)
      .then((image) =>
        api.upload(image, (progress) => {
          if (isLatest()) setLocal({ backgroundUpload: { previewUrl, progress } });
        }),
      )
      .then(
        (backgroundAssetId) => {
          if (!isLatest()) return null;
          backgroundPreviews.current.set(backgroundAssetId, previewUrl);
          patch({ backgroundAssetId });
          return backgroundAssetId;
        },
        (reason: unknown) => {
          if (!isLatest()) return null;
          setLocal({ error: fail(reason) });
          setState((s) => (s.lookId === OWN_LOOK && !s.backgroundAssetId ? { ...s, lookId: before } : s));
          return null;
        },
      );
    backgrounds.current.set(sessionId, task);
    const backgroundAssetId = await task;
    if (backgroundAssetId === null) URL.revokeObjectURL(previewUrl);
    if (!isLatest()) return;
    backgrounds.current.delete(sessionId);
    setLocal({ backgroundUpload: null });
  };

  const lookUrl = (lookId: string): string => {
    if (lookId !== OWN_LOOK) return api.lookUrl(lookId);
    const { backgroundAssetId = "" } = state;
    return (
      local.backgroundUpload?.previewUrl ??
      backgroundPreviews.current.get(backgroundAssetId) ??
      api.previewUrl(backgroundAssetId, 1200)
    );
  };

  const common = () => ({
    lookId: state.lookId!,
    ...(state.lookId === OWN_LOOK && state.backgroundAssetId ? { backgroundAssetId: state.backgroundAssetId } : {}),
    aspectRatio: state.aspectRatio,
    locale,
    sessionId,
    ...(state.photoAssetId ? { photoAssetId: state.photoAssetId } : {}),
  });

  type JobRequest = Parameters<typeof api.start>[0];
  /**
   * Startet einen Job und meldet, ob er angenommen wurde. `pending` ist bis dahin schon zu sehen. Liefert `request`
   * nichts, ist die Vorbereitung gescheitert und der Fehler schon gemeldet.
   */
  const submit = async (
    request: JobRequest | (() => Promise<JobRequest | null>),
    accept: (job: ImagesJob) => void,
    pending: Pick<Partial<Local>, "draft" | "starting"> = {},
  ) => {
    if (!store) return false;
    setLocal({ submitting: true, error: null, ...pending });
    try {
      const body = typeof request === "function" ? await request() : request;
      if (!body) return false;
      accept(await api.start(body));
      return true;
    } catch (reason) {
      setLocal({ error: fail(reason) });
      return false;
    } finally {
      setLocal({ submitting: false, draft: null, starting: [] });
    }
  };

  const addVersion = (shot: Shot, job: ImagesJob, { id = sessionId, replaces = "" } = {}) =>
    store?.started(id, (s) => ({
      ...s,
      step: 2,
      versions: [...s.versions.filter((other) => other.id !== replaces), { ...shot, jobId: job.id, index: 0 }],
      currentId: shot.id,
    }));

  /** Geht auch, während Foto oder Hintergrund noch hochladen. Der Auftrag folgt dann, sobald beide da sind. */
  const propose = () => {
    if (local.draft) return Promise.resolve(false);
    const shot = runningShot(state.text);
    const upload = uploads.current.get(sessionId);
    const background = state.lookId === OWN_LOOK ? backgrounds.current.get(sessionId) : undefined;
    let id = sessionId;
    return submit(
      async () => {
        const body = { ...common(), task: "proposal" as const, texts: [state.text] };
        const [photo, backgroundAssetId] = await Promise.all([upload, background]);
        if (photo === null || backgroundAssetId === null) return null;
        if (photo) id = photo.id;
        return {
          ...body,
          sessionId: id,
          ...(photo ? { photoAssetId: photo.photoAssetId } : {}),
          ...(backgroundAssetId ? { backgroundAssetId } : {}),
        };
      },
      (job) => addVersion(shot, job, { id }),
      { draft: { shot } },
    );
  };

  /** Das geänderte Bild behält sein Format, auch wenn in Schritt 1 inzwischen ein anderes gewählt ist. */
  const change = (base: StudioResult, text: string, replaces?: string) => {
    const shot = { ...runningShot(text), baseAssetId: base.assetId };
    return submit(
      { ...common(), task: "refine", aspectRatio: base.recipe.aspectRatio, baseAssetId: base.assetId, texts: [text] },
      (job) => addVersion(shot, job, { replaces }),
      { draft: { shot, replaces } },
    );
  };

  const refine = (text: string) => {
    const base = current?.variant?.result;
    return base ? change(base, text) : Promise.resolve(false);
  };

  /** Ein fehlgeschlagenes Bild wird aus der Liste genommen und mit denselben Angaben neu gestartet. */
  const retryVersion = async () => {
    if (!current || local.draft) return;
    const { id, text } = current;
    const base = baseOf(state, current);
    if (base) {
      await change(base, text, id);
      return;
    }
    const shot = runningShot(text);
    await submit(
      { ...common(), task: "proposal", texts: [text] },
      (job) => addVersion(shot, job, { replaces: id }),
      { draft: { shot, replaces: id } },
    );
  };

  const approve = () => {
    const result = current?.variant?.result;
    if (!current || !result) return;
    setState((s) => {
      if (s.approvedId === current.id) return { ...s, step: 3 };
      const next: SessionState = {
        ...s,
        step: 3,
        approvedId: current.id,
        awaitingIdeas: true,
        // Bereits erzeugte Bilder bleiben, auch wenn danach eine andere Version freigegeben wird
        shots: s.shots.filter((shot) => !isPlanned(shot)),
        selected: [...new Set([result.assetId, ...s.selected])],
      };
      return ideas ? planIdeas(next, ideas, maxVariants) : next;
    });
  };

  const createShots = (shots: Shot[]) => {
    if (!approved || shots.length === 0) return Promise.resolve(false);
    const positions = new Map(shots.map((shot, index) => [shot.id, index]));
    return submit(
      {
        ...common(),
        task: "variants",
        aspectRatio: approved.recipe.aspectRatio,
        baseAssetId: approved.assetId,
        texts: shots.map((shot) => shot.text.trim()),
      },
      (job) =>
        store?.started(sessionId, (s) => ({
          ...s,
          shots: s.shots.map((shot) => {
            const index = positions.get(shot.id);
            return index === undefined
              ? shot
              : { ...shot, jobId: job.id, index, variant: RUNNING };
          }),
        })),
      { starting: shots.map((shot) => shot.id) },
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
              ...runningCrop(job),
              crop: { baseAssetId: base.assetId, baseWidth: base.width, baseHeight: base.height, ratio, frame },
            },
          ],
        })),
    );
  };

  /**
   * Lässt ein Bild aus Schritt 3 korrigieren. Das Ergebnis kommt als eigenes dazu, so lassen sich beide vergleichen.
   * Mit `failed` wird ein gescheiterter Versuch an derselben Stelle wiederholt.
   */
  const correct = (base: StudioResult, text: string, failed?: Shot) => {
    const shot = failed ?? { ...newShot(text), baseAssetId: base.assetId };
    return submit(
      { ...common(), task: "refine", aspectRatio: base.recipe.aspectRatio, baseAssetId: base.assetId, texts: [text] },
      (job) =>
        store?.started(sessionId, (s) => {
          const running = { ...shot, jobId: job.id, index: 0, variant: RUNNING };
          return {
            ...s,
            shots: failed ? s.shots.map((other) => (other.id === shot.id ? running : other)) : [...s.shots, running],
          };
        }),
      { starting: [shot.id] },
    );
  };
  const restartCorrection = (shot: Shot) => {
    const base = results.find(({ assetId }) => assetId === shot.baseAssetId);
    return base ? correct(base, shot.text, shot) : Promise.resolve(false);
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
          shots: s.shots.map((other) => (other.id === shot.id ? { ...other, ...runningCrop(job) } : other)),
        })),
      { starting: [shot.id] },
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

  /** Alle fertigen Bilder in der Reihenfolge, in der sie zu sehen sind. */
  const results = [approved, ...state.shots.map((shot) => shot.variant?.result)].filter(
    (result): result is StudioResult => result !== undefined,
  );

  const { draft, starting: _, ...visible } = local;
  return {
    ...visible,
    /** Ein neues Bild ist schon zu sehen, aber noch nicht angenommen. Solange bleibt der Schritt stehen. */
    pending: draft !== null,
    state,
    patch,
    clearError: () => setLocal({ error: null }),
    finish,
    backToImages: () => setLocal({ finished: 0 }),
    current,
    approved,
    maxVariants,
    wishIdeas: wishIdeas ?? [],
    findingWishes: state.step === 1 && hasPhoto && wishIdeas === undefined,
    ideas: ideas ?? [],
    pendingIdeas: awaitingIdeas ? Math.min(PLANNED_AT_START, maxVariants) : 0,
    choosePhoto,
    chooseBackground,
    lookUrl,
    propose,
    refine,
    retryVersion,
    approve,
    createShots,
    correct,
    restartCorrection,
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
    results,
    reset: () => store?.create(),
  };
}
