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
  type Review,
  type Session,
  type SessionPage,
  type SessionState,
  type Shot,
  type StudioConfig,
  type StudioResult,
  type UploadTicket,
  type Variant,
} from "../contract/index.js";
import { buildCanvas, composeExtended, cropBytes, planCrop, TRANSITION_TOLERANCE } from "./crop.js";
import type { StudioDatabase } from "./database.js";
import { StudioError } from "./errors.js";
import { checkImage, forModel, preview } from "./images.js";
import type { ImageModel } from "./model.js";
import { buildExtendPrompt, buildPrompt, type ReviewExtension } from "./prompts.js";
import { sessionSchema } from "./session-schema.js";
import type { StudioStorage } from "./storage.js";

export type StudioUser = { tenantId: string };

export type ImageStudioOptions = {
  /** Pfad, unter dem der Handler eingehängt ist, z. B. "/api/image-studio". */
  basePath: string;
  looks: Look[];
  storage: StudioStorage;
  model: ImageModel;
  /** Speichert die Durchläufe der Nutzer, z. B. `postgresDatabase`. Ohne bleiben sie im Browser des Nutzers. */
  database?: StudioDatabase;
  /** Wer darf das Studio benutzen? null lehnt die Anfrage ab. */
  authorize: (request: Request) => Promise<StudioUser | null> | StudioUser | null;
  limits?: { maxVariants?: number; dailyBudgetUsd?: number; maxUploadBytes?: number };
  /** Zeigt im Studio geschätzte Kosten an. */
  showCosts?: boolean;
  /** Hält serverlose Laufzeiten am Leben, bis ein Job fertig ist (in Next.js: after). */
  waitUntil?: (work: Promise<unknown>) => void;
  onError?: (error: unknown) => void;
};

export type ImageStudioHandler = { fetch: (request: Request) => Promise<Response> };

const MAX_TEXT = 500;
const JOB_TIMEOUT_MS = 5 * 60_000;
const PARALLEL_IMAGES = 6;
const SESSIONS_PER_PAGE = 50;
/** Von den Varianten werden drei eingeplant, der Rest steht als Vorschlag darunter. */
const IDEAS = { wishes: 4, variants: 6 } as const satisfies Record<IdeaKind, number>;
const MAX_IDEA_LENGTH = 100;

const id = z.uuid();
const uploadSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive(),
});
const cropFrameSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
});
const imagesSchema = z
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

const ideasSchema = z.object({ kind: z.enum(IDEA_KINDS), assetId: id, locale: z.enum(LOCALES) });

/** Wovor das Produkt steht: eine Stimmung des Hosts oder der eigene Hintergrund des Nutzers. */
type Setting = Pick<StudioResult["recipe"], "look" | "backgroundAssetId">;

/** Was der Server je Bild zusätzlich zu den Wünschen merkt. Bilder von früher haben keine Kulisse gespeichert. */
type ResultMeta = { origin: StudioResult["origin"]; review?: Review; setting?: Setting };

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
  if (typeof options.authorize !== "function") {
    throw new Error("image-studio: 'authorize' fehlt. Ohne Zugriffsprüfung startet der Handler nicht.");
  }
  if (options.looks.some((look) => look.id === OWN_LOOK)) {
    throw new Error(`image-studio: Die id "${OWN_LOOK}" ist für den eigenen Hintergrund des Nutzers reserviert.`);
  }
  const { storage, model, database } = options;
  const basePath = options.basePath.replace(/\/+$/, "");
  const maxUploadBytes = options.limits?.maxUploadBytes ?? 25 * 1024 * 1024;
  const maxVariants = options.limits?.maxVariants ?? 8;
  const dailyBudget = options.limits?.dailyBudgetUsd ?? 5;
  const looks = new Map(options.looks.map((look) => [look.id, look]));
  const report = options.onError ?? ((error: unknown) => console.error("[image-studio]", error));
  const imageSlots = limiter(PARALLEL_IMAGES);
  const budgetLock = limiter(1);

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

  /** Reserviert Kosten, bevor ein Modell aufgerufen wird. */
  function reserveBudget(tenant: string, amount: number): Promise<void> {
    if (amount === 0) return Promise.resolve();
    return budgetLock(async () => {
      const key = `${tenant}/budget/${new Date().toISOString().slice(0, 10)}`;
      const spent = (await readJson<{ usd: number }>(key))?.usd ?? 0;
      if (spent + amount > dailyBudget) throw new StudioError("budget-exceeded");
      await writeJson(key, { usd: spent + amount });
    });
  }

  // ------------------------------------------------------------------ Uploads

  async function createUpload(tenant: string, request: Request): Promise<UploadTicket> {
    const body = await parse(request, uploadSchema);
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

  async function startImages(tenant: string, tenantId: string, request: Request): Promise<ImagesJob> {
    const body: ImagesRequest = await parse(request, imagesSchema);
    const known = body.lookId === OWN_LOOK || looks.has(body.lookId);
    if (!known || body.texts.length > maxVariants) throw new StudioError("invalid-request");

    // Den Rahmen prüfen, bevor ein Auftrag entsteht: ungültige Zuschnitte werden abgelehnt, nicht bezahlt
    if (body.task === "crop") {
      const asset = await loadAsset(tenant, body.baseAssetId!);
      await planCrop(asset.bytes, body.crop!, body.aspectRatio);
    }

    // Der Schlüssel ist die Job-ID. Ein zweiter Klick bekommt denselben Job.
    const job: ImagesJob = {
      id: body.idempotencyKey,
      status: "running",
      variants: body.texts.map((text, index) => ({ index, text, status: "running", step: "generating" })),
    };
    const stored = { updatedAt: Date.now(), job } satisfies StoredJob;
    const created = await storage.putIfAbsent(jobKey(tenant, job.id), toJson(stored), "application/json");
    if (!created) return loadJob(tenant, job.id);

    const work = runImages(tenant, job, body)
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

  async function runImages(tenant: string, job: ImagesJob, body: ImagesRequest) {
    // Alle Varianten teilen einen Datensatz, deshalb nacheinander schreiben
    const writes = limiter(1);
    const update = (variant: Variant, change: Partial<Variant>) => {
      Object.assign(variant, change);
      return writes(() => saveJob(tenant, job));
    };
    const loading = loadSources(tenant, body);

    await Promise.all(
      job.variants.map(async (variant) => {
        try {
          const { earlier, ...shared } = await loading;
          const sources = { ...shared, wishes: [...earlier, variant.text].filter(Boolean) };
          const result = await imageSlots(() =>
            createImage(tenant, body, sources, variant, (change) => update(variant, change)),
          );
          await update(variant, { status: "done", step: undefined, result });
        } catch (error) {
          await update(variant, { status: "failed", step: undefined, error: codeOf(error) });
        }
      }),
    );
    job.status = job.variants.some((variant) => variant.status === "done") ? "done" : "failed";
    await writes(() => saveJob(tenant, job));
  }

  async function createImage(
    tenant: string,
    body: ImagesRequest,
    sources: Sources,
    variant: Variant,
    update: (change: Partial<Variant>) => Promise<unknown>,
  ): Promise<StudioResult> {
    if (body.task === "crop") return createCrop(tenant, body, sources, update);
    const { photo, base, setting, meta } = sources;
    const attempt = async (rejected?: Review) => {
      await reserveBudget(tenant, model.costPerImageUsd);
      const image = await model.generate({
        images: photo ? [photo, base] : [base],
        prompt: buildPrompt({
          task: body.task,
          hasPhoto: photo !== undefined,
          text: variant.text,
          ownBackground: setting.backgroundAssetId !== undefined,
          rejected,
        }),
        aspectRatio: body.aspectRatio,
      });
      await update({ step: "checking" });
      return { image, review: await reviewImage(sources, image, body) };
    };

    let best = await attempt();
    // Was schon am Ausgangsbild bemängelt wurde, findet die Kontrolle in allem wieder, was daraus entsteht. Dann
    // kostete jede Variante doppelt. Der Nutzer kennt den Befund und entscheidet selbst, ob er ein weiteres Bild will
    if (best.review && problems(best.review) > 0 && problems(meta?.review) === 0) {
      await update({ step: "correcting" });
      // Scheitert der zweite Versuch, ist das erste Bild mit Hinweis besser als gar keins
      const second = await attempt(best.review).catch((error: unknown) => {
        codeOf(error);
        return null;
      });
      if (second && problems(second.review) < problems(best.review)) best = second;
    }

    return storeResult(tenant, body, sources, {
      image: best.image,
      origin: model.demo ? "placeholder" : photo ? "ai-product" : "ai-full",
      review: best.review,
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
    update: (change: Partial<Variant>) => Promise<unknown>,
  ): Promise<StudioResult> {
    const { photo, base, meta } = sources;
    const plan = await planCrop(base, body.crop!, body.aspectRatio);

    if (!plan.extended) {
      // Weg A: reines Zuschneiden kostet nichts und ruft kein Modell auf
      await update({ step: "cropping" });
      return storeResult(tenant, body, sources, {
        image: await cropBytes(base, plan),
        origin: meta?.origin ?? (photo ? "ai-product" : "ai-full"),
        review: meta?.review,
      });
    }

    // Was schon am Ausgangsbild bemängelt wurde, sitzt im unveränderten Originalteil. Eine Korrektur hilft dort nicht
    const known = meta?.review ?? { added: [], missing: [] };
    const canvas = await buildCanvas(base, plan);
    // Das Modell bekommt die Fläche als WebP, wie auch alle anderen Eingabebilder. Verlustfrei:
    // schon quality 92 verschiebt sattige Flächen stark, und der Übergang wird gegen das Original gemessen
    const canvasForModel = await sharp(canvas).webp({ lossless: true }).toBuffer();
    const seamFailed = (candidate: { deviation: number }) => !(candidate.deviation <= TRANSITION_TOLERANCE);
    const attempt = async (rejected?: Review, seam?: boolean) => {
      await reserveBudget(tenant, model.costPerImageUsd);
      const image = await model.generate({
        images: photo ? [photo, canvasForModel] : [canvasForModel],
        prompt: buildExtendPrompt({ hasPhoto: photo !== undefined, seams: plan.seams, rejected, seam }),
        aspectRatio: body.aspectRatio,
        extend: { part: plan.part, seams: plan.seams },
      });
      const composed = await composeExtended(image, base, plan);
      // Mit sichtbarer Naht wird das Bild ohnehin verworfen, die Kontrolle wäre umsonst bezahlt
      if (seamFailed(composed)) return { ...composed, review: undefined };
      await update({ step: "checking" });
      const review = await reviewImage(sources, composed.image, body, {
        seams: plan.seams,
        known: [...known.added, ...known.missing],
      });
      return { ...composed, review: review && newInMargin(review, known) };
    };

    const score = (candidate: { deviation: number; review?: Review }) =>
      (seamFailed(candidate) ? 10_000 : 0) + candidate.deviation + problems(candidate.review) * 100;

    let best = await attempt();
    if (seamFailed(best) || problems(best.review) > 0) {
      await update({ step: "correcting" });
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
      origin: model.demo ? "placeholder" : photo ? "ai-product" : "ai-full",
      review: { added: [...known.added, ...(best.review?.added ?? [])], missing: known.missing },
      extended: true,
    });
  }

  /** Legt das Ergebnis als Asset an und merkt sich Wünsche, Herkunft, Befund und Kulisse für alles, was daraus entsteht. */
  async function storeResult(
    tenant: string,
    body: ImagesRequest,
    { setting, wishes }: Sources,
    options: { image: Buffer; origin: StudioResult["origin"]; review?: Review; extended?: boolean },
  ): Promise<StudioResult> {
    const { width, height } = await sharp(options.image).metadata();
    const assetId = randomUUID();
    await Promise.all([
      storage.put(assetKey(tenant, assetId), options.image, "image/png"),
      writeJson(wishesKey(tenant, assetId), wishes),
      writeJson(metaKey(tenant, assetId), {
        origin: options.origin,
        review: options.review,
        setting,
      } satisfies ResultMeta),
    ]);
    return {
      assetId,
      url: `${basePath}/assets/${assetId}`,
      width,
      height,
      mimeType: "image/png",
      origin: options.origin,
      ...(options.review && problems(options.review) > 0 ? { review: options.review } : {}),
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
    extension?: ReviewExtension,
  ) {
    if (!photo || !model.review) return undefined;
    try {
      return await model.review({ photo, result, background, wishes, locale: body.locale, extension });
    } catch (error) {
      report(error);
      return undefined;
    }
  }

  // ------------------------------------------------------------------- Ideen

  /** Fragen, die gerade laufen. Ein zweiter Tab oder ein Neuladen wartet auf dieselbe Antwort, statt neu zu fragen. */
  const openIdeas = new Map<string, Promise<string[]>>();

  async function suggestIdeas(tenant: string, request: Request): Promise<IdeasResponse> {
    const body: IdeasRequest = await parse(request, ideasSchema);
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

  async function listSessions(tenant: string, tenantId: string, query: URLSearchParams): Promise<SessionPage> {
    const cursor = cursorSchema.optional().safeParse(query.get("after") ?? undefined);
    if (!cursor.success) throw new StudioError("invalid-request");
    const rows = await database!.listSessions({
      tenantId,
      productId: query.get("product"),
      archived: query.get("archived") === "1",
      limit: SESSIONS_PER_PAGE + 1,
      ...(cursor.data ? { after: cursor.data } : {}),
    });
    const page = rows.slice(0, SESSIONS_PER_PAGE);
    const last = page.at(-1);
    return {
      sessions: await Promise.all(page.map((session) => withFinishedJobs(tenant, tenantId, session))),
      next: rows.length > page.length && last ? `${last.updatedAt}_${last.id}` : null,
    };
  }

  async function saveSession(tenantId: string, sessionId: string, request: Request) {
    const body = await parse(request, sessionSchema);
    const updatedAt = Date.now();
    await database!.saveSession(tenantId, { ...body, id: sessionId, updatedAt, state: withOwnUrls(body.state) });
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

  // ------------------------------------------------------------------ Routing

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${basePath}/`)) throw new StudioError("not-found");
    const [resource, resourceId, ...rest] = url.pathname.slice(basePath.length + 1).split("/");
    if (rest.length > 0) throw new StudioError("not-found");

    const user = await options.authorize(request);
    if (!user) throw new StudioError("unauthorized");
    // Der Mandant wird Teil des Speicherpfads und darf darin nichts bedeuten
    const tenant = createHash("sha256").update(user.tenantId).digest("hex").slice(0, 32);

    if (resource === "looks" && request.method === "GET") {
      const look = looks.get(resourceId ?? "");
      if (!look) throw new StudioError("not-found");
      return imageResponse(await preview(look.setImage, 768), "image/webp", "private, max-age=3600");
    }
    if (resourceId !== undefined && !id.safeParse(resourceId).success) throw new StudioError("not-found");

    if (resource === "sessions" && !database) throw new StudioError("not-found");

    switch (`${request.method} ${resource}${resourceId ? "/:id" : ""}`) {
      case "GET config": {
        const sessions = { storage: database ? "database" : "browser", scope: tenant } as const;
        return json({ ...config, sessions } satisfies StudioConfig);
      }
      case "GET sessions":
        return json(await listSessions(tenant, user.tenantId, url.searchParams));
      case "PUT sessions/:id":
        return json(await saveSession(user.tenantId, resourceId!, request));
      case "POST uploads":
        return json(await createUpload(tenant, request), 201);
      case "PUT uploads/:id":
        await receiveUpload(tenant, resourceId!, request);
        return new Response(null, { status: 204 });
      case "POST jobs":
        return json(await startImages(tenant, user.tenantId, request), 202);
      case "POST ideas":
        return json(await suggestIdeas(tenant, request));
      case "GET jobs/:id":
        return json(await loadJob(tenant, resourceId!));
      case "GET assets/:id": {
        const asset = await loadAsset(tenant, resourceId!);
        const width = PREVIEW_WIDTHS.find((value) => String(value) === url.searchParams.get("w"));
        const forever = "private, max-age=31536000, immutable";
        return width
          ? imageResponse(await preview(asset.bytes, width), "image/webp", forever)
          : imageResponse(asset.bytes, asset.contentType, forever);
      }
      default:
        throw new StudioError("not-found");
    }
  }

  return {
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

const imageResponse = (bytes: Uint8Array, contentType: string, cacheControl: string) =>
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

async function parse<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  // JSON erzwingt bei fremden Seiten eine CORS-Vorabfrage und schützt damit vor CSRF
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new StudioError("invalid-request");
  }
  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success) throw new StudioError("invalid-request", z.prettifyError(result.error));
  return result.data;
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
