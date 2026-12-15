import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImagesJob, ImagesRequest, Review, UploadTicket } from "../src/contract/index.js";
import {
  createImageStudio,
  defaultLooks,
  fileStorage,
  type GenerateInput,
  type ImageModel,
  type ImageStudioHandler,
  type ImageStudioOptions,
  type ImagesTask,
  type ImageUsage,
  type ReviewInput,
} from "../src/server/index.js";

const BASE = "http://localhost/api/studio";
const CLEAN: Review = { added: [], missing: [] };
const STAND: Review = { added: ["Kranzständer"], missing: [] };
let directory: string;

const picture = (color: string, width = 600, height = 400) =>
  sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();

/** Modell, das seine Aufrufe merkt und die Kontrolle nach Drehbuch beantwortet. */
function fakeModel(reviews: Review[] = [], costPerImageUsd = 0) {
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

  it("zeigt das bessere Bild mit Hinweis, wenn auch die Korrektur bemängelt wird", async () => {
    const worse: Review = { added: ["Vase", "Tisch"], missing: [] };
    const { model, generated } = fakeModel([STAND, worse]);
    const studio = setup({ model });
    const result = (await run(studio, { photoAssetId: await upload(studio, await picture("red")) })).variants[0]!.result!;
    expect(generated).toHaveLength(2);
    expect(result.review).toEqual(STAND);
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
