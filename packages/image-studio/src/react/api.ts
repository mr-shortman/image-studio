import type {
  ErrorCode,
  IdeasRequest,
  IdeasResponse,
  ImagesJob,
  ImagesRequest,
  PreviewWidth,
  SessionPage,
  SessionWrite,
  StudioConfig,
  UploadTicket,
} from "../contract/index.js";

export type StudioErrorCode = ErrorCode | "offline";

export class ApiError extends Error {
  readonly code: StudioErrorCode;
  constructor(code: StudioErrorCode) {
    super(code);
    this.name = "ApiError";
    this.code = code;
  }
}

const POLL_MS = 900;
const OFFLINE_POLL_MS = 5000;
/** Länger lohnt sich das Warten nicht, dann gelten die festen Ideen. */
const IDEAS_LIMIT_MS = 15_000;

export type Api = ReturnType<typeof createApi>;

/**
 * Wartet bis zur nächsten Abfrage. Browser bremsen Timer in Tabs im Hintergrund stark aus. Wer zurückkommt oder wieder
 * Verbindung hat, soll den neuen Stand deshalb sofort sehen.
 */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", onVisibility);
      resolve();
    };
    const onVisibility = () => !document.hidden && done();
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
    document.addEventListener("visibilitychange", onVisibility);
  });
}

/** XMLHttpRequest, weil fetch den Fortschritt beim Hochladen nicht meldet. */
function sendFile(
  url: string,
  options: { method: string; headers: Record<string, string>; body: Blob; onProgress: (share: number) => void },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(options.method, url);
    for (const [name, value] of Object.entries(options.headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total > 0) options.onProgress(loaded / total);
    };
    request.onerror = request.onabort = request.ontimeout = () => reject(new ApiError("offline"));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve();
      let code: ErrorCode = "internal";
      try {
        code = (JSON.parse(request.responseText) as { error?: ErrorCode }).error ?? code;
      } catch {
        // Der Speicher antwortet nicht unbedingt mit JSON
      }
      reject(new ApiError(code));
    };
    request.send(options.body);
  });
}

export function createApi(endpoint: string) {
  const root = endpoint.replace(/\/+$/, "");

  async function send(url: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      throw new ApiError("offline");
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: ErrorCode } | null;
      throw new ApiError(body?.error ?? "internal");
    }
    return response;
  }
  const get = async <T>(path: string, signal: AbortSignal) =>
    (await send(root + path, { signal })).json() as Promise<T>;
  const write = async <T>(method: "POST" | "PUT", path: string, body: unknown, init: RequestInit = {}) =>
    (
      await send(root + path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        ...init,
      })
    ).json() as Promise<T>;
  /** Der Server nennt Pfade relativ zu seiner eigenen Adresse, der Speicher auch vollständige URLs. */
  const absolute = (url: string) => new URL(url, new URL(root, window.location.href)).href;

  return {
    absolute,
    lookUrl: (lookId: string) => `${root}/looks/${encodeURIComponent(lookId)}`,
    previewUrl: (assetId: string, width: PreviewWidth) => `${root}/assets/${assetId}?w=${width}`,
    config: (signal: AbortSignal) => get<StudioConfig>("/config", signal),
    start: (request: Omit<ImagesRequest, "idempotencyKey">) =>
      write<ImagesJob>("POST", "/jobs", { ...request, idempotencyKey: crypto.randomUUID() }),
    ideas: (request: IdeasRequest) =>
      write<IdeasResponse>("POST", "/ideas", request, { signal: AbortSignal.timeout(IDEAS_LIMIT_MS) }),
    sessions: (query: Record<string, string>, signal: AbortSignal) =>
      get<SessionPage>(`/sessions?${new URLSearchParams(query)}`, signal),
    /** keepalive: Die Anfrage geht auch dann noch raus, wenn der Nutzer die Seite gerade schließt. */
    saveSession: (id: string, session: SessionWrite, keepalive: boolean) =>
      write<{ updatedAt: number }>("PUT", `/sessions/${id}`, session, { keepalive }),
    /** Meldet über onProgress den Anteil, der schon übertragen ist (0 bis 1). */
    async upload(file: Blob, onProgress: (share: number) => void): Promise<string> {
      const ticket = await write<UploadTicket>("POST", "/uploads", { contentType: file.type, size: file.size });
      const { url, method, headers } = ticket.upload;
      await sendFile(absolute(url), { method, headers, body: file, onProgress });
      return ticket.assetId;
    },
    /**
     * Fragt einen Job ab, bis er fertig ist. Ohne Verbindung wird weiter versucht: Der Server arbeitet
     * auch ohne uns, ein zugeklappter Laptop darf kein Bild kosten.
     */
    async follow(jobId: string, signal: AbortSignal, onChange: (job: ImagesJob) => void): Promise<void> {
      for (;;) {
        let wait = POLL_MS;
        try {
          const job = await get<ImagesJob>(`/jobs/${jobId}`, signal);
          onChange(job);
          if (job.status !== "running") return;
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== "offline") throw error;
          wait = OFFLINE_POLL_MS;
        }
        await pause(wait);
        signal.throwIfAborted();
      }
    },
  };
}
