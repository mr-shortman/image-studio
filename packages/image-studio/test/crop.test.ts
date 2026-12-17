import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ratioOf, type ImagesJob, type Review, type StudioResult, type UploadTicket } from "../src/contract/index.js";
import {
  cropTargetFor,
  fillFrame,
  frameToView,
  maxZoom,
  nearestRatio,
  needsExtension,
  originalShare,
  outputSize,
  snapFrame,
  viewToFrame,
  wholeFrame,
} from "../src/react/CropDialog.js";
import { composeExtended, cropBytes, extendPlain, planCrop, TRANSITION_TOLERANCE } from "../src/server/crop.js";
import { buildExtendPrompt, buildReviewPrompt } from "../src/server/prompts.js";
import {
  createImageStudio,
  defaultLooks,
  demoModel,
  fileStorage,
  type GenerateInput,
  type ImageModel,
  type ImageStudioHandler,
  type ImageStudioOptions,
  type ReviewInput,
} from "../src/server/index.js";

const BASE = "http://localhost/api/studio";
const STAND: Review = { added: ["Kranzständer"], missing: [] };
let directory: string;

const picture = (color: string, width = 600, height = 400) =>
  sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();

/** Links rot, rechts blau: macht sichtbar, wo der Originalteil auf der Fläche sitzt. */
const twoTone = async (width = 1024, height = 1024) =>
  sharp({ create: { width, height, channels: 3, background: "red" } })
    .composite([{ input: await picture("blue", width / 2, height), left: width / 2, top: 0 }])
    .png()
    .toBuffer();

/** Oben rot, unten blau: Die Ränder links und rechts sind nicht einfarbig, dafür braucht es das Modell. */
const banded = async (width = 1024, height = 1024) =>
  sharp({ create: { width, height, channels: 3, background: "red" } })
    .composite([{ input: await picture("blue", width, height / 2), left: 0, top: height / 2 }])
    .png()
    .toBuffer();

/** Modell, das seine Aufrufe merkt. */
function fakeModel(reviews: Review[] = [], costPerImageUsd = 0) {
  const generated: GenerateInput[] = [];
  const model: ImageModel = {
    name: "test",
    costPerImageUsd,
    async generate(input) {
      generated.push(input);
      return picture(`hsl(${generated.length * 40}, 60%, 50%)`, 1024, 1024);
    },
    async review() {
      return reviews[0] ?? { added: [], missing: [] };
    },
  };
  return { model, generated };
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

const assetBytes = async (studio: ImageStudioHandler, assetId: string) =>
  Buffer.from(await (await call(studio, "GET", `/assets/${assetId}`)).arrayBuffer());

const pixelAt = async (bytes: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};

const cropBody = (baseAssetId: string, aspectRatio: string, crop: object) => ({
  task: "crop",
  baseAssetId,
  aspectRatio,
  crop,
  texts: [""],
});

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "image-studio-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

describe("Rahmenberechnung", () => {
  it("füllt das größte Format ohne Ergänzung", () => {
    const frame = fillFrame(1024, 1024, "16:9");
    expect(frame.width).toBeCloseTo(1);
    expect(frame.height).toBeCloseTo(9 / 16);
    expect(frame.x).toBeCloseTo(0);
    expect(frame.y).toBeCloseTo((1 - 9 / 16) / 2);
    expect(needsExtension(frame)).toBe(false);
    expect(originalShare(frame)).toBeCloseTo(1);
  });

  it("legt das ganze Bild zentriert in ein anderes Format", () => {
    const frame = wholeFrame(1600, 900, "9:16");
    expect(frame.width).toBeCloseTo(1);
    expect(frame.height).toBeCloseTo((1600 * 16) / 9 / 900);
    expect(needsExtension(frame)).toBe(true);
    // ≈ 32 %: „Ganzes Bild“ liegt zwischen allen Formaten über der 30-%-Grenze
    expect(originalShare(frame)).toBeCloseTo(0.3164, 3);
    expect(originalShare(wholeFrame(1024, 1024, "16:9"))).toBeCloseTo(9 / 16);
  });

  it("rechnet die Ausgabegröße", () => {
    expect(outputSize({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, 1600, 900)).toEqual({ width: 800, height: 450 });
  });

  it("wählt das nächstliegende Format", () => {
    expect(nearestRatio(1600, 900)).toBe("16:9");
    expect(nearestRatio(1024, 1024)).toBe("1:1");
    expect(nearestRatio(1536, 1024)).toBe("3:2");
    expect(nearestRatio(768, 1024)).toBe("3:4");
  });

  it("rastet Kanten unter 1 % ein und hält das Seitenverhältnis", () => {
    const snapped = snapFrame({ x: -0.005, y: 0.1, width: 1.01, height: 1.01 });
    expect(snapped.x).toBeCloseTo(0);
    expect(snapped.width).toBeCloseTo(1);
    expect(snapped.width / snapped.height).toBeCloseTo(1);
    // 5 % Überstand rastet nicht ein
    const far = { x: -0.05, y: 0, width: 1.1, height: 1.1 };
    expect(snapFrame(far)).toEqual(far);
  });

  it("macht aus einem Haarspalt auf allen Seiten keinen bezahlten Auftrag", () => {
    expect(needsExtension(snapFrame({ x: -0.005, y: -0.005, width: 1.01, height: 1.01 }))).toBe(false);
    // Modelle liefern 16:9 als 1376 × 768: „Ganzes Bild“ im selben Format bleibt kostenlos
    for (const [width, height, ratio] of [[1376, 768, "16:9"], [896, 1200, "3:4"], [928, 1152, "4:5"]] as const) {
      const snapped = snapFrame(wholeFrame(width, height, ratio));
      expect(needsExtension(snapped)).toBe(false);
      const out = outputSize(snapped, width, height);
      expect(Math.abs(out.width / out.height / ratioOf(ratio) - 1)).toBeLessThan(0.01);
    }
  });

  it("verschiebt beim Einrasten, statt unter die Mindestgröße zu schrumpfen", () => {
    const right = snapFrame({ x: -8 / 1024, y: 0.2, width: 0.5, height: 0.5 });
    expect(right).toEqual({ x: 0, y: 0.2, width: 0.5, height: 0.5 });
    const corner = snapFrame({ x: 0.505, y: 0.505, width: 0.5, height: 0.5 });
    expect(corner).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  });

  it("öffnet für einen Zuschnitt sein Ausgangsbild, auch wenn es nicht mehr freigegeben ist", () => {
    const image = (assetId: string, recipe: Partial<StudioResult["recipe"]> = {}): StudioResult => ({
      assetId,
      url: "",
      width: 1024,
      height: 1024,
      mimeType: "image/png",
      origin: "ai-product",
      recipe: { task: "proposal", look: { id: "x", version: 1 }, aspectRatio: "1:1", model: "test", texts: [], ...recipe },
    });
    const frame = { x: 0, y: 0.2, width: 1, height: 0.5625 };
    const crop = image("crop", { task: "crop", aspectRatio: "16:9", baseAssetId: "a", crop: { ...frame, extended: false } });
    expect(cropTargetFor(crop, [image("b"), crop, image("a")])).toMatchObject({ base: { assetId: "a" }, ratio: "16:9", frame });
    expect(cropTargetFor(image("b"), [])).toMatchObject({ base: { assetId: "b" }, ratio: "1:1" });
  });

  it("rechnet View und Rahmen hin und her", () => {
    const frame = fillFrame(1024, 1024, "4:3");
    const view = frameToView(frame, 1024, 1024, "4:3");
    expect(viewToFrame(view, 1024, 1024, "4:3")).toMatchObject({
      x: expect.closeTo(frame.x, 9),
      y: expect.closeTo(frame.y, 9),
      width: expect.closeTo(frame.width, 9),
      height: expect.closeTo(frame.height, 9),
    });
    // Bei 512 px langer Kante endet der Zoom
    expect(maxZoom(1024, "1:1")).toBeCloseTo(2);
    expect(outputSize(viewToFrame({ ...view, s: maxZoom(1024, "1:1") }, 1024, 1024, "1:1"), 1024, 1024).width).toBe(512);
  });
});

describe("Zuschnitt ohne Ergänzung (Weg A)", () => {
  it("schneidet aus dem Original aus, ohne das Modell aufzurufen", async () => {
    const { model, generated } = fakeModel([], 0.5);
    const studio = setup({ model });
    const source = await twoTone(1600, 900);
    const baseAssetId = await upload(studio, source);

    const job = await run(studio, cropBody(baseAssetId, "16:9", { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }));
    expect(job.variants[0]!.status).toBe("done");
    const result = job.variants[0]!.result!;
    expect(result).toMatchObject({ width: 800, height: 450, origin: "ai-full" });
    expect(result.recipe).toMatchObject({
      task: "crop",
      aspectRatio: "16:9",
      baseAssetId,
      crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5, extended: false },
    });
    // Kein Modellaufruf: das Zuschneiden ist kostenlos
    expect(generated).toHaveLength(0);
    // Der Ausschnitt ist der Originalbereich x 400 … 1200, unverändert: links rot, rechts blau
    const raw = (bytes: Uint8Array) => sharp(bytes).raw().toBuffer();
    expect(await raw(await assetBytes(studio, result.assetId))).toEqual(
      await raw(await sharp(source).extract({ left: 400, top: 225, width: 800, height: 450 }).png().toBuffer()),
    );
    const cropped = await assetBytes(studio, result.assetId);
    expect((await pixelAt(cropped, 50, 100))[0]).toBeGreaterThan(200);
    expect((await pixelAt(cropped, 750, 100))[2]).toBeGreaterThan(200);
  });

  it("übernimmt Wünsche, Herkunft und vorhandenen Befund", async () => {
    const { model, generated } = fakeModel([STAND]);
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const proposal = (await run(studio, { photoAssetId })).variants[0]!.result!;
    expect(proposal.review).toEqual(STAND);
    const refined = (
      await run(studio, { photoAssetId, task: "refine", baseAssetId: proposal.assetId, texts: ["mit Vase"] })
    ).variants[0]!.result!;

    const before = generated.length;
    const crop = (
      await run(studio, cropBody(refined.assetId, "1:1", { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }))
    ).variants[0]!.result!;
    expect(crop.review).toEqual(STAND);
    expect(crop.origin).toBe("ai-product");
    expect(crop.recipe.texts).toContain("mit Vase");
    expect(crop.recipe.baseAssetId).toBe(refined.assetId);
    // Nur Vorschlag, Korrektur und Änderung riefen das Modell auf, der Zuschnitt nicht
    expect(generated).toHaveLength(before);
  });
});

describe("Zuschnitt mit Ergänzung (Weg B)", () => {
  it("ergänzt die Ränder und behält den Originalteil", async () => {
    const studio = setup({ model: demoModel({ delayMs: 0 }) });
    const baseAssetId = await upload(studio, await twoTone());

    const job = await run(studio, cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9")));
    expect(job.variants[0]!.status).toBe("done");
    const result = job.variants[0]!.result!;
    expect(result.width).toBe(1820);
    expect(result.height).toBe(1024);
    expect(result.recipe.crop).toMatchObject({ extended: true });

    const bytes = await assetBytes(studio, result.assetId);
    // Links und rechts wurden fortgeschrieben, links rot, rechts blau
    expect((await pixelAt(bytes, 50, 512))[0]).toBeGreaterThan(200);
    expect((await pixelAt(bytes, 1750, 512))[2]).toBeGreaterThan(200);
    // In der Mitte sitzt der originale Bildteil
    expect((await pixelAt(bytes, 900, 512))[0]).toBeGreaterThan(200);
    expect((await pixelAt(bytes, 1400, 512))[2]).toBeGreaterThan(200);
  });

  describe("einfarbiger Rand", () => {
    /** Rotes Produkt in der Mitte auf einem Grund. */
    const onGround = async (background: { r: number; g: number; b: number; alpha: number }) =>
      sharp({ create: { width: 1024, height: 1024, channels: 4, background } })
        .composite([{ input: await picture("red", 400, 400) }])
        .png()
        .toBuffer();
    const extend = async (source: Buffer) => {
      const { model, generated } = fakeModel([], 0.5);
      const studio = setup({ model });
      const body = cropBody(await upload(studio, source), "16:9", wholeFrame(1024, 1024, "16:9"));
      const { status, result } = (await run(studio, body)).variants[0]!;
      return { status, result: result!, bytes: await assetBytes(studio, result!.assetId), generated };
    };

    it("setzt Weiß ohne Modell fort, ob deckend oder durchsichtig", async () => {
      for (const ground of [
        { r: 255, g: 255, b: 255, alpha: 1 },
        { r: 0, g: 0, b: 0, alpha: 0 },
      ]) {
        const { status, result, bytes, generated } = await extend(await onGround(ground));
        expect([status, generated.length]).toEqual(["done", 0]);
        expect(result).toMatchObject({ width: 1820, height: 1024, recipe: { crop: { extended: false } } });
        // Rand, Übergang und freier Teil des Originals sind weiß, das Produkt bleibt rot
        for (const x of [0, 50, 405, 500, 1819]) expect(await pixelAt(bytes, x, 100)).toEqual([255, 255, 255]);
        expect(await pixelAt(bytes, 910, 512)).toEqual([255, 0, 0]);
      }
    });

    it("lässt sich von leichtem Rauschen nicht beirren", async () => {
      const ground = await sharp({
        create: { width: 1024, height: 1024, channels: 3, background: "white", noise: { type: "gaussian", mean: 240, sigma: 2 } },
      })
        .png()
        .toBuffer();
      const { status, bytes, generated } = await extend(ground);
      expect([status, generated.length]).toEqual(["done", 0]);
      for (const value of await pixelAt(bytes, 50, 100)) expect(value).toBeGreaterThan(237);
    });

    it("fragt das Modell, sobald etwas bis an den Rand reicht oder er einen Verlauf hat", async () => {
      const white = await picture("white", 1024, 1024);
      const cut = await sharp(white).composite([{ input: await picture("green", 60, 20), left: 0, top: 500 }]).png().toBuffer();
      const gradient = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><linearGradient id="g" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#e6e6e6"/></linearGradient><rect width="1024" height="1024" fill="url(#g)"/></svg>`,
      );
      for (const source of [cut, await sharp(gradient).png().toBuffer()]) {
        const plan = await planCrop(source, wholeFrame(1024, 1024, "16:9"), "16:9");
        expect(await extendPlain(source, plan)).toBeNull();
      }
    });
  });

  it("schneidet links ab und ergänzt rechts, der Originalteil sitzt richtig", async () => {
    const studio = setup({ model: demoModel({ delayMs: 0 }) });
    const source = await twoTone();
    const baseAssetId = await upload(studio, source);
    // 20 % links abgeschnitten, rechts über das Bild hinaus
    const frame = { x: 200 / 1024, y: 0, width: 1820 / 1024, height: 1 };
    const result = (await run(studio, cropBody(baseAssetId, "16:9", frame))).variants[0]!.result!;
    expect(result.width).toBe(1820);

    const bytes = await assetBytes(studio, result.assetId);
    const raw = (buf: Uint8Array) => sharp(buf).raw().toBuffer();
    // Der Bereich links stammt aus dem Original bei x = 200 … 1024
    expect(await raw(await sharp(bytes).extract({ left: 0, top: 0, width: 824, height: 1024 }).png().toBuffer())).toEqual(
      await raw(await sharp(source).extract({ left: 200, top: 0, width: 824, height: 1024 }).png().toBuffer()),
    );
    // Rechts daneben sitzt der fortgesetzte blaue Rand
    expect((await pixelAt(bytes, 1500, 512))[2]).toBeGreaterThan(200);
  });

  it("deckt 16:9 zu 9:16 mit dem ganzen Bild ab und begrenzt auf 2048 px", async () => {
    const studio = setup({ model: demoModel({ delayMs: 0 }) });
    const baseAssetId = await upload(studio, await twoTone(1600, 900));
    const result = (
      await run(studio, cropBody(baseAssetId, "9:16", wholeFrame(1600, 900, "9:16")))
    ).variants[0]!.result!;
    expect(result.width).toBe(1152);
    expect(result.height).toBe(2048);
    expect(result.recipe.crop?.extended).toBe(true);
  });

  it("gilt der Rand als misslungen, wenn er nicht zum Original passt, und korrigiert einmal", async () => {
    const { model, generated } = fakeModel();
    const errors: unknown[] = [];
    const studio = setup({ model, onError: (error) => errors.push(error) });
    const baseAssetId = await upload(studio, await banded());
    const job = await run(studio, cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9")));
    expect(job.variants[0]!.status).toBe("failed");
    expect(job.variants[0]!.error).toBe("internal");
    // Der Betreiber erfährt den Grund
    expect(errors).toHaveLength(1);
    expect(String((errors[0] as Error).cause)).toContain("Farbabweichung");
    // Ein Versuch plus eine Korrektur, danach ist Schluss
    expect(generated).toHaveLength(2);
    expect(generated[1]!.extend?.seams).toEqual({ left: true, top: false, right: true, bottom: false });
    expect(generated[1]!.prompt).toContain("visible edge");
    // Das Ausgangsbild bleibt unberührt
    expect((await call(studio, "GET", `/assets/${baseAssetId}`)).status).toBe(200);
  });

  it("bezahlt keine Kontrolle für einen Rand, der ohnehin verworfen wird", async () => {
    const { model, generated } = fakeModel();
    const review = vi.fn(model.review!);
    const studio = setup({ model: { ...model, review } });
    const baseAssetId = await upload(studio, await banded());
    const body = cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9"));
    const job = await run(studio, { ...body, photoAssetId: baseAssetId });
    expect(job.variants[0]!.status).toBe("failed");
    expect(generated).toHaveLength(2);
    expect(review).not.toHaveBeenCalled();
  });

  it("lässt einen Fehlschlag die Auswahl unberührt und ist wiederholbar", async () => {
    const demo = demoModel({ delayMs: 0 });
    let calls = 0;
    const model: ImageModel = {
      ...demo,
      async generate(input) {
        if (++calls === 1) throw new Error("Schlüssel geheim-123");
        return demo.generate(input);
      },
    };
    const studio = setup({ model });
    const baseAssetId = await upload(studio, await twoTone());
    const body = cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9"));

    const failed = await run(studio, body);
    expect(failed.variants[0]!.status).toBe("failed");
    expect(JSON.stringify(failed)).not.toContain("geheim");
    const retry = await run(studio, body);
    expect(retry.variants[0]!.status).toBe("done");
    expect((await call(studio, "GET", `/assets/${baseAssetId}`)).status).toBe(200);
  });

  it("schickt Foto und Auftrag zum Fortsetzen in der richtigen Reihenfolge", async () => {
    const demo = demoModel({ delayMs: 0 });
    const generated: GenerateInput[] = [];
    const model: ImageModel = {
      ...demo,
      async generate(input) {
        generated.push(input);
        return demo.generate(input);
      },
    };
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const baseAssetId = await upload(studio, await twoTone());
    await run(studio, { ...cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9")), photoAssetId });
    expect(generated[0]!.images).toHaveLength(2);
    expect(generated[0]!.prompt).toContain("template for the product");

    await run(studio, cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9")));
    expect(generated[1]!.images).toHaveLength(1);
    expect(generated[1]!.prompt).toContain("Continue only the grey area of image 1");
  });

  it("erstellt bei doppeltem Klick nur ein Bild und kostet einmal", async () => {
    const demo = demoModel({ delayMs: 0 });
    let calls = 0;
    const model: ImageModel = {
      ...demo,
      costPerImageUsd: 0.5,
      async generate(input) {
        calls++;
        return demo.generate(input);
      },
    };
    const studio = setup({ model, limits: { dailyBudgetUsd: 1 } });
    const baseAssetId = await upload(studio, await twoTone());
    const body = { ...cropBody(baseAssetId, "16:9", wholeFrame(1024, 1024, "16:9")), idempotencyKey: randomUUID() };
    await Promise.all([run(studio, body), run(studio, body)]);
    expect(calls).toBe(1);
  });
});

describe("Befunde und Aufträge beim Ergänzen", () => {
  /** Modell, das die Fläche passend fortschreibt und je Aufruf den nächsten Befund liefert. */
  function matchingModel(reviews: Review[]) {
    const generated: GenerateInput[] = [];
    const reviewed: ReviewInput[] = [];
    const model: ImageModel = {
      name: "test",
      costPerImageUsd: 0,
      async generate(input) {
        generated.push(input);
        return banded();
      },
      async review(input) {
        reviewed.push(input);
        return reviews.shift() ?? { added: [], missing: [] };
      },
    };
    return { model, generated, reviewed };
  }

  async function extend(reviews: Review[]) {
    const { model, generated, reviewed } = matchingModel(reviews);
    const studio = setup({ model });
    const photoAssetId = await upload(studio, await picture("red"));
    const base = (await run(studio, { photoAssetId })).variants[0]!.result!;
    const before = generated.length;
    const body = { ...cropBody(base.assetId, "16:9", wholeFrame(1024, 1024, "16:9")), photoAssetId };
    const result = (await run(studio, body)).variants[0]!.result!;
    return { base, result, calls: generated.slice(before), reviewed };
  }

  it("bezahlt keine Korrektur für einen Befund, den schon das Ausgangsbild hat", async () => {
    const { base, result, calls, reviewed } = await extend([STAND, STAND, STAND]);
    expect(base.review).toEqual(STAND);
    expect(calls).toHaveLength(1);
    expect(result.review).toEqual(STAND);
    expect(reviewed.at(-1)!.extension).toMatchObject({ known: ["Kranzständer"], seams: { left: true, right: true } });
  });

  it("bezahlt keine Korrektur für bewusst abgeschnittene Teile", async () => {
    const { result, calls } = await extend([{ added: [], missing: [] }, { added: [], missing: ["Kerze"] }]);
    expect(calls).toHaveLength(1);
    expect(result.review).toBeUndefined();
  });

  it("korrigiert einmal, wenn im Rand ein neuer Gegenstand steht", async () => {
    const none = { added: [], missing: [] };
    const { result, calls } = await extend([none, { added: ["Vase"], missing: [] }, none]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.prompt).toContain('it contained "Vase"');
    expect(result.review).toBeUndefined();
  });

  it("nennt im Auftrag die echte Lage der grauen Fläche und keine leere Begründung", () => {
    const seams = { left: true, top: false, right: true, bottom: false };
    const prompt = buildExtendPrompt({ hasPhoto: true, seams, rejected: { added: [], missing: [] }, seam: true });
    expect(prompt).toContain("grey area at the left and right");
    expect(prompt).not.toContain("photo part on the left");
    expect(prompt).not.toContain("was rejected");
    expect(buildReviewPrompt([], "German", { extension: { seams, known: ["Vase"] } })).toContain('do not report again: "Vase"');
  });

  it("ergänzt im Demo-Modus jede Standard-Stimmung", async () => {
    const studio = setup({ model: demoModel({ delayMs: 0 }) });
    for (const { id } of defaultLooks) {
      const base = (await run(studio, { lookId: id, texts: ["Kranz"] })).variants[0]!.result!;
      for (const ratio of ["16:9", "9:16"] as const) {
        const body = cropBody(base.assetId, ratio, wholeFrame(base.width, base.height, ratio));
        expect((await run(studio, { ...body, lookId: id })).variants[0]!.status, `${id} ${ratio}`).toBe("done");
      }
    }
  }, 30_000);
});

describe("Plan und Naht", () => {
  it("rechnet bei EXIF-Drehung mit den gedrehten Maßen", async () => {
    const photo = await sharp(await twoTone(1600, 900)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    // Gedreht 900 × 1600: oben rot, unten blau
    const plan = await planCrop(photo, { x: 0, y: 0.4375, width: 1, height: 0.5625 }, "1:1");
    const cropped = await cropBytes(photo, plan);
    expect(await sharp(cropped).metadata()).toMatchObject({ width: 900, height: 900 });
    expect((await pixelAt(cropped, 450, 20))[0]).toBeGreaterThan(200);
    expect((await pixelAt(cropped, 450, 880))[2]).toBeGreaterThan(200);
  });

  it("prüft die übrigen Nähte auch dann, wenn ein Überstand auf 0 px gerundet wird", async () => {
    const source = await picture("red", 2000, 2000);
    const width = 2001 / 2000;
    const plan = await planCrop(source, { x: 0, y: 0, width, height: (width * 16) / 9 }, "9:16");
    expect(plan.seams).toEqual({ left: false, top: false, right: false, bottom: true });
    const { deviation } = await composeExtended(await picture("blue", 900, 1600), source, plan);
    expect(deviation).toBeGreaterThan(TRANSITION_TOLERANCE);
  });

  it("verwirft keinen guten Rand, wenn ein angeschnittenes Produkt kurz hinter der Naht endet", async () => {
    // Dunkles Produkt auf heller Fläche, oben angeschnitten. Es endet 12 px über dem Ausschnitt
    const scene = async (background: string) =>
      sharp({ create: { width: 1024, height: 1820, channels: 3, background } })
        .composite([{ input: await picture("#202024", 700, 600), left: 324, top: 398 - 12 }])
        .png()
        .toBuffer();
    const good = await scene("#e6e6e0");
    const source = await sharp(good).extract({ left: 0, top: 398, width: 1024, height: 1024 }).png().toBuffer();
    const plan = await planCrop(source, wholeFrame(1024, 1024, "9:16"), "9:16");
    expect((await composeExtended(good, source, plan)).deviation).toBeLessThan(2);
    // Stimmt nur das Produkt, aber nicht die Umgebung, bleibt der Versuch misslungen
    expect((await composeExtended(await scene("#b0a080"), source, plan)).deviation).toBeGreaterThan(TRANSITION_TOLERANCE);
  });
});

describe("Zuschnitt: Ablehnung ungültiger Rahmen", () => {
  it("lehnt falsches Verhältnis, NaN, zu klein und unter 30 % ab", async () => {
    const studio = setup();
    const wide = await upload(studio, await picture("red", 1600, 900));
    const square = await upload(studio, await picture("blue", 1024, 1024));

    // Falsches Seitenverhältnis: 800 × 450 ist kein 1:1
    expect((await start(studio, cropBody(wide, "1:1", { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }))).status).toBe(400);
    // Zu klein: 256 px lange Kante
    expect(
      (await start(studio, cropBody(square, "1:1", { x: 0.375, y: 0.375, width: 0.25, height: 0.25 }))).status,
    ).toBe(400);
    // Unter 30 % Original im Ausschnitt
    expect(
      (await start(studio, cropBody(square, "9:16", { x: -0.5, y: -1, width: 1.7578125, height: 3.125 }))).status,
    ).toBe(400);
    // Ohne Rahmen, mit Wunschtext und Zusatzformat bei proposal
    expect((await start(studio, { task: "crop", baseAssetId: square, aspectRatio: "1:1", texts: [""] })).status).toBe(400);
    expect(
      (await start(studio, { ...cropBody(square, "1:1", { x: 0, y: 0, width: 0.75, height: 0.75 }), texts: ["x"] }))
        .status,
    ).toBe(400);
    expect((await start(studio, { task: "proposal", aspectRatio: "9:16", texts: ["x"] })).status).toBe(400);
    // Kein Ausgangsbild
    expect((await start(studio, { task: "crop", aspectRatio: "1:1", crop: { x: 0, y: 0, width: 1, height: 1 }, texts: [""] })).status).toBe(400);

    // NaN über die Roh-Nachricht: 1e999 wird zu Infinity
    const raw = await studio.fetch(
      new Request(`${BASE}/jobs`, {
        method: "POST",
        headers: { "x-tenant": "a", "content-type": "application/json" },
        body: `{"idempotencyKey":"${randomUUID()}","task":"crop","lookId":"hell-neutral","aspectRatio":"1:1","locale":"de","baseAssetId":"${square}","texts":[""],"crop":{"x":1e999,"y":0,"width":0.75,"height":0.75}}`,
      }),
    );
    expect(raw.status).toBe(400);
  });
});