import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PREVIEW_WIDTHS, type ImagesJob, type ImagesRequest, type Review, type UploadTicket } from "../src/contract/index.js";
import {
  createImageStudio,
  defaultLooks,
  fileStorage,
  type GenerateInput,
  type IdeasInput,
  type ImageModel,
  type ImageStudioHandler,
  type ImageStudioOptions,
  type ImagesTask,
  type ImageUsage,
  type ReviewInput,
  type ReviewOutcome,
  StudioError,
  type StudioStorage,
} from "../src/server/index.js";

const BASE = "http://localhost/api/studio";
const CLEAN: Review = { added: [], missing: [] };
const STAND: Review = { added: ["Kranzständer"], missing: [] };
let directory: string;

const picture = (color: string, width = 600, height = 400) =>
  sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();

/** Modell, das seine Aufrufe merkt und die Kontrolle nach Drehbuch beantwortet. */
function fakeModel(reviews: ReviewOutcome[] = [], costPerImageUsd = 0) {
  const generated: GenerateInput[] = [];
  const reviewed: ReviewInput[] = [];
  const model: ImageModel = {
    name: "test",
    costPerImageUsd,
    async generate(input) {
      generated.push(input);
      return picture(`hsl(${generated.length * 40}, 60%, 50%)`, 1024, 1024);
    },
    async review(input) {
      reviewed.push(input);
      return reviews[reviewed.length - 1] ?? CLEAN;
    },
  };
  return { model, generated, reviewed };
}

const setup = (overrides: Partial<ImageStudioOptions> = {}) =>
  createImageStudio({
    basePath: "/api/studio",
    looks: defaultLooks,
    storage: fileStorage({ directory }),
    authorize: (request) => {
      const tenantId = request.headers.get("x-tenant");
      return tenantId ? { tenantId } : null;
    },
    model: fakeModel().model,
    onError: () => {},
    ...overrides,
  });

const call = (studio: ImageStudioHandler, method: string, path: string, body?: unknown, tenant = "a") =>
  studio.fetch(
    new Request(BASE + path, {
      method,
      headers: { "x-tenant": tenant, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );

async function put(studio: ImageStudioHandler, bytes: Buffer) {
  const response = await call(studio, "POST", "/uploads", { contentType: "image/png", size: bytes.length });
  const { assetId, upload } = (await response.json()) as UploadTicket;
  const headers = { ...upload.headers, "x-tenant": "a" };
  const request = new Request(`http://localhost${upload.url}`, { method: "PUT", headers, body: new Uint8Array(bytes) });
  return { assetId, response: await studio.fetch(request) };
}
const upload = async (studio: ImageStudioHandler, bytes: Buffer) => (await put(studio, bytes)).assetId;

const start = (studio: ImageStudioHandler, body: Record<string, unknown>) =>
  call(studio, "POST", "/jobs", {
    idempotencyKey: randomUUID(),
    task: "proposal",
    lookId: "hell-neutral",
    aspectRatio: "1:1",
    locale: "de",
    texts: [""],
    ...body,
  });

async function run(studio: ImageStudioHandler, body: Record<string, unknown>): Promise<ImagesJob> {
  const response = await start(studio, body);
  expect(response.status).toBe(202);
  let job = (await response.json()) as ImagesJob;
  while (job.status === "running") {
    await new Promise((done) => setTimeout(done, 15));
    job = (await (await call(studio, "GET", `/jobs/${job.id}`)).json()) as ImagesJob;
  }
  return job;
}

/** Speicher, der mitschreibt, worauf zugegriffen wurde: "get assets", "put jobs" … */
function watchedStorage() {
  const inner = fileStorage({ directory });
  const calls: string[] = [];
  const note = (method: string, key: string) => void calls.push(`${method} ${key.split("/")[1]}`);
  const storage: StudioStorage = {
    get: (key) => (note("get", key), inner.get(key)),
    put: (key, ...rest) => (note("put", key), inner.put(key, ...rest)),
    putIfAbsent: (key, ...rest) => (note("new", key), inner.putIfAbsent(key, ...rest)),
  };
  return { storage, calls, count: (call: string) => calls.filter((other) => other === call).length };
}

/** Wartet auf einen Stand des ersten Bildes. */
const until = (studio: ImageStudioHandler, jobId: string, reached: (variant: ImagesJob["variants"][number]) => boolean) =>
  vi.waitFor(async () => {
    const variant = (await studio.as({ tenantId: "a" }).job(jobId)).variants[0]!;
    expect(reached(variant)).toBe(true);
    return variant;
  });

/** Hält etwas an, bis der Test es weiterlaufen lässt. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "image-studio-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

describe("Ohne HTTP", () => {
  const request = (change: Partial<ImagesRequest> = {}): ImagesRequest => ({
    idempotencyKey: randomUUID(),
    task: "proposal",
    lookId: "hell-neutral",
    aspectRatio: "1:1",
    locale: "de",
    texts: ["Ein Kranz"],
    ...change,
  });

  it("übergibt Aufträge an die Warteschlange und führt sie erst mit run aus", async () => {
    const tasks: ImagesTask[] = [];
    const { model, generated } = fakeModel();
    const studio = setup({ model, enqueue: async (task) => void tasks.push(task) });
    const user = studio.as({ tenantId: "a" });
    const started = await user.startImages(request());
    expect(started.status).toBe("running");
    expect(generated).toHaveLength(0);

    const task = JSON.parse(JSON.stringify(tasks[0])) as ImagesTask;
    await studio.run(task);
    const job = await user.job(started.id);
    expect(job.status).toBe("done");
    expect((await user.asset(job.variants[0]!.result!.assetId, 480)).contentType).toBe("image/webp");

    await studio.run(task);
    expect(generated).toHaveLength(1);
    await expect(studio.as({ tenantId: "b" }).job(started.id)).rejects.toMatchObject({ code: "not-found" });
  });

  it("erzeugt nach einem Abbruch nur die fehlenden Bilder", async () => {
    const tasks: ImagesTask[] = [];
    const { model, generated } = fakeModel();
    const storage = fileStorage({ directory });
    const studio = setup({ model, storage, enqueue: async (task) => void tasks.push(task) });
    const user = studio.as({ tenantId: "a" });
    const first = await user.startImages(request());
    await studio.run(tasks[0]!);
    const baseAssetId = (await user.job(first.id)).variants[0]!.result!.assetId;

    const { id } = await user.startImages(request({ task: "variants", baseAssetId, texts: ["eins", "zwei"] }));
    const [tenant] = await readdir(directory);
    const key = `${tenant}/jobs/${id}`;
    const stored = JSON.parse((await storage.get(key))!.bytes.toString()) as { job: ImagesJob };
    stored.job.variants[0]!.status = "done";
    await storage.put(key, Buffer.from(JSON.stringify(stored)), "application/json");

    await studio.run(tasks[1]!);
    expect(generated).toHaveLength(2);
    expect((await user.job(id)).status).toBe("done");
  });

  it("lässt einen Auftrag scheitern, wenn die Warteschlange ihn nicht annimmt", async () => {
    const studio = setup({ enqueue: () => Promise.reject(new Error("Redis weg")) });
    const body = request();
    await expect(studio.as({ tenantId: "a" }).startImages(body)).rejects.toThrow("Redis weg");
    expect((await studio.as({ tenantId: "a" }).job(body.idempotencyKey)).status).toBe("failed");
  });

  it("meldet den Verbrauch je Bild samt Korrektur", async () => {
    const usages: ImageUsage[] = [];
    const { model } = fakeModel([STAND, CLEAN], 0.05);
    const generate = model.generate.bind(model);
    model.generate = async (input) => {
      input.onTokens?.({ input: 10, output: 100 });
      return generate(input);
    };
    const studio = setup({ model, onUsage: (usage) => void usages.push(usage) });
    const photoAssetId = await upload(studio, await picture("red"));
    const job = await run(studio, { photoAssetId });
    await vi.waitFor(() => expect(usages).toHaveLength(1));
    expect(usages[0]).toMatchObject({ tenantId: "a", jobId: job.id, index: 0, ok: true, modelCalls: 2, costUsd: 0.1 });
    expect(usages[0]!.tokens).toEqual({ input: 20, output: 200 });
  });

  it("prüft Eingaben und schaltet fetch mit authorize: false ab", async () => {
    const studio = setup({ authorize: false });
    await expect(studio.as({ tenantId: "a" }).startImages(request({ texts: [] }))).rejects.toMatchObject({
      code: "invalid-request",
    });
    await expect(studio.as({ tenantId: "a" }).asset("../x")).rejects.toMatchObject({ code: "not-found" });
    expect((await call(studio, "GET", "/config")).status).toBe(401);
  });
});

describe("Ablauf", () => {
  it("führt vom Foto über Vorschlag und Änderung zu beschriebenen Varianten", async () => {
    const { model, generated, reviewed } = fakeModel();
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));

    const proposal = (await run(studio, { photoAssetId })).variants[0]!.result!;
    expect(proposal).toMatchObject({ origin: "ai-product", width: 1024 });
    expect(proposal.review).toBeUndefined();
    expect(generated[0]!.images).toHaveLength(2);
    expect(generated[0]!.prompt).toContain("no stand, easel, tripod");

    const refined = (await run(studio, { photoAssetId, task: "refine", baseAssetId: proposal.assetId, texts: ["mit Vase"] }))
      .variants[0]!.result!;
    expect(generated[1]!.prompt).toContain("change only this: mit Vase");

    const job = await run(studio, {
      photoAssetId,
      task: "variants",
      baseAssetId: refined.assetId,
      texts: ["Nahaufnahme", ""],
    });
    expect(job.variants.map((variant) => variant.status)).toEqual(["done", "done"]);
    // Frühere Wünsche gelten weiter, sonst würde die Kontrolle die gewünschte Vase bemängeln
    expect(reviewed.slice(2).map((input) => input.wishes)).toEqual(
      expect.arrayContaining([["mit Vase", "Nahaufnahme"], ["mit Vase"]]),
    );
  });

  it("korrigiert ein bemängeltes Bild einmal und nennt dem Modell den Grund", async () => {
    const { model, generated } = fakeModel([STAND, CLEAN]);
    const studio = setup({ model });
    const job = await run(studio, { photoAssetId: await upload(studio, await picture("red")) });
    expect(generated).toHaveLength(2);
    expect(generated[1]!.prompt).toContain('it contained "Kranzständer"');
    expect(job.variants[0]!.result!.review).toBeUndefined();
  });

  it("macht den ersten Vorschlag neu, wenn das Produkt oben abgeschnitten ist", async () => {
    const cut = { ...CLEAN, box: { top: 0, left: 0.2, bottom: 0.95, right: 0.75 } };
    const framed = { ...CLEAN, box: { top: 0.15, left: 0.25, bottom: 0.85, right: 0.75 } };
    const { model, generated, reviewed } = fakeModel([cut, framed]);
    const studio = setup({ model });
    const job = await run(studio, { photoAssetId: await upload(studio, await picture("red")) });
    expect(reviewed[0]!.locate).toBe(true);
    expect(generated).toHaveLength(2);
    expect(generated[0]!.prompt).toContain("regardless of how image 1 is framed");
    expect(generated[1]!.prompt).toContain("cut off at the top edge");
    expect(job.variants[0]!.result!.review).toBeUndefined();
  });

  it("verlangt die Mitte nur ohne Wunsch und prüft den Ausschnitt nur beim ersten Vorschlag", async () => {
    const aside = { ...CLEAN, box: { top: 0.15, left: 0.05, bottom: 0.85, right: 0.45 } };
    const { model, generated, reviewed } = fakeModel([aside, CLEAN, aside, aside]);
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const base = (await run(studio, { photoAssetId })).variants[0]!.result!;
    expect(generated[1]!.prompt).toContain("not in the horizontal middle");

    await run(studio, { photoAssetId, texts: ["Viel freier Platz rechts"] });
    expect(generated).toHaveLength(3);
    expect(generated[2]!.prompt).toContain("takes precedence over the framing");

    await run(studio, { photoAssetId, task: "variants", baseAssetId: base.assetId, texts: ["Nah"] });
    expect(generated).toHaveLength(4);
    expect(reviewed[3]!.locate).toBe(false);
  });

  it("zeigt das bessere Bild mit Hinweis, wenn auch die Korrektur bemängelt wird", async () => {
    const worse: Review = { added: ["Vase", "Tisch"], missing: [] };
    const { model, generated } = fakeModel([STAND, worse]);
    const studio = setup({ model });
    const result = (await run(studio, { photoAssetId: await upload(studio, await picture("red")) })).variants[0]!.result!;
    expect(generated).toHaveLength(2);
    expect(result.review).toEqual(STAND);
  });

  it("bezahlt einen bekannten Befund des Ausgangsbildes nicht bei jeder Variante noch einmal", async () => {
    const { model, generated } = fakeModel(Array<Review>(6).fill(STAND));
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const base = (await run(studio, { photoAssetId })).variants[0]!.result!;
    expect(generated).toHaveLength(2);

    const body = { photoAssetId, task: "variants", baseAssetId: base.assetId, texts: ["Nah", "Von links", "Von oben"] };
    const job = await run(studio, body);
    expect(generated).toHaveLength(2 + 3);
    // Der Hinweis bleibt am Bild, der Nutzer entscheidet
    expect(job.variants.map((variant) => variant.result!.review)).toEqual([STAND, STAND, STAND]);
  });

  it("liefert das Bild auch dann, wenn die Kontrolle ausfällt", async () => {
    const { model } = fakeModel();
    const studio = setup({ model: { ...model, review: () => Promise.reject(new Error("Ausfall")) } });
    const job = await run(studio, { photoAssetId: await upload(studio, await picture("red")) });
    expect(job.variants[0]!.status).toBe("done");
  });

  it("erstellt ohne Foto ein Symbolbild und überspringt den Vergleich", async () => {
    const { model, generated, reviewed } = fakeModel();
    const job = await run(setup({ model }), { texts: ["Tulpen"] });
    expect(job.variants[0]!.result!.origin).toBe("ai-full");
    expect(generated[0]!.images).toHaveLength(1);
    expect(reviewed).toHaveLength(0);
  });

  it("stellt das Produkt vor den eigenen Hintergrund und bemängelt ihn nirgends", async () => {
    const { model, generated, reviewed } = fakeModel();
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const backgroundAssetId = await upload(studio, await picture("#00ff00"));
    const isGreen = async (image: Buffer | undefined) => {
      const [r, g, b] = await sharp(image).resize(1, 1).removeAlpha().raw().toBuffer();
      return r! < 40 && g! > 200 && b! < 40;
    };

    const own = { photoAssetId, lookId: "own", backgroundAssetId };
    const base = (await run(studio, own)).variants[0]!.result!;
    expect(base.recipe).toMatchObject({ look: { id: "own" }, backgroundAssetId });
    expect(await isGreen(generated[0]!.images[1])).toBe(true);
    expect(generated[0]!.prompt).toContain("background the shop owner chose");
    expect(generated[0]!.prompt).not.toContain("empty photo set");

    // Inzwischen ist in Schritt 1 eine Stimmung gewählt. Das Ausgangsbild behält seinen Hintergrund
    const refine = { photoAssetId, task: "refine", baseAssetId: base.assetId, texts: ["heller"] };
    const refined = (await run(studio, refine)).variants[0]!.result!;
    expect(refined.recipe).toMatchObject({ look: { id: "own" }, backgroundAssetId });
    expect(generated[1]!.prompt).toContain("do not count as invented");
    for (const { background } of reviewed) expect(await isGreen(background)).toBe(true);

    const usual = (await run(studio, { photoAssetId, backgroundAssetId })).variants[0]!.result!;
    expect(usual.recipe.backgroundAssetId).toBeUndefined();
    expect(reviewed.at(-1)!.background).toBeUndefined();
    expect(generated.at(-1)!.prompt).toContain("empty photo set");
  });

  it("nimmt keinen fremden oder fehlenden Hintergrund und reserviert seine id", async () => {
    const studio = setup();
    expect((await start(studio, { texts: ["Tulpen"], lookId: "own" })).status).toBe(400);
    const job = await run(studio, { texts: ["Tulpen"], lookId: "own", backgroundAssetId: randomUUID() });
    expect(job.variants[0]).toMatchObject({ status: "failed", error: "not-found" });
    expect(() => setup({ looks: [{ ...defaultLooks[0]!, id: "own" }] })).toThrow(/reserviert/);
  });

  it("lässt einzelne Fehler die anderen Varianten nicht stören und verrät keine Interna", async () => {
    const { model } = fakeModel();
    const studio = setup({
      model: {
        ...model,
        generate: async (input) => {
          if (input.prompt.includes("kaputt")) throw new Error("Schlüssel geheim-123");
          return model.generate(input);
        },
      },
    });
    const baseAssetId = await upload(studio, await picture("red"));
    const job = await run(studio, { task: "variants", baseAssetId, texts: ["gut", "kaputt", "gut"] });
    expect(job.variants.map((variant) => variant.status)).toEqual(["done", "failed", "done"]);
    expect(JSON.stringify(job)).not.toContain("geheim");
  });
});

describe("Zeigen vor der Kontrolle", () => {
  const begin = async (studio: ImageStudioHandler) => {
    const photoAssetId = await upload(studio, await picture("red"));
    return ((await (await start(studio, { photoAssetId })).json()) as ImagesJob).id;
  };
  const isDone = ({ status }: { status: string }) => status === "done";

  it("nennt das Bild schon, während es geprüft wird, und legt es nicht zweimal ab", async () => {
    const check = gate();
    const { storage, count } = watchedStorage();
    const studio = setup({ storage, model: { ...fakeModel().model, review: () => check.opened.then(() => CLEAN) } });
    const id = await begin(studio);

    const early = await until(studio, id, ({ previewAssetId }) => previewAssetId !== undefined);
    expect(early).toMatchObject({ status: "running", step: "checking" });
    expect((await studio.as({ tenantId: "a" }).asset(early.previewAssetId!, 480)).contentType).toBe("image/webp");

    check.open();
    expect((await until(studio, id, isDone)).result!.assetId).toBe(early.previewAssetId);
    expect(count("put assets")).toBe(1);
  });

  it("lässt beim Korrigieren das erste Bild stehen und übergibt das bessere", async () => {
    const second = gate();
    const { model, generated } = fakeModel([STAND, CLEAN]);
    const generate = model.generate.bind(model);
    model.generate = async (input) => {
      if (generated.length === 1) await second.opened;
      return generate(input);
    };
    const studio = setup({ model });
    const id = await begin(studio);
    const first = (await until(studio, id, ({ step }) => step === "correcting")).previewAssetId;
    second.open();
    const { previewAssetId, result } = await until(studio, id, isDone);
    expect(previewAssetId).toBe(first);
    expect(result!.assetId).not.toBe(first);
    expect(result!.review).toBeUndefined();
  });

  it("verliert kein Bild, wenn sich ein Zwischenstand nicht speichern lässt", async () => {
    const refused = gate();
    const { storage } = watchedStorage();
    let first = true;
    const studio = setup({
      storage: {
        ...storage,
        async put(key, ...rest) {
          if (!first || !key.includes("/jobs/")) return storage.put(key, ...rest);
          first = false;
          refused.open();
          throw new Error("R2 PUT: 429");
        },
      },
      model: { ...fakeModel().model, review: () => refused.opened.then(() => CLEAN) },
    });
    expect((await until(studio, await begin(studio), isDone)).result).toBeDefined();
  });
});

describe("Speicherzugriffe", () => {
  it("berechnet jede Vorschau einmal und liest danach nie wieder das Original", async () => {
    const { storage, calls } = watchedStorage();
    const later: Promise<unknown>[] = [];
    const studio = setup({ storage, waitUntil: (work) => void later.push(work) });
    const user = studio.as({ tenantId: "a" });
    const photo = await upload(studio, await picture("red", 1600, 1200));
    await user.asset(photo, 480);
    await Promise.all(later);
    calls.length = 0;
    expect((await sharp((await user.asset(photo, 480)).bytes).metadata()).width).toBe(480);
    expect(calls).toEqual(["get previews"]);

    // Zu einem neuen Bild liegen alle Größen schon bereit, wenn der Auftrag fertig ist
    const { assetId } = (await run(studio, { photoAssetId: photo })).variants[0]!.result!;
    calls.length = 0;
    for (const width of PREVIEW_WIDTHS) await user.asset(assetId, width);
    expect(calls).toEqual(["get previews", "get previews", "get previews"]);
    await expect(studio.as({ tenantId: "b" }).asset(assetId, 480)).rejects.toMatchObject({ code: "not-found" });
  });

  it("hält beim Schreiben den Abstand ein, den der Speicher verlangt", async () => {
    const { storage, calls, count } = watchedStorage();
    const times = new Map<string, number[]>();
    const put: StudioStorage["put"] = (key, ...rest) => {
      times.set(key, [...(times.get(key) ?? []), performance.now()]);
      return storage.put(key, ...rest);
    };
    const { model } = fakeModel([], 0.01);
    const studio = setup({ storage: { ...storage, put, writeIntervalMs: 200 }, model });
    const photoAssetId = await upload(studio, await picture("red"));
    calls.length = 0;
    const body = { photoAssetId, task: "variants", baseAssetId: photoAssetId, texts: ["1", "2", "3", "4", "5", "6"] };
    expect((await run(studio, body)).status).toBe("done");
    expect(count("put budget")).toBe(1);
    const writes = [...times].find(([key]) => key.includes("/jobs/"))![1];
    expect(writes.length).toBeLessThanOrEqual(3);
    for (const [i, time] of writes.slice(1).entries()) expect(time - writes[i]!).toBeGreaterThan(190);
  });
});

describe("Ideen", () => {
  const ask = (studio: ImageStudioHandler, assetId: string, tenant = "a", kind = "variants") =>
    call(studio, "POST", "/ideas", { kind, assetId, locale: "de" }, tenant);

  it("fragt je Bild einmal, nennt die Wünsche und liefert nur Brauchbares", async () => {
    const asked: IdeasInput[] = [];
    const studio = setup({
      model: {
        ...fakeModel().model,
        ideas: async (input) => {
          asked.push(input);
          return [" Nah an die Rosen ", "", "Nah an die Rosen", "x".repeat(200), "a", "b", "c", "d", "e", "f"];
        },
      },
    });
    const { assetId } = (await run(studio, { texts: ["Tulpen"] })).variants[0]!.result!;
    const expected = { ideas: ["Nah an die Rosen", "A", "B", "C", "D", "E"] };
    expect(await (await ask(studio, assetId)).json()).toEqual(expected);
    expect(await (await ask(studio, assetId)).json()).toEqual(expected);
    expect(asked).toMatchObject([{ kind: "variants", wishes: ["Tulpen"], count: 6, locale: "de" }]);
    expect((await ask(studio, assetId, "b")).status).toBe(404);

    // Wünsche zum selben Bild sind eine eigene Frage
    expect(await (await ask(studio, assetId, "a", "wishes")).json()).toEqual({ ideas: expected.ideas.slice(0, 4) });
    expect(asked[1]).toMatchObject({ kind: "wishes", count: 4 });
    expect((await ask(studio, assetId, "a", "quatsch")).status).toBe(400);
  });

  it("fragt bei gleichzeitigen Anfragen und nach einer leeren Antwort nicht erneut", async () => {
    const ideas = vi.fn(async () => [] as string[]);
    const studio = setup({ model: { ...fakeModel().model, ideas } });
    const assetId = await upload(studio, await picture("red"));
    const answers = await Promise.all([ask(studio, assetId), ask(studio, assetId)]);
    answers.push(await ask(studio, assetId));
    for (const answer of answers) expect(await answer.json()).toEqual({ ideas: [] });
    expect(ideas).toHaveBeenCalledTimes(1);
  });

  it("bleibt im Tagesbudget und kommt ohne Ideen vom Modell aus", async () => {
    const ideas = vi.fn(async () => ["a"]);
    const studio = setup({ model: { ...fakeModel().model, ideas, costPerIdeasUsd: 2 }, limits: { dailyBudgetUsd: 1 } });
    const assetId = await upload(studio, await picture("red"));
    expect(await (await ask(studio, assetId)).json()).toEqual({ error: "budget-exceeded" });
    expect(ideas).not.toHaveBeenCalled();
    expect(await (await ask(setup(), assetId)).json()).toEqual({ ideas: [] });
  });

  it("antwortet über as() auch mit Warteschlange direkt", async () => {
    const enqueue = vi.fn(async () => {});
    const studio = setup({ model: { ...fakeModel().model, ideas: async () => ["von oben"] }, enqueue });
    const assetId = await upload(studio, await picture("red"));
    const user = studio.as({ tenantId: "a" });
    expect(await user.ideas({ kind: "wishes", assetId, locale: "de" })).toEqual({ ideas: ["Von oben"] });
    await expect(user.ideas({ kind: "wishes", assetId: "../x", locale: "de" })).rejects.toMatchObject({ code: "invalid-request" });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("API", () => {
  it("verlangt eine Zugriffsprüfung und lehnt Unbekannte ab", async () => {
    expect((await setup().fetch(new Request(`${BASE}/config`))).status).toBe(401);
    expect(() => createImageStudio({ basePath: "/x" } as ImageStudioOptions)).toThrow(/authorize/);
  });

  it("trennt Mandanten und lässt keine fremden Pfade zu", async () => {
    const studio = setup();
    const assetId = await upload(studio, await picture("red"));
    expect((await call(studio, "GET", `/assets/${assetId}`)).status).toBe(200);
    expect((await call(studio, "GET", `/assets/${assetId}`, undefined, "b")).status).toBe(404);
    expect((await call(studio, "GET", "/assets/..%2F..%2Fsecret")).status).toBe(404);
  });

  it("liefert Vorschauen nur in festen Größen", async () => {
    const studio = setup();
    const assetId = await upload(studio, await picture("red", 1600, 800));
    const widthOf = async (query: string) => {
      const response = await call(studio, "GET", `/assets/${assetId}${query}`);
      return (await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width;
    };
    expect(await widthOf("?w=480")).toBe(480);
    expect(await widthOf("?w=481")).toBe(1600);
  });

  it("lehnt Dateien, die kein brauchbares Bild sind, beim Hochladen ab", async () => {
    const studio = setup();
    const errorOf = async (bytes: Buffer) => (await (await put(studio, bytes)).response.json()) as unknown;
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='500' height='500'/>");
    expect(await errorOf(svg)).toEqual({ error: "unsupported-image" });
    expect(await errorOf(await picture("red", 100, 100))).toEqual({ error: "image-too-small" });
  });

  it("erstellt bei doppeltem Klick nur ein Bild", async () => {
    const { model, generated } = fakeModel();
    const studio = setup({ model });
    const body = { texts: ["Tulpen"], idempotencyKey: randomUUID() };
    await Promise.all([run(studio, body), run(studio, body)]);
    expect(generated).toHaveLength(1);
  });

  it("stoppt vor dem Modellaufruf, wenn das Tagesbudget erreicht ist", async () => {
    const { model, generated } = fakeModel([], 0.5);
    const studio = setup({ model, limits: { dailyBudgetUsd: 1 } });
    const baseAssetId = await upload(studio, await picture("red"));
    const job = await run(studio, { task: "variants", baseAssetId, texts: ["", "", "", ""] });
    expect(generated).toHaveLength(2);
    expect(job.variants.filter((variant) => variant.error === "budget-exceeded")).toHaveLength(2);
  });

  it("rechnet Aufrufe nicht ab, die der Anbieter abgelehnt hat", async () => {
    const usages: ImageUsage[] = [];
    const { model } = fakeModel([], 0.5);
    let refuse = true;
    const studio = setup({
      model: { ...model, generate: (input) => (refuse ? Promise.reject(new StudioError("busy")) : model.generate(input)) },
      limits: { dailyBudgetUsd: 1 },
      onUsage: (usage) => void usages.push(usage),
    });
    const baseAssetId = await upload(studio, await picture("red"));
    const body = { task: "variants", baseAssetId, texts: ["", "", ""] };
    const failed = await run(studio, body);
    expect(failed.variants.map(({ error }) => error)).toEqual(expect.arrayContaining(["busy"]));
    await vi.waitFor(() => expect(usages.every(({ ok, modelCalls, costUsd }) => !ok && modelCalls === 1 && costUsd === 0)).toBe(true));

    // Das Budget von zwei Bildern steht noch ganz zur Verfügung
    refuse = false;
    const job = await run(studio, body);
    expect(job.variants.filter(({ status }) => status === "done")).toHaveLength(2);
    expect(job.variants.filter(({ error }) => error === "budget-exceeded")).toHaveLength(1);
  });

  it("weist unvollständige und übergroße Aufträge ab", async () => {
    const studio = setup({ limits: { maxVariants: 2 } });
    const baseAssetId = randomUUID();
    for (const body of [
      { texts: [""] },
      { task: "refine", baseAssetId, texts: [" "] },
      { task: "variants", texts: ["x"] },
      { task: "variants", baseAssetId, texts: ["a", "b", "c"] },
      { texts: ["x"], lookId: "gibt-es-nicht" },
    ]) {
      expect((await start(studio, body)).status).toBe(400);
    }
  });
});
