import type {
  ErrorCode,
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

export type Api = ReturnType<typeof createApi>;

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
  const write = async <T>(method: "POST" | "PUT", path: string, body: unknown, keepalive = false) =>
    (
      await send(root + path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        keepalive,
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
    sessions: (query: Record<string, string>, signal: AbortSignal) =>
      get<SessionPage>(`/sessions?${new URLSearchParams(query)}`, signal),
    /** keepalive: Die Anfrage geht auch dann noch raus, wenn der Nutzer die Seite gerade schließt. */
    saveSession: (id: string, session: SessionWrite, keepalive: boolean) =>
      write<{ updatedAt: number }>("PUT", `/sessions/${id}`, session, keepalive),
    async upload(file: Blob): Promise<string> {
      const ticket = await write<UploadTicket>("POST", "/uploads", { contentType: file.type, size: file.size });
      const { url, method, headers } = ticket.upload;
      await send(absolute(url), { method, headers, body: file });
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
        await new Promise((done) => setTimeout(done, wait));
        signal.throwIfAborted();
      }
    },
  };
}
