import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  ASPECT_RATIOS,
  CONTRACT_VERSION,
  CROP_RATIOS,
  IDEA_KINDS,
  LOCALES,
  OWN_LOOK,
  PREVIEW_WIDTHS,
  TASKS,
  applyJob,
  failJob,
  runningJobs,
  type ErrorCode,
  type IdeaKind,
  type IdeasRequest,
  type IdeasResponse,
  type ImagesJob,
  type ImagesRequest,
  type Look,
  type PreviewWidth,
  type Review,
  type Session,
  type SessionPage,
  type SessionState,
  type SessionsRequest,
  type SessionWrite,
  type Shot,
  type StudioConfig,
  type StudioResult,
  type UploadRequest,
  type UploadTicket,
  type Variant,
  type VariantStep,
} from "../contract/index.js";
import { buildCanvas, composeExtended, cropBytes, extendPlain, planCrop, TRANSITION_TOLERANCE } from "./crop.js";
import type { StudioDatabase } from "./database.js";
import { StudioError } from "./errors.js";
import { checkImage, forModel, preview } from "./images.js";
import { framingFlaws, type FramingFlaw } from "./framing.js";
import type { GenerateInput, ImageModel, ProductBox, TokenUsage } from "./model.js";
import { buildExtendPrompt, buildPrompt, type ReviewExtension } from "./prompts.js";
import { sessionSchema } from "./session-schema.js";
import type { StudioStorage } from "./storage.js";

export type StudioUser = { tenantId: string };

/** Ein angenommener Auftrag für die Warteschlange des Hosts. Reines JSON. */
export type ImagesTask = { tenantId: string; jobId: string; request: ImagesRequest };

/** Verbrauch eines Bildes, Korrekturen und Kontrollen eingerechnet. Reines Zuschneiden meldet nichts. */
export type ImageUsage = {
  tenantId: string;
  jobId: string;
  /** Stelle im Auftrag. jobId und index zusammen sind eindeutig. */
  index: number;
  task: ImagesRequest["task"];
  model: string;
  ok: boolean;
  /** Begonnene Aufrufe des Bildmodells. */
  modelCalls: number;
  /** Geschätzt nach `costPerImageUsd`. Aufrufe, die der Anbieter abgelehnt hat, kosten nichts. */
  costUsd: number;
  tokens: TokenUsage;
};

export type ImageStudioOptions = {
  /** Pfad, unter dem der Handler eingehängt ist, z. B. "/api/image-studio". */
  basePath: string;
  looks: Look[];
  storage: StudioStorage;
  model: ImageModel;
  /** Speichert die Durchläufe der Nutzer, z. B. `postgresDatabase`. Ohne bleiben sie im Browser des Nutzers. */
  database?: StudioDatabase;
  /**
   * Wer darf das Studio benutzen? null lehnt die Anfrage ab. `false` schaltet `fetch` ganz ab, wenn der Host nur
   * `as` und `run` verwendet und den Zugriff selbst prüft.
   */
  authorize: ((request: Request) => Promise<StudioUser | null> | StudioUser | null) | false;
  limits?: { maxVariants?: number; dailyBudgetUsd?: number; maxUploadBytes?: number };
  /** Zeigt im Studio geschätzte Kosten an. */
  showCosts?: boolean;
  /** Hält serverlose Laufzeiten am Leben, bis ein Job fertig ist (in Next.js: after). */
  waitUntil?: (work: Promise<unknown>) => void;
  /**
   * Übergibt Aufträge an eine Warteschlange, statt sie in diesem Prozess auszuführen. Der Worker ruft dann `run` auf.
   * Er muss innerhalb von fünf Minuten beginnen, danach gilt der Auftrag als gescheitert.
   */
  enqueue?: (task: ImagesTask) => Promise<void>;
  /** Wird nach jedem Bild aufgerufen, für das ein Modell lief. Fehler darin gehen an `onError`. */
  onUsage?: (usage: ImageUsage) => Promise<void> | void;
  onError?: (error: unknown) => void;
};

export type StudioImage = { bytes: Uint8Array; contentType: string };

/**
 * Alle Funktionen des Studios für einen Mandanten, z. B. für tRPC. Die Zugriffsprüfung ist Sache des Aufrufers.
 * Eingaben werden geprüft, Fehler sind `StudioError`.
 */
export type StudioOperations = {
  config(): StudioConfig;
  look(lookId: string): Promise<StudioImage>;
  createUpload(request: UploadRequest): Promise<UploadTicket>;
  startImages(request: ImagesRequest): Promise<ImagesJob>;
  job(jobId: string): Promise<ImagesJob>;
  /** Fragt das Modell direkt in diesem Prozess, auch wenn `enqueue` gesetzt ist. */
  ideas(request: IdeasRequest): Promise<IdeasResponse>;
  sessions(query?: SessionsRequest): Promise<SessionPage>;
  saveSession(sessionId: string, session: SessionWrite): Promise<{ updatedAt: number }>;
  asset(assetId: string, width?: PreviewWidth): Promise<StudioImage>;
};

export type ImageStudioHandler = {
  fetch: (request: Request) => Promise<Response>;
  as: (user: StudioUser) => StudioOperations;
  /** Führt einen Auftrag aus `enqueue` aus. Was schon fertig ist, wird nicht noch einmal erzeugt. */
  run: (task: ImagesTask) => Promise<void>;
};

const MAX_TEXT = 500;
const JOB_TIMEOUT_MS = 5 * 60_000;
const PARALLEL_IMAGES = 6;
const SESSIONS_PER_PAGE = 50;
/** Von den Varianten werden drei eingeplant, der Rest steht als Vorschlag darunter. */
const IDEAS = { wishes: 4, variants: 6 } as const satisfies Record<IdeaKind, number>;
const MAX_IDEA_LENGTH = 100;

const id = z.uuid();
export const uploadSchema: z.ZodType<UploadRequest, UploadRequest> = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive(),
});
const cropFrameSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
});
export const imagesSchema: z.ZodType<ImagesRequest, ImagesRequest> = z
  .object({
    idempotencyKey: id,
    task: z.enum(TASKS),
    lookId: z.string(),
    backgroundAssetId: id.optional(),
    aspectRatio: z.enum(CROP_RATIOS),
    locale: z.enum(LOCALES),
    photoAssetId: id.optional(),
    baseAssetId: id.optional(),
    texts: z.array(z.string().trim().max(MAX_TEXT)).min(1),
    crop: cropFrameSchema.optional(),
    sessionId: id.optional(),
  })
  .refine((body) => body.task === "variants" || body.texts.length === 1, "Nur Varianten erzeugen mehrere Bilder")
  .refine((body) => body.task === "proposal" || body.baseAssetId, "Ausgangsbild fehlt")
  .refine((body) => body.task !== "refine" || body.texts[0], "Änderungswunsch fehlt")
  .refine((body) => body.task !== "proposal" || body.photoAssetId || body.texts[0], "Foto oder Beschreibung fehlt")
  .refine(
    (body) => body.task !== "proposal" || body.lookId !== OWN_LOOK || body.backgroundAssetId,
    "Eigener Hintergrund fehlt",
  )
  .refine((body) => body.task !== "crop" || body.crop, "Zuschnitt braucht einen Rahmen")
  .refine((body) => body.task === "crop" || !body.crop, "Rahmen gibt es nur beim Zuschnitt")
  .refine((body) => body.task !== "crop" || (body.texts.length === 1 && !body.texts[0]), "Zuschnitt erwartet einen leeren Wunsch")
  .refine(
    (body) => body.task === "crop" || (ASPECT_RATIOS as readonly string[]).includes(body.aspectRatio),
    "Zusatzformate gibt es nur beim Zuschnitt",
  );

export const ideasSchema: z.ZodType<IdeasRequest, IdeasRequest> = z.object({ kind: z.enum(IDEA_KINDS), assetId: id, locale: z.enum(LOCALES) });

/** Wovor das Produkt steht: eine Stimmung des Hosts oder der eigene Hintergrund des Nutzers. */
type Setting = Pick<StudioResult["recipe"], "look" | "backgroundAssetId">;

/** Was der Server je Bild zusätzlich zu den Wünschen merkt. Bilder von früher haben keine Kulisse gespeichert. */
type ResultMeta = { origin: StudioResult["origin"]; review?: Review; setting?: Setting };

/** Ein Versuch des Modells. assetId fehlt, solange das Bild noch nicht abgelegt ist. */
type Candidate = { image: Buffer; assetId?: string; review?: Review; box?: ProductBox };

/** Meldet einen Zwischenstand. Gespeichert wird er nebenbei. */
type Progress = (change: Pick<Variant, "step" | "previewAssetId">) => void;

/** Was alle Bilder eines Auftrags gemeinsam haben. */
type Sources = {
  photo?: Buffer;
  /** Kulisse oder Ausgangsbild. */
  base: Buffer;
  /** Der eigene Hintergrund, damit die Kontrolle ihn nicht bemängelt. */
  background?: Buffer;
  setting: Setting;
  wishes: string[];
  meta: ResultMeta | null;
};

const cursorSchema = z
  .string()
  .regex(/^\d{1,15}_/)
  .transform((cursor) => ({ updatedAt: Number(cursor.split("_")[0]), id: cursor.slice(cursor.indexOf("_") + 1) }))
  .pipe(z.object({ updatedAt: z.number(), id }));

type StoredJob = { updatedAt: number; job: ImagesJob };

export function createImageStudio(options: ImageStudioOptions): ImageStudioHandler {
  const { storage, model, database, authorize } = options;
  if (authorize !== false && typeof authorize !== "function") {
    throw new Error("image-studio: 'authorize' fehlt. Ohne Zugriffsprüfung startet der Handler nicht.");
  }
  if (options.looks.some((look) => look.id === OWN_LOOK)) {
    throw new Error(`image-studio: Die id "${OWN_LOOK}" ist für den eigenen Hintergrund des Nutzers reserviert.`);
  }
  const basePath = options.basePath.replace(/\/+$/, "");
  const maxUploadBytes = options.limits?.maxUploadBytes ?? 25 * 1024 * 1024;
  const maxVariants = options.limits?.maxVariants ?? 8;
  const dailyBudget = options.limits?.dailyBudgetUsd ?? 5;
  const looks = new Map(options.looks.map((look) => [look.id, look]));
  const lookPreviews = new Map<string, Promise<Buffer>>();
  const report = options.onError ?? ((error: unknown) => console.error("[image-studio]", error));
  const imageSlots = limiter(PARALLEL_IMAGES);

  const config: Omit<StudioConfig, "sessions"> = {
    contractVersion: CONTRACT_VERSION,
    looks: options.looks.map(({ setImage: _, ...look }) => look),
    limits: { maxVariants, maxUploadBytes, maxTextLength: MAX_TEXT },
    demo: model.demo ?? false,
    ...(options.showCosts && !model.demo ? { costPerImageUsd: model.costPerImageUsd } : {}),
  };

  // ---------------------------------------------------------------- Speicher

  async function readJson<T>(key: string): Promise<T | null> {
    const object = await storage.get(key);
    return object ? (JSON.parse(object.bytes.toString("utf8")) as T) : null;
  }
  const toJson = (value: unknown) => Buffer.from(JSON.stringify(value));
  const writeJson = (key: string, value: unknown) => storage.put(key, toJson(value), "application/json");

  const jobKey = (tenant: string, jobId: string) => `${tenant}/jobs/${jobId}`;
  const assetKey = (tenant: string, assetId: string) => `${tenant}/assets/${assetId}`;
  const previewKey = (tenant: string, assetId: string, width: PreviewWidth) => `${tenant}/previews/${assetId}-${width}`;
  /** Wünsche, die zu einem Bild geführt haben. Die Kontrolle darf sie nicht als Fehler melden. */
  const wishesKey = (tenant: string, assetId: string) => `${tenant}/wishes/${assetId}`;
  /** Herkunft, Befund und Kulisse eines Bildes. Was daraus entsteht, übernimmt sie. */
  const metaKey = (tenant: string, assetId: string) => `${tenant}/meta/${assetId}`;

  /** Zum selben Bild wird das Modell je Art und Sprache nur einmal nach Ideen gefragt. */
  const ideasKey = (tenant: string, { assetId, kind, locale }: IdeasRequest) =>
    `${tenant}/ideas/${assetId}-${kind}-${locale}`;

  async function loadAsset(tenant: string, assetId: string) {
    const asset = await storage.get(assetKey(tenant, assetId));
    if (!asset) throw new StudioError("not-found");
    return asset;
  }
  const renderPreview = async (original: Uint8Array, width: PreviewWidth): Promise<StudioImage> => ({
    bytes: await preview(original, width),
    contentType: "image/webp",
  });
  /** Schlägt das fehl, wird die Vorschau beim nächsten Mal eben neu berechnet. */
  const keepPreview = (tenant: string, assetId: string, width: PreviewWidth, { bytes, contentType }: StudioImage) =>
    storage.put(previewKey(tenant, assetId, width), bytes, contentType).catch(report);

  /** Vorschauen entstehen einmal und liegen dann fertig da. Das Original ist oft mehrere MB groß. */
  async function loadPreview(tenant: string, assetId: string, width: PreviewWidth): Promise<StudioImage> {
    const known = await storage.get(previewKey(tenant, assetId, width));
    if (known) return known;
    const image = await renderPreview((await loadAsset(tenant, assetId)).bytes, width);
    const keeping = keepPreview(tenant, assetId, width, image);
    options.waitUntil?.(keeping);
    return image;
  }
  /** Der Browser zeigt nur Vorschauen. Zu einem neuen Bild liegen sie schon bereit, wenn er danach fragt. */
  async function storeImage(tenant: string, assetId: string, image: Buffer): Promise<void> {
    await Promise.all([
      storage.put(assetKey(tenant, assetId), image, "image/png"),
      ...PREVIEW_WIDTHS.map(async (width) => keepPreview(tenant, assetId, width, await renderPreview(image, width))),
    ]);
  }

  const saveJob = (tenant: string, job: ImagesJob) =>
    writeJson(jobKey(tenant, job.id), { updatedAt: Date.now(), job } satisfies StoredJob);

  async function loadJob(tenant: string, jobId: string): Promise<ImagesJob> {
    const stored = await readJson<StoredJob>(jobKey(tenant, jobId));
    if (!stored) throw new StudioError("not-found");
    const { job, updatedAt } = stored;
    // Der Prozess ist vermutlich weg, der Client soll nicht ewig warten
    if (job.status === "running" && Date.now() - updatedAt > JOB_TIMEOUT_MS) {
      job.status = "failed";
      for (const variant of job.variants) {
        if (variant.status === "running") Object.assign(variant, { status: "failed", error: "timeout" });
      }
    }
    return job;
  }

  const codeOf = (error: unknown): ErrorCode => {
    if (error instanceof StudioError) {
      if (error.cause) report(error);
      return error.code;
    }
    report(error);
    return error instanceof Error && error.name === "TimeoutError" ? "timeout" : "internal";
  };

  /** Bucht auf das Tagesbudget. Liefert je Buchung, ob sie noch hineinpasst, Rückbuchungen passen immer. */
  const book = bundled(async (entries: { key: string; usd: number }[]) => {
    const spent = new Map<string, number>();
    for (const { key } of entries) {
      if (!spent.has(key)) spent.set(key, (await readJson<{ usd: number }>(key))?.usd ?? 0);
    }
    const fits = entries.map(({ key, usd }) => {
      const sum = spent.get(key)! + usd;
      if (usd > 0 && sum > dailyBudget) return false;
      spent.set(key, sum);
      return true;
    });
    await Promise.all([...spent].map(([key, usd]) => writeJson(key, { usd })));
    return fits;
  });

  /** Reserviert Kosten, bevor ein Modell aufgerufen wird. Die Rückgabe bucht sie wieder zurück. */
  async function reserveBudget(tenant: string, usd: number): Promise<() => Promise<unknown>> {
    if (usd === 0) return () => Promise.resolve();
    const key = `${tenant}/budget/${new Date().toISOString().slice(0, 10)}`;
    if (!(await book({ key, usd }))) throw new StudioError("budget-exceeded");
    return () => book({ key, usd: -usd });
  }

  // ------------------------------------------------------------------ Uploads

  async function createUpload(tenant: string, input: UploadRequest): Promise<UploadTicket> {
    const body = check(uploadSchema, input);
    if (body.size > maxUploadBytes) throw new StudioError("image-too-large");
    const assetId = randomUUID();
    const direct = await storage.createUpload?.(assetKey(tenant, assetId), body.contentType);
    if (direct) return { assetId, upload: direct };
    await writeJson(`${tenant}/uploads/${assetId}`, body);
    return {
      assetId,
      upload: {
        url: `${basePath}/uploads/${assetId}`,
        method: "PUT",
        headers: { "content-type": body.contentType },
      },
    };
  }

  async function receiveUpload(tenant: string, assetId: string, request: Request) {
    const ticket = await readJson<z.infer<typeof uploadSchema>>(`${tenant}/uploads/${assetId}`);
    if (!ticket) throw new StudioError("not-found");
    const bytes = await readLimited(request, maxUploadBytes);
    await checkImage(bytes);
    const created = await storage.putIfAbsent(assetKey(tenant, assetId), bytes, ticket.contentType);
    if (!created) throw new StudioError("invalid-request");
  }

  // ------------------------------------------------------------------- Bilder

  function checkRequest(input: ImagesRequest): ImagesRequest {
    const body = check(imagesSchema, input);
    const known = body.lookId === OWN_LOOK || looks.has(body.lookId);
    if (!known || body.texts.length > maxVariants) throw new StudioError("invalid-request");
    return body;
  }

  async function startImages(tenant: string, tenantId: string, input: ImagesRequest): Promise<ImagesJob> {
    const body = checkRequest(input);

    let step: VariantStep = "generating";
    // Den Rahmen prüfen, bevor ein Auftrag entsteht: ungültige Zuschnitte werden abgelehnt, nicht bezahlt
    if (body.task === "crop") {
      const asset = await loadAsset(tenant, body.baseAssetId!);
      const plan = await planCrop(asset.bytes, body.crop!, body.aspectRatio);
      if (!plan.extended) step = "cropping";
    }

    // Der Schlüssel ist die Job-ID. Ein zweiter Klick bekommt denselben Job.
    const job: ImagesJob = {
      id: body.idempotencyKey,
      status: "running",
      variants: body.texts.map((text, index) => ({ index, text, status: "running", step })),
    };
    const stored = { updatedAt: Date.now(), job } satisfies StoredJob;
    const created = await storage.putIfAbsent(jobKey(tenant, job.id), toJson(stored), "application/json");
    if (!created) return loadJob(tenant, job.id);

    if (options.enqueue) {
      try {
        await options.enqueue({ tenantId, jobId: job.id, request: body });
      } catch (error) {
        // Derselbe Schlüssel soll nicht auf einen Auftrag warten, den niemand ausführt
        await saveJob(tenant, failed(job, "internal"));
        throw error;
      }
      return job;
    }
    const work = runImages(tenant, tenantId, job, body)
      .then(() => recordJob(tenant, tenantId, body.sessionId, job.id))
      .catch(report);
    options.waitUntil?.(work);
    return job;
  }

  async function loadSources(tenant: string, body: ImagesRequest): Promise<Omit<Sources, "wishes"> & { earlier: string[] }> {
    const load = async (assetId: string) => forModel((await loadAsset(tenant, assetId)).bytes);
    const { baseAssetId, photoAssetId } = body;
    const own = body.lookId === OWN_LOOK;
    const look = looks.get(body.lookId);
    const requested: Setting = {
      look: { id: body.lookId, version: look?.version ?? 1 },
      ...(own && body.backgroundAssetId ? { backgroundAssetId: body.backgroundAssetId } : {}),
    };
    if (body.task === "proposal") {
      const [photo, base] = await Promise.all([
        photoAssetId ? load(photoAssetId) : undefined,
        own ? load(body.backgroundAssetId!) : forModel(look!.setImage),
      ]);
      return { photo, base, background: own ? base : undefined, setting: requested, meta: null, earlier: [] };
    }

    const [photo, base, meta, earlier] = await Promise.all([
      photoAssetId ? load(photoAssetId) : undefined,
      // Der Zuschnitt arbeitet auf dem Original in voller Auflösung, nicht auf der Modellfassung
      body.task === "crop" ? loadAsset(tenant, baseAssetId!).then((asset) => asset.bytes) : load(baseAssetId!),
      readJson<ResultMeta>(metaKey(tenant, baseAssetId!)),
      readJson<string[]>(wishesKey(tenant, baseAssetId!)),
    ]);
    // Es gilt die Kulisse, in der das Ausgangsbild entstand. In Schritt 1 kann inzwischen eine andere gewählt sein
    const setting = meta?.setting ?? requested;
    // Hier braucht ihn nur noch die Kontrolle, sie kommt zur Not ohne aus
    const background = setting.backgroundAssetId
      ? await load(setting.backgroundAssetId).catch((error: unknown): undefined => {
          report(error);
        })
      : undefined;
    return { photo, base, background, setting, meta, earlier: earlier ?? [] };
  }

  async function run({ tenantId, jobId, request }: ImagesTask): Promise<void> {
    const tenant = tenantKey(tenantId);
    const body = checkRequest(request);
    const job = await loadJob(tenant, jobId);
    // Schon fertig oder so lange gewartet, dass der Nutzer bereits einen Fehler sieht
    if (job.status !== "running") return;
    await runImages(tenant, tenantId, job, body);
    await recordJob(tenant, tenantId, body.sessionId, jobId);
  }

  async function runImages(tenant: string, tenantId: string, job: ImagesJob, body: ImagesRequest) {
    const isOpen = (variant: Variant) => variant.status === "running";
    // Alle Bilder teilen einen Datensatz, jeder Schreibvorgang enthält den Stand von allen
    const interval = storage.writeIntervalMs ?? 0;
    const save = paced(() => saveJob(tenant, job), interval);
    // Die Frist zählt ab dem letzten Stand, und der Auftrag kann schon Minuten in der Warteschlange gelegen haben.
    // Deshalb einmal melden, dass es losgeht, mit Abstand zum Anlegen
    void delay(interval)
      .then(() => (job.variants.some(isOpen) ? save() : undefined))
      .catch(report);

    const loading = loadSources(tenant, body);
    // Sind alle Bilder schon fertig, wartet niemand darauf. Ein Fehler darf dann nicht den Prozess beenden
    loading.catch(() => {});

    await Promise.all(
      // Nach einem Neustart des Workers fehlen nur noch die offenen Bilder
      job.variants.filter(isOpen).map(async (variant) => {
        const meter = createMeter();
        // Ein Zwischenstand darf ein bezahltes Bild weder aufhalten noch scheitern lassen
        const progress: Progress = (change) => {
          Object.assign(variant, change);
          save().catch(report);
        };
        // Nach einem Neustart des Workers steht hier noch der Stand des abgebrochenen Versuchs
        Object.assign(variant, { step: variant.step === "cropping" ? "cropping" : "generating", previewAssetId: undefined });
        let outcome: Partial<Variant>;
        try {
          const { earlier, ...shared } = await loading;
          const sources = { ...shared, wishes: [...earlier, variant.text].filter(Boolean) };
          outcome = {
            status: "done",
            result: await imageSlots(() => createImage(tenant, body, sources, variant, meter, progress)),
          };
        } catch (error) {
          outcome = { status: "failed", error: codeOf(error) };
        }
        Object.assign(variant, outcome, { step: undefined });
        if (job.variants.some(isOpen)) {
          save().catch(report);
        } else {
          // Das letzte Bild schließt den Auftrag ab. Erst dieser Stand muss wirklich ankommen
          job.status = job.variants.some(({ status }) => status === "done") ? "done" : "failed";
          await save();
        }
        await reportUsage(tenantId, job.id, body.task, variant, meter);
      }),
    );
  }

  async function reportUsage(tenantId: string, jobId: string, task: ImagesRequest["task"], variant: Variant, meter: Meter) {
    if (meter.modelCalls === 0 || !options.onUsage) return;
    try {
      await options.onUsage({
        tenantId,
        jobId,
        index: variant.index,
        task,
        model: model.name,
        ok: variant.status === "done",
        modelCalls: meter.modelCalls,
        costUsd: meter.billedCalls * model.costPerImageUsd,
        tokens: meter.tokens,
      });
    } catch (error) {
      report(error);
    }
  }

  /** Ruft das Bildmodell auf und rechnet den Aufruf ab. */
  async function generate(tenant: string, meter: Meter, input: Omit<GenerateInput, "onTokens">): Promise<Buffer> {
    const refund = await reserveBudget(tenant, model.costPerImageUsd);
    meter.modelCalls++;
    try {
      const image = await model.generate({ ...input, onTokens: meter.add });
      meter.billedCalls++;
      return image;
    } catch (error) {
      const refused = error instanceof StudioError && (error.code === "busy" || error.code === "internal");
      if (refused) await refund().catch(report);
      else meter.billedCalls++;
      throw error;
    }
  }

  /**
   * Lässt ein Bild prüfen und legt es währenddessen schon ab. Der Nutzer sieht es so, bevor die Kontrolle fertig ist.
   * Wird korrigiert, bleibt das erste stehen, bis feststeht, welches besser ist.
   */
  async function examine(
    tenant: string,
    body: ImagesRequest,
    sources: Sources,
    image: Buffer,
    variant: Variant,
    meter: Meter,
    progress: Progress,
    extension?: ReviewExtension,
  ): Promise<Candidate> {
    if (!sources.photo || !model.review) return { image };
    const assetId = randomUUID();
    const [outcome] = await Promise.all([
      reviewImage(sources, image, body, meter, extension),
      storeImage(tenant, assetId, image).then(() =>
        progress({ step: "checking", previewAssetId: variant.previewAssetId ?? assetId }),
      ),
    ]);
    if (!outcome) return { image, assetId };
    const { box, added, missing } = outcome;
    return { image, assetId, review: { added, missing }, ...(box ? { box } : {}) };
  }

  async function createImage(
    tenant: string,
    body: ImagesRequest,
    sources: Sources,
    variant: Variant,
    meter: Meter,
    progress: Progress,
  ): Promise<StudioResult> {
    if (body.task === "crop") return createCrop(tenant, body, sources, variant, meter, progress);
    const { photo, base, setting, meta } = sources;
    const ownBackground = setting.backgroundAssetId !== undefined;
    // Nur der erste Vorschlag zeigt das ganze Produkt. Mittig nur in der Kulisse und ohne Wunsch wie „Platz rechts“
    const flaws = ({ box }: Candidate) =>
      body.task === "proposal" ? framingFlaws(box, { centred: !ownBackground && !variant.text }) : [];
    // Den Ausschnitt sieht der Nutzer selbst, als Hinweis erscheint er nicht. Er entscheidet aber über die Korrektur
    const score = (candidate: Candidate) => problems(candidate.review) + flaws(candidate).length;
    const attempt = async (rejected?: Review, framing?: FramingFlaw[]) => {
      const image = await generate(tenant, meter, {
        images: photo ? [photo, base] : [base],
        prompt: buildPrompt({
          task: body.task,
          hasPhoto: photo !== undefined,
          text: variant.text,
          ownBackground,
          rejected,
          framing,
        }),
        aspectRatio: body.aspectRatio,
      });
      return examine(tenant, body, sources, image, variant, meter, progress);
    };

    let best = await attempt();
    // Was schon am Ausgangsbild bemängelt wurde, findet die Kontrolle in allem wieder, was daraus entsteht. Dann
    // kostete jede Variante doppelt. Der Nutzer kennt den Befund und entscheidet selbst, ob er ein weiteres Bild will
    if (score(best) > 0 && problems(meta?.review) === 0) {
      progress({ step: "correcting" });
      // Scheitert der zweite Versuch, ist das erste Bild mit Hinweis besser als gar keins
      const second = await attempt(best.review, flaws(best)).catch((error: unknown) => {
        codeOf(error);
        return null;
      });
      if (second && score(second) < score(best)) best = second;
    }

    return storeResult(tenant, body, sources, {
      ...best,
      origin: model.demo ? "placeholder" : photo ? "ai-product" : "ai-full",
    });
  }

  /**
   * Zuschnitt. Weg A (Rahmen im Bild) schneidet ohne Modell aus dem Original aus. Weg B (Rahmen ragt
   * hinaus) legt eine graue Fläche an, das Modell schreibt nur den grauen Rand fort, und darüber kommt
   * der originale Bildteil mit weichem Übergang. Bei Befund oder schlechtem Übergang gibt es eine Korrektur.
   */
  async function createCrop(
    tenant: string,
    body: ImagesRequest,
    sources: Sources,
    variant: Variant,
    meter: Meter,
    progress: Progress,
  ): Promise<StudioResult> {
    const { photo, base, meta } = sources;
    const plan = await planCrop(base, body.crop!, body.aspectRatio);

    // Im Bild oder mit einfarbigem Rand geht es ohne Modell. Das kostet nichts
    const plain = plan.extended ? await extendPlain(base, plan) : await cropBytes(base, plan);
    if (plain) {
      return storeResult(tenant, body, sources, {
        image: plain,
        origin: meta?.origin ?? (photo ? "ai-product" : "ai-full"),
        review: meta?.review,
      });
    }

    // Was schon am Ausgangsbild bemängelt wurde, sitzt im unveränderten Originalteil. Eine Korrektur hilft dort nicht
    const known = meta?.review ?? { added: [], missing: [] };
    const canvas = await buildCanvas(base, plan);
    const seamFailed = (candidate: { deviation: number }) => !(candidate.deviation <= TRANSITION_TOLERANCE);
    const attempt = async (rejected?: Review, seam?: boolean): Promise<Candidate & { deviation: number }> => {
      const answer = await generate(tenant, meter, {
        images: photo ? [photo, canvas] : [canvas],
        prompt: buildExtendPrompt({ hasPhoto: photo !== undefined, seams: plan.seams, rejected, seam }),
        aspectRatio: body.aspectRatio,
        extend: { part: plan.part, seams: plan.seams },
      });
      const { image, deviation } = await composeExtended(answer, base, plan);
      // Mit sichtbarer Naht wird das Bild ohnehin verworfen, die Kontrolle wäre umsonst bezahlt
      if (seamFailed({ deviation })) return { image, deviation };
      const { review, ...candidate } = await examine(tenant, body, sources, image, variant, meter, progress, {
        seams: plan.seams,
        known: [...known.added, ...known.missing],
      });
      return { ...candidate, deviation, review: review && newInMargin(review, known) };
    };

    const score = (candidate: { deviation: number; review?: Review }) =>
      (seamFailed(candidate) ? 10_000 : 0) + candidate.deviation + problems(candidate.review) * 100;

    let best = await attempt();
    if (seamFailed(best) || problems(best.review) > 0) {
      progress({ step: "correcting" });
      // Scheitert der zweite Versuch, ist das erste Bild mit Hinweis besser als gar keins
      const second = await attempt(best.review, seamFailed(best)).catch((error: unknown) => {
        codeOf(error);
        return null;
      });
      if (second && score(second) < score(best)) best = second;
    }
    // Passt der ergänzte Rand auch nach der Korrektur nicht zum Original, ist das Ergebnis unbrauchbar
    if (seamFailed(best)) {
      throw new StudioError("internal", "Ergänzter Rand passt nicht zum Original", {
        // Mit Ursache landet der Fehler bei onError, sonst bliebe der bezahlte Fehlschlag unsichtbar
        cause: new Error(`Farbabweichung ${best.deviation.toFixed(1)}, erlaubt sind ${TRANSITION_TOLERANCE}`),
      });
    }

    return storeResult(tenant, body, sources, {
      image: best.image,
      assetId: best.assetId,
      origin: model.demo ? "placeholder" : photo ? "ai-product" : "ai-full",
      review: { added: [...known.added, ...(best.review?.added ?? [])], missing: known.missing },
      extended: true,
    });
  }

  /** Legt das Ergebnis ab und merkt sich Wünsche, Herkunft, Befund und Kulisse für alles, was daraus entsteht. */
  async function storeResult(
    tenant: string,
    body: ImagesRequest,
    { setting, wishes }: Sources,
    { image, review, ...options }: Candidate & { origin: StudioResult["origin"]; extended?: boolean },
  ): Promise<StudioResult> {
    const { width, height } = await sharp(image).metadata();
    const assetId = options.assetId ?? randomUUID();
    await Promise.all([
      options.assetId ? undefined : storeImage(tenant, assetId, image),
      writeJson(wishesKey(tenant, assetId), wishes),
      writeJson(metaKey(tenant, assetId), { origin: options.origin, review, setting } satisfies ResultMeta),
    ]);
    return {
      assetId,
      url: `${basePath}/assets/${assetId}`,
      width,
      height,
      mimeType: "image/png",
      origin: options.origin,
      ...(review && problems(review) > 0 ? { review } : {}),
      recipe: {
        task: body.task,
        ...setting,
        aspectRatio: body.aspectRatio,
        model: model.name,
        texts: wishes,
        ...(body.photoAssetId ? { photoAssetId: body.photoAssetId } : {}),
        ...(body.baseAssetId ? { baseAssetId: body.baseAssetId } : {}),
        ...(body.crop ? { crop: { ...body.crop, extended: options.extended ?? false } } : {}),
      },
    };
  }

  /** Fällt die Kontrolle aus, geht das Bild trotzdem an den Nutzer. Er prüft ohnehin selbst. */
  async function reviewImage(
    { photo, background, wishes }: Sources,
    result: Buffer,
    body: ImagesRequest,
    meter: Meter,
    extension?: ReviewExtension,
  ) {
    if (!photo || !model.review) return undefined;
    try {
      return await model.review({
        photo,
        result,
        background,
        wishes,
        locale: body.locale,
        extension,
        locate: body.task === "proposal",
        onTokens: meter.add,
      });
    } catch (error) {
      report(error);
      return undefined;
    }
  }

  // ------------------------------------------------------------------- Ideen

  /** Fragen, die gerade laufen. Ein zweiter Tab oder ein Neuladen wartet auf dieselbe Antwort, statt neu zu fragen. */
  const openIdeas = new Map<string, Promise<string[]>>();

  async function suggestIdeas(tenant: string, input: IdeasRequest): Promise<IdeasResponse> {
    const body = check(ideasSchema, input);
    if (!model.ideas) return { ideas: [] };
    const key = ideasKey(tenant, body);
    let open = openIdeas.get(key);
    if (!open) {
      open = findIdeas(tenant, key, body).finally(() => openIdeas.delete(key));
      openIdeas.set(key, open);
    }
    return { ideas: await open };
  }

  async function findIdeas(tenant: string, key: string, { kind, assetId, locale }: IdeasRequest): Promise<string[]> {
    const known = await readJson<string[]>(key);
    if (known) return known;
    const [asset, wishes] = await Promise.all([
      loadAsset(tenant, assetId),
      readJson<string[]>(wishesKey(tenant, assetId)),
    ]);
    await reserveBudget(tenant, model.costPerIdeasUsd ?? 0);
    const image = await forModel(asset.bytes);
    const answer = await model.ideas!({ kind, image, wishes: wishes ?? [], count: IDEAS[kind], locale });
    const usable = answer
      .map((idea) => idea.trim())
      .map((idea) => idea.charAt(0).toUpperCase() + idea.slice(1))
      .filter((idea) => idea && idea.length <= MAX_IDEA_LENGTH);
    const ideas = [...new Set(usable)].slice(0, IDEAS[kind]);
    // Auch „nichts Passendes“ ist eine Antwort. Sonst würde bei jedem Öffnen neu gefragt
    await writeJson(key, ideas);
    return ideas;
  }

  // --------------------------------------------------------------- Durchläufe

  /** Trägt inzwischen fertige Bilder ein. So stimmt der Stand auch, wenn der Browser längst zu ist. */
  async function withFinishedJobs(tenant: string, tenantId: string, session: Session): Promise<Session> {
    const open = runningJobs(session.state);
    if (!database || open.length === 0) return session;
    let state = session.state;
    for (const jobId of open) {
      const job = await loadJob(tenant, jobId).catch((error: unknown) => {
        if (error instanceof StudioError && error.code === "not-found") return null;
        throw error;
      });
      state = job ? applyJob(state, job) : failJob(state, jobId, "not-found");
    }
    if (runningJobs(state).length === open.length) return { ...session, state };
    const next = { ...session, state, updatedAt: Date.now() };
    // Hat der Nutzer in der Zwischenzeit etwas geändert, gilt sein Stand
    const saved = await database.saveSession(tenantId, next, { ifUpdatedAt: session.updatedAt });
    return saved ? next : ((await database.getSession(tenantId, session.id)) ?? next);
  }

  async function recordJob(tenant: string, tenantId: string, sessionId: string | undefined, jobId: string) {
    if (!sessionId) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const session = await database?.getSession(tenantId, sessionId);
      if (!session || !runningJobs(session.state).includes(jobId)) return;
      await withFinishedJobs(tenant, tenantId, session);
    }
  }

  function sessionDatabase(): StudioDatabase {
    if (!database) throw new StudioError("not-found");
    return database;
  }

  async function listSessions(tenant: string, tenantId: string, query: SessionsRequest): Promise<SessionPage> {
    const after = query.after === undefined ? undefined : check(cursorSchema, query.after);
    const rows = await sessionDatabase().listSessions({
      tenantId,
      productId: query.productId ?? null,
      archived: query.archived ?? false,
      limit: SESSIONS_PER_PAGE + 1,
      ...(after ? { after } : {}),
    });
    const page = rows.slice(0, SESSIONS_PER_PAGE);
    const last = page.at(-1);
    return {
      sessions: await Promise.all(page.map((session) => withFinishedJobs(tenant, tenantId, session))),
      next: rows.length > page.length && last ? `${last.updatedAt}_${last.id}` : null,
    };
  }

  async function saveSession(tenantId: string, sessionId: string, input: SessionWrite) {
    const body = check(sessionSchema, input);
    const updatedAt = Date.now();
    await sessionDatabase().saveSession(tenantId, { ...body, id: sessionId, updatedAt, state: withOwnUrls(body.state) });
    return { updatedAt };
  }

  /** Adressen kommen vom Server, nie aus der Anfrage. Andere Nutzer des Mandanten öffnen sie später. */
  function withOwnUrls(state: SessionState): SessionState {
    const own = (shot: Shot): Shot => {
      const result = shot.variant?.result;
      return result
        ? { ...shot, variant: { ...shot.variant!, result: { ...result, url: `${basePath}/assets/${result.assetId}` } } }
        : shot;
    };
    return { ...state, versions: state.versions.map(own), shots: state.shots.map(own) };
  }

  // -------------------------------------------------------------- Funktionen

  function as({ tenantId }: StudioUser): StudioOperations {
    const tenant = tenantKey(tenantId);
    return {
      config: () => ({ ...config, sessions: { storage: database ? "database" : "browser", scope: tenant } }),
      async look(lookId) {
        const look = looks.get(lookId);
        if (!look) throw new StudioError("not-found");
        let bytes = lookPreviews.get(lookId);
        if (!bytes) lookPreviews.set(lookId, (bytes = preview(look.setImage, 768)));
        return { bytes: await bytes, contentType: "image/webp" };
      },
      createUpload: (request) => createUpload(tenant, request),
      startImages: (request) => startImages(tenant, tenantId, request),
      job: async (jobId) => loadJob(tenant, checkId(jobId)),
      ideas: (request) => suggestIdeas(tenant, request),
      sessions: async (query = {}) => listSessions(tenant, tenantId, query),
      saveSession: async (sessionId, session) => saveSession(tenantId, checkId(sessionId), session),
      async asset(assetId, width) {
        checkId(assetId);
        return width === undefined ? loadAsset(tenant, assetId) : loadPreview(tenant, assetId, width);
      },
    };
  }

  // ------------------------------------------------------------------ Routing

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${basePath}/`)) throw new StudioError("not-found");
    const [resource, resourceId, ...rest] = url.pathname.slice(basePath.length + 1).split("/");
    if (rest.length > 0) throw new StudioError("not-found");

    const user = authorize ? await authorize(request) : null;
    if (!user) throw new StudioError("unauthorized");
    const studio = as(user);

    switch (`${request.method} ${resource}${resourceId === undefined ? "" : "/:id"}`) {
      case "GET looks/:id":
        return imageResponse(await studio.look(resourceId!), "private, max-age=3600");
      case "GET config":
        return json(studio.config());
      case "GET sessions": {
        const query = url.searchParams;
        return json(
          await studio.sessions({
            productId: query.get("product"),
            archived: query.get("archived") === "1",
            after: query.get("after") ?? undefined,
          }),
        );
      }
      case "PUT sessions/:id":
        return json(await studio.saveSession(resourceId!, await readBody<SessionWrite>(request)));
      case "POST uploads":
        return json(await studio.createUpload(await readBody<UploadRequest>(request)), 201);
      case "PUT uploads/:id":
        await receiveUpload(tenantKey(user.tenantId), checkId(resourceId!), request);
        return new Response(null, { status: 204 });
      case "POST jobs":
        return json(await studio.startImages(await readBody<ImagesRequest>(request)), 202);
      case "POST ideas":
        return json(await studio.ideas(await readBody<IdeasRequest>(request)));
      case "GET jobs/:id":
        return json(await studio.job(resourceId!));
      case "GET assets/:id": {
        const width = PREVIEW_WIDTHS.find((value) => String(value) === url.searchParams.get("w"));
        return imageResponse(await studio.asset(resourceId!, width), "private, max-age=31536000, immutable");
      }
      default:
        throw new StudioError("not-found");
    }
  }

  return {
    as,
    run,
    async fetch(request) {
      try {
        return await route(request);
      } catch (error) {
        const code = codeOf(error);
        return json({ error: code }, error instanceof StudioError ? error.status : 500);
      }
    },
  };
}

type Meter = { modelCalls: number; billedCalls: number; tokens: TokenUsage; add: (tokens: TokenUsage) => void };

function createMeter(): Meter {
  const tokens: TokenUsage = { input: 0, output: 0 };
  return {
    modelCalls: 0,
    billedCalls: 0,
    tokens,
    add: ({ input, output }) => {
      tokens.input += input;
      tokens.output += output;
    },
  };
}

/** Der Mandant wird Teil des Speicherpfads und darf darin nichts bedeuten. */
const tenantKey = (tenantId: string) => createHash("sha256").update(tenantId).digest("hex").slice(0, 32);

const failed = (job: ImagesJob, error: ErrorCode): ImagesJob => ({
  ...job,
  status: "failed",
  variants: job.variants.map((variant) => ({ ...variant, status: "failed", step: undefined, error })),
});

const problems = (review: Review | undefined) => (review ? review.added.length + review.missing.length : 0);

/**
 * Befunde, die erst durch das Ergänzen entstanden sind. Fehlende Teile zählen nicht: Der Originalteil
 * ist unverändert, und was außerhalb des Rahmens liegt, hat der Nutzer bewusst abgeschnitten.
 */
function newInMargin(review: Review, known: Review): Review {
  const normal = (item: string) => item.trim().toLowerCase();
  const old = new Set(known.added.map(normal));
  return { added: review.added.filter((item) => !old.has(normal(item))), missing: [] };
}

const imageResponse = ({ bytes, contentType }: StudioImage, cacheControl: string) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": contentType,
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });

/** Der Inhalt ist noch ungeprüft, das übernehmen die Funktionen aus `as`. */
async function readBody<T>(request: Request): Promise<T> {
  // JSON erzwingt bei fremden Seiten eine CORS-Vorabfrage und schützt damit vor CSRF
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new StudioError("invalid-request");
  }
  return (await request.json().catch(() => null)) as T;
}

function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new StudioError("invalid-request", z.prettifyError(result.error));
  return result.data;
}

function checkId(value: string): string {
  if (!id.safeParse(value).success) throw new StudioError("not-found");
  return value;
}

async function readLimited(request: Request, limit: number): Promise<Buffer> {
  if (!request.body) throw new StudioError("invalid-request");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw new StudioError("image-too-large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Lässt höchstens `size` Aufgaben gleichzeitig laufen. */
function limiter(size: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= size) await new Promise<void>((resume) => waiting.push(resume));
    else active++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

/** Sammelt Aufrufe, die gleichzeitig kommen oder während der vorige Durchgang noch läuft, und erledigt sie gemeinsam. */
function bundled<T, R>(work: (items: T[]) => Promise<R[]>): (item: T) => Promise<R> {
  let waiting: { item: T; resolve: (result: R) => void; reject: (error: unknown) => void }[] = [];
  let running = false;
  async function drain() {
    running = true;
    await delay(0);
    while (waiting.length > 0) {
      const batch = waiting;
      waiting = [];
      try {
        const results = await work(batch.map(({ item }) => item));
        batch.forEach(({ resolve }, i) => resolve(results[i]!));
      } catch (error) {
        for (const { reject } of batch) reject(error);
      }
    }
    running = false;
  }
  return (item) =>
    new Promise((resolve, reject) => {
      waiting.push({ item, resolve, reject });
      if (!running) void drain();
    });
}

/**
 * Schreibt nacheinander und mit Abstand. Was in der Zwischenzeit dazukommt, geht gemeinsam in den nächsten Durchgang,
 * `write` muss deshalb immer den neuesten Stand schreiben.
 */
function paced(write: () => Promise<void>, intervalMs: number): () => Promise<void> {
  let last = Promise.resolve();
  let earliest = 0;
  let next: Promise<void> | undefined;
  return () =>
    (next ??= last
      .then(() => delay(earliest - Date.now()))
      .then(() => {
        next = undefined;
        earliest = Date.now() + intervalMs;
        const writing = write();
        // Ein Fehlschlag geht an alle, die darauf warten, und hält den nächsten Durchgang nicht auf
        last = writing.catch(() => {});
        return writing;
      }));
}

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, ms)));
