import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImagesJob, Review, UploadTicket } from "../src/contract/index.js";
import {
  createImageStudio,
  defaultLooks,
  fileStorage,
  type GenerateInput,
  type IdeasInput,
  type ImageModel,
  type ImageStudioHandler,
  type ImageStudioOptions,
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
