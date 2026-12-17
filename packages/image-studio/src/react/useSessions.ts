import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AspectRatio, StudioConfig } from "../contract/index.js";
import { ApiError, createApi, type StudioClient, type StudioErrorCode } from "./api.js";
import { createBackend } from "./session-backend.js";
import { createSessionStore, type SessionList, type SessionStore } from "./session-store.js";

type Loaded = { config: StudioConfig; store: SessionStore };

/** Lädt Konfiguration und Durchläufe. */
export function useSessions(options: {
  endpoint: string | StudioClient;
  productId?: string;
  resumeLatest: boolean;
  /** Format des ersten Durchlaufs. */
  aspectRatio: AspectRatio;
  onError?: (error: { code: StudioErrorCode }) => void;
}) {
  const { endpoint, resumeLatest } = options;
  const productId = options.productId ?? null;
  const api = useMemo(() => createApi(endpoint), [endpoint]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<StudioErrorCode | null>(null);
  const [attempt, setAttempt] = useState(0);

  const aspectRatio = useRef(options.aspectRatio);
  aspectRatio.current = options.aspectRatio;
  const onError = useRef(options.onError);
  onError.current = options.onError;
  const fail = useCallback((reason: unknown): StudioErrorCode => {
    const code = reason instanceof ApiError ? reason.code : "internal";
    onError.current?.({ code });
    return code;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let store: SessionStore | undefined;
    setLoadError(null);
    setLoaded(null);
    const start = async () => {
      const config = await api.config(signal);
      signal.throwIfAborted();
      store = createSessionStore({
        backend: createBackend(api, config, productId),
        follow: api.follow,
        productId,
        openKey: `image-studio:open:${JSON.stringify([api.id, productId])}`,
        settingsKey: `image-studio:settings:${JSON.stringify([api.id, config.sessions.scope])}`,
        resumeLatest,
        aspectRatio: aspectRatio.current,
        onError: fail,
      });
      await store.load();
      signal.throwIfAborted();
      setLoaded({ config, store });
    };
    start().catch((reason: unknown) => {
      if (!signal.aborted) setLoadError(fail(reason));
    });

    const leave = () => store?.leave();
    const onVisibility = () => (document.hidden ? leave() : void store?.refresh());
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onVisibility);
      controller.abort();
      store?.stop();
    };
  }, [api, attempt, fail, productId, resumeLatest]);

  const list = useSyncExternalStore(
    loaded?.store.subscribe ?? subscribeNothing,
    loaded?.store.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  );
  return { api, fail, loadError, reload: () => setAttempt((n) => n + 1), ...(loaded ?? {}), list };
}

const subscribeNothing = () => () => {};
const emptySnapshot = (): SessionList | null => null;
