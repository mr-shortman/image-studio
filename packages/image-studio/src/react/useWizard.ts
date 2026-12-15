import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AspectRatio,
  CropFrame,
  CropRatio,
  ImagesJob,
  Locale,
  StudioConfig,
  StudioResult,
  Variant,
} from "../contract/index.js";
import { ApiError, createApi, type StudioErrorCode } from "./api.js";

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
  variant?: Pick<Variant, "status" | "step" | "error" | "result">;
  /** Nur bei Zuschnitten: das Bild, das zugeschnitten wurde. */
  crop?: ShotCrop;
};

export type WizardState = {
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
};

const INITIAL: WizardState = {
  step: 1,
  withoutPhoto: false,
  aspectRatio: "1:1",
  text: "",
  versions: [],
  shots: [],
  selected: [],
};
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const PLANNED_AT_START = 3;

const newShot = (text: string): Shot => ({ id: crypto.randomUUID(), text });
export const isPlanned = (shot: Shot) => !shot.jobId && !shot.variant;
export const isRunning = (shot: Shot) => shot.variant?.status === "running";

export function useWizard(options: {
  endpoint: string;
  locale: Locale;
  productId?: string;
  defaultLook?: string;
  ideas: string[];
  onError?: (error: { code: StudioErrorCode }) => void;
}) {
  const { endpoint, locale, defaultLook, ideas } = options;
  const storageKey = `image-studio:3:${endpoint}:${options.productId ?? ""}`;
  const api = useMemo(() => createApi(endpoint), [endpoint]);
  const [config, setConfig] = useState<StudioConfig | null>(null);
  const [loadError, setLoadError] = useState<StudioErrorCode | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<WizardState>(INITIAL);
  const [upload, setUpload] = useState<{ previewUrl: string } | null>(null);
  const [error, setError] = useState<StudioErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const lifetime = useRef(new AbortController());
  const uploadRun = useRef(0);
  const onError = useRef(options.onError);
  onError.current = options.onError;

  const patch = useCallback((change: Partial<WizardState>) => setState((s) => ({ ...s, ...change })), []);
  const fail = useCallback((reason: unknown): StudioErrorCode => {
    const code = reason instanceof ApiError ? reason.code : "internal";
    onError.current?.({ code });
    return code;
  }, []);

  /** Überträgt den Stand eines Jobs auf alle zugehörigen Bilder. */
  const applyJob = useCallback((job: ImagesJob) => {
    const update = (shot: Shot): Shot => {
      const variant = shot.jobId === job.id ? job.variants[shot.index ?? 0] : undefined;
      if (!variant) return shot;
      const { status, step, error: variantError, result } = variant;
      return { ...shot, variant: { status, step, error: variantError, result } };
    };
    setState((s) => {
      const shots = s.shots.map(update);
      // Frisch fertige Varianten sind vorausgewählt, abwählen geht schneller als suchen.
      // Fertiger Zuschnitt: das Ausgangsbild wird abgewählt, beide Auswahlen lassen sich ändern.
      const fresh: string[] = [];
      const dropped: string[] = [];
      shots.forEach((shot, i) => {
        if (shot.variant?.result && !s.shots[i]?.variant?.result) {
          fresh.push(shot.variant.result.assetId);
          if (shot.crop) dropped.push(shot.crop.baseAssetId);
        }
      });
      return {
        ...s,
        versions: s.versions.map(update),
        shots,
        selected: fresh.length
          ? [...new Set([...s.selected.filter((id) => !dropped.includes(id)), ...fresh])]
          : s.selected,
      };
    });
  }, []);

  const follow = useCallback(
    async (jobId: string, signal: AbortSignal) => {
      try {
        await api.follow(jobId, signal, applyJob);
      } catch (reason) {
        if (signal.aborted) return;
        const code = fail(reason);
        const stop = (shot: Shot): Shot =>
          shot.jobId === jobId && isRunning(shot)
            ? { ...shot, variant: { status: "failed", error: code === "offline" ? "timeout" : code } }
            : shot;
        setState((s) => ({ ...s, versions: s.versions.map(stop), shots: s.shots.map(stop) }));
      }
    },
    [api, applyJob, fail],
  );

  // Konfiguration laden und eine begonnene Sitzung nach dem Neuladen fortsetzen
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setLoadError(null);
    api
      .config(controller.signal)
      .then((loaded) => {
        const saved = readSaved(storageKey);
        const start = saved ?? INITIAL;
        const known = (lookId: string | undefined) => loaded.looks.some((look) => look.id === lookId);
        const lookId = [start.lookId, defaultLook].find(known) ?? loaded.looks[0]?.id;
        setState({ ...start, lookId });
        setConfig(loaded);
        const running = [...start.versions, ...start.shots].filter(isRunning);
        for (const jobId of new Set(running.map((shot) => shot.jobId))) {
          if (jobId) void follow(jobId, controller.signal);
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setLoadError(fail(reason));
      });
    return () => controller.abort();
  }, [api, attempt, defaultLook, fail, follow, storageKey]);

  useEffect(() => {
    if (config) save(storageKey, state);
  }, [config, state, storageKey]);

  const current = state.versions.find((shot) => shot.id === state.currentId) ?? state.versions.at(-1);
  const approved = state.versions.find((shot) => shot.id === state.approvedId)?.variant?.result;
  const maxVariants = config?.limits.maxVariants ?? 8;

  const choosePhoto = async (file: File) => {
    setError(null);
    if (!ACCEPTED.includes(file.type)) {
      onError.current?.({ code: "unsupported-image" });
      return setError("unsupported-image");
    }
    const run = ++uploadRun.current;
    const previewUrl = URL.createObjectURL(file);
    setUpload({ previewUrl });
    try {
      const photoAssetId = await api.upload(file);
      if (run !== uploadRun.current) return;
      setState((s) => ({
        ...INITIAL,
        photoAssetId,
        lookId: s.lookId,
        aspectRatio: s.aspectRatio,
      }));
    } catch (reason) {
      if (run === uploadRun.current) setError(fail(reason));
    } finally {
      if (run === uploadRun.current) setUpload(null);
      URL.revokeObjectURL(previewUrl);
    }
  };

  const common = () => ({
    lookId: state.lookId!,
    aspectRatio: state.aspectRatio,
    locale,
    ...(state.photoAssetId ? { photoAssetId: state.photoAssetId } : {}),
  });

  /** Startet einen Job und meldet, ob er angenommen wurde. */
  const submit = async (request: Parameters<typeof api.start>[0], accept: (job: ImagesJob) => void) => {
    setSubmitting(true);
    setError(null);
    try {
      const job = await api.start(request);
      accept(job);
      void follow(job.id, lifetime.current.signal);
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
    setState((s) => ({ ...s, step: 2, versions: [...s.versions, shot], currentId: shot.id }));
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
    const drop = (job: ImagesJob) => {
      setState((s) => ({ ...s, versions: s.versions.filter((shot) => shot.id !== id) }));
      addVersion(text)(job);
    };
    await submit(
      previous
        ? { ...common(), task: "refine", baseAssetId: previous.assetId, texts: [text] }
        : { ...common(), task: "proposal", texts: [text] },
      drop,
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
        setState((s) => ({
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
        setState((s) => ({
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
        setState((s) => ({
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
    loadError,
    reload: () => setAttempt((n) => n + 1),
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
    reset: () => setState((s) => ({ ...INITIAL, lookId: s.lookId, aspectRatio: s.aspectRatio })),
  };
}

export type Wizard = ReturnType<typeof useWizard>;

function readSaved(key: string): WizardState | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as WizardState | null;
    return saved && Array.isArray(saved.versions) && Array.isArray(saved.shots) ? { ...INITIAL, ...saved } : null;
  } catch {
    return null;
  }
}
function save(key: string, state: WizardState) {
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Privater Modus oder voller Speicher: Das Studio läuft ohne Wiederherstellung weiter
  }
}
