import type {
  ErrorCode,
  IdeasRequest,
  IdeasResponse,
  ImagesJob,
  ImagesRequest,
  PreviewWidth,
  SessionPage,
  SessionsRequest,
  SessionWrite,
  StudioConfig,
  UploadRequest,
  UploadTicket,
} from "../contract/index.js";

export type StudioErrorCode = ErrorCode | "offline";

/** Auch ein eigener Client wirft diesen Fehler, damit das Studio die passende Meldung zeigt. */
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

/**
 * Der Weg zum Server. Eine Adresse genügt für den mitgelieferten Handler. Mit einem eigenen Client laufen die
 * Aufrufe z. B. über tRPC, die passenden Gegenstücke liefert `createImageStudio(…).as(user)`.
 */
export type StudioClient = {
  /** Unterscheidet gemerkte Durchläufe verschiedener Studios im Browser. */
  id: string;
  config(signal: AbortSignal): Promise<StudioConfig>;
  createUpload(request: UploadRequest): Promise<UploadTicket>;
  startImages(request: ImagesRequest): Promise<ImagesJob>;
  job(jobId: string, signal: AbortSignal): Promise<ImagesJob>;
  /** Ideen passend zum Bild. Ohne diese Funktion gelten die festen aus den Texten. */
  ideas?(request: IdeasRequest, signal: AbortSignal): Promise<IdeasResponse>;
  sessions(request: SessionsRequest, signal: AbortSignal): Promise<SessionPage>;
  /** leaving: Der Nutzer schließt gerade die Seite, die Anfrage soll trotzdem noch rausgehen. */
  saveSession(id: string, session: SessionWrite, leaving: boolean): Promise<{ updatedAt: number }>;
  /** Adressen für <img>, deshalb ohne Promise. */
  lookUrl(lookId: string): string;
  previewUrl(assetId: string, width: PreviewWidth): string;
  /** Bezugspunkt für relative Adressen vom Server. Standard: die aktuelle Seite. */
  baseUrl?: string;
  /** Abstand zwischen zwei Abfragen eines laufenden Auftrags. */
  pollMs?: number;
};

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

/** Spricht mit dem mitgelieferten Handler. */
export function httpClient(endpoint: string): StudioClient {
  const root = endpoint.replace(/\/+$/, "");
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

  return {
    id: endpoint,
    baseUrl: root,
    lookUrl: (lookId) => `${root}/looks/${encodeURIComponent(lookId)}`,
    previewUrl: (assetId, width) => `${root}/assets/${assetId}?w=${width}`,
    config: (signal) => get("/config", signal),
    createUpload: (request) => write("POST", "/uploads", request),
    startImages: (request) => write("POST", "/jobs", request),
    job: (jobId, signal) => get(`/jobs/${jobId}`, signal),
    ideas: (request, signal) => write("POST", "/ideas", request, { signal }),
    sessions: ({ productId, archived, after }, signal) => {
      const query = new URLSearchParams({
        ...(productId == null ? {} : { product: productId }),
        ...(archived ? { archived: "1" } : {}),
        ...(after ? { after } : {}),
      });
      return get(`/sessions?${query}`, signal);
    },
    saveSession: (id, session, leaving) => write("PUT", `/sessions/${id}`, session, { keepalive: leaving }),
  };
}

export type Api = ReturnType<typeof createApi>;

export function createApi(endpoint: string | StudioClient) {
  const client = typeof endpoint === "string" ? httpClient(endpoint) : endpoint;
  /** Der Server nennt Pfade relativ zu seiner eigenen Adresse, der Speicher auch vollständige URLs. */
  const absolute = (url: string) => new URL(url, new URL(client.baseUrl ?? "", window.location.href)).href;

  return {
    id: client.id,
    absolute,
    lookUrl: (lookId: string) => client.lookUrl(lookId),
    previewUrl: (assetId: string, width: PreviewWidth) => client.previewUrl(assetId, width),
    config: (signal: AbortSignal) => client.config(signal),
    start: (request: Omit<ImagesRequest, "idempotencyKey">) =>
      client.startImages({ ...request, idempotencyKey: crypto.randomUUID() }),
    ideas: async (request: IdeasRequest): Promise<IdeasResponse> =>
      client.ideas ? client.ideas(request, AbortSignal.timeout(IDEAS_LIMIT_MS)) : { ideas: [] },
    sessions: (request: SessionsRequest, signal: AbortSignal) => client.sessions(request, signal),
    saveSession: (id: string, session: SessionWrite, leaving: boolean) => client.saveSession(id, session, leaving),
    /** Meldet über onProgress den Anteil, der schon übertragen ist (0 bis 1). */
    async upload(file: Blob, onProgress: (share: number) => void): Promise<string> {
      const ticket = await client.createUpload({ contentType: file.type, size: file.size });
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
        let wait = client.pollMs ?? POLL_MS;
        try {
          const job = await client.job(jobId, signal);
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
