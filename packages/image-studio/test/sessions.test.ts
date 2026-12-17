import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  EMPTY_STATE,
  applyJob,
  statusOf,
  type ImagesJob,
  type Session,
  type SessionPage,
  type SessionState,
  type Shot,
  type StudioConfig,
} from "../src/contract/index.js";
import {
  createImageStudio,
  defaultLooks,
  fileStorage,
  postgresDatabase,
  postgresSchema,
  type ImageModel,
  type ImageStudioHandler,
  type StudioDatabase,
} from "../src/server/index.js";

let client: PGlite;
let directory: string;

beforeAll(async () => {
  client = await PGlite.create();
});
afterAll(() => client.close());
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "image-studio-"));
  await client.exec("drop table if exists image_studio_sessions");
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const session = (change: Partial<Session> = {}): Session => ({
  id: randomUUID(),
  productId: null,
  createdAt: 1000,
  updatedAt: 1000,
  archivedAt: null,
  state: { ...EMPTY_STATE, text: "Tulpen" },
  ...change,
});

describe("postgresDatabase", () => {
  const all = { tenantId: "a", productId: null, archived: false, limit: 10 };

  it("speichert, ersetzt und behält den Zeitpunkt der Erstellung", async () => {
    const database = postgresDatabase({ client });
    const first = session({ state: { ...EMPTY_STATE, text: `O'Brien "${"{}"}" 🌷` } });
    await database.saveSession("a", first);
    expect(await database.getSession("a", first.id)).toEqual(first);
    await database.saveSession("a", { ...first, createdAt: 5, updatedAt: 1765802400123, archivedAt: 7 });
    expect(await database.getSession("a", first.id)).toEqual({ ...first, updatedAt: 1765802400123, archivedAt: 7 });
  });

  it("trennt Mandanten, Produkte und Archiv, auch bei gleicher id", async () => {
    const database = postgresDatabase({ client });
    const own = session();
    await database.saveSession("a", own);
    await database.saveSession("b", { ...own, state: { ...EMPTY_STATE, text: "fremd" } });
    await database.saveSession("a", session({ productId: "kranz" }));
    await database.saveSession("a", session({ archivedAt: 5 }));
    expect(await database.listSessions(all)).toEqual([own]);
    expect(await database.listSessions({ ...all, productId: "kranz" })).toHaveLength(1);
    expect(await database.listSessions({ ...all, archived: true })).toHaveLength(1);
  });

  it("überschreibt nichts, was sich inzwischen geändert hat", async () => {
    const database = postgresDatabase({ client });
    const first = session();
    await database.saveSession("a", first);
    expect(await database.saveSession("a", { ...first, updatedAt: 3000 }, { ifUpdatedAt: 2000 })).toBe(false);
    expect(await database.saveSession("a", { ...first, updatedAt: 3000 }, { ifUpdatedAt: 1000 })).toBe(true);
  });

  it("arbeitet mit eigener Migration und prüft den Tabellennamen", async () => {
    await client.exec(`create schema if not exists shop; ${postgresSchema("shop.runs")}; ${postgresSchema("shop.runs")}`);
    const database = postgresDatabase({ client, table: "shop.runs", createTable: false });
    await database.saveSession("a", session());
    expect(await database.listSessions(all)).toHaveLength(1);
    expect(() => postgresDatabase({ client, table: 'x"; drop table y' })).toThrow(/Tabellenname/);
  });
});

const BASE = "http://localhost/api/studio";

function setup(options: { database?: StudioDatabase; generate?: () => Promise<Buffer> } = {}) {
  const picture = () => sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } }).png().toBuffer();
  const model: ImageModel = { name: "test", costPerImageUsd: 0, generate: options.generate ?? picture };
  return createImageStudio({
    basePath: "/api/studio",
    looks: defaultLooks,
    storage: fileStorage({ directory }),
    authorize: (request) => ({ tenantId: request.headers.get("x-tenant") ?? "a" }),
    model,
    onError: () => {},
    ...(options.database ? { database: options.database } : {}),
  });
}

async function call<T>(studio: ImageStudioHandler, method: string, path: string, body?: unknown, tenant = "a") {
  const response = await studio.fetch(
    new Request(BASE + path, {
      method,
      headers: { "x-tenant": tenant, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: (await response.json()) as T };
}
const write = (state: SessionState, change = {}) => ({ productId: null, createdAt: 1, archivedAt: null, state, ...change });
const runningShot = (jobId: string): Shot => ({
  id: randomUUID(),
  text: "Tulpen",
  jobId,
  index: 0,
  variant: { status: "running", step: "generating" },
});

describe("Durchläufe auf dem Server", () => {
  it("bietet ohne Datenbank keine Durchläufe an und sagt das dem Browser", async () => {
    const studio = setup();
    expect((await call<StudioConfig>(studio, "GET", "/config")).body.sessions.storage).toBe("browser");
    expect((await call(studio, "GET", "/sessions")).status).toBe(404);
  });

  it("blättert lückenlos, auch bei gleicher Zeit, und zeigt fremden Mandanten nichts", async () => {
    const database = postgresDatabase({ client });
    const studio = setup({ database });
    for (let i = 0; i < 60; i++) await database.saveSession("a", session({ updatedAt: 1000 + Math.floor(i / 20) }));
    const first = (await call<SessionPage>(studio, "GET", "/sessions")).body;
    const second = (await call<SessionPage>(studio, "GET", `/sessions?after=${first.next}`)).body;
    expect(new Set([...first.sessions, ...second.sessions].map(({ id }) => id)).size).toBe(60);
    expect(second.next).toBeNull();
    expect((await call<SessionPage>(studio, "GET", "/sessions", undefined, "b")).body.sessions).toEqual([]);
    expect((await call(studio, "GET", "/sessions?after=quatsch")).status).toBe(400);
  });

  it("trägt fertige Bilder selbst ein, auch wenn der Browser schon zu ist", async () => {
    const database = postgresDatabase({ client });
    let finish = () => {};
    const wait = new Promise<void>((done) => (finish = done));
    const studio = setup({
      database,
      generate: async () => {
        await wait;
        return sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } }).png().toBuffer();
      },
    });
    const id = randomUUID();
    const jobId = randomUUID();
    const job = { idempotencyKey: jobId, task: "proposal", lookId: "hell-neutral", aspectRatio: "1:1", locale: "de" };
    await call(studio, "POST", "/jobs", { ...job, texts: ["Tulpen"], sessionId: id });
    await call(studio, "PUT", `/sessions/${id}`, write({ ...EMPTY_STATE, step: 2, versions: [runningShot(jobId)] }));
    expect(statusOf((await database.getSession("a", id))!.state)).toBe("working");
    finish();
    await expect.poll(async () => statusOf((await database.getSession("a", id))!.state)).toBe("review");
  });

  it("holt beim Laden nach, was beim Fertigwerden noch nicht gespeichert war", async () => {
    const database = postgresDatabase({ client });
    const studio = setup({ database });
    const jobId = randomUUID();
    const job = { idempotencyKey: jobId, task: "proposal", lookId: "hell-neutral", aspectRatio: "1:1", locale: "de" };
    await call(studio, "POST", "/jobs", { ...job, texts: ["Tulpen"], sessionId: randomUUID() });
    await expect.poll(async () => (await call<ImagesJob>(studio, "GET", `/jobs/${jobId}`)).body.status).toBe("done");
    const late = randomUUID();
    await call(studio, "PUT", `/sessions/${late}`, write({ ...EMPTY_STATE, versions: [runningShot(jobId)] }));
    const lost = randomUUID();
    await call(studio, "PUT", `/sessions/${lost}`, write({ ...EMPTY_STATE, versions: [runningShot(randomUUID())] }));
    const { sessions } = (await call<SessionPage>(studio, "GET", "/sessions")).body;
    const status = (id: string) => statusOf(sessions.find((item) => item.id === id)!.state);
    expect([status(late), status(lost)]).toEqual(["review", "failed"]);
    expect(statusOf((await database.getSession("a", late))!.state)).toBe("review");
  });

  it("behält Ausgangsbild und Zwischenstand, damit Wiederholen nach dem Neuladen geht", async () => {
    const database = postgresDatabase({ client });
    const studio = setup({ database });
    const id = randomUUID();
    const change: Shot = {
      ...runningShot(randomUUID()),
      baseAssetId: randomUUID(),
      variant: { status: "failed", error: "busy", previewAssetId: randomUUID() },
    };
    const state: SessionState = { ...EMPTY_STATE, step: 3, versions: [change], shots: [{ ...change, id: randomUUID() }] };
    expect((await call(studio, "PUT", `/sessions/${id}`, write(state))).status).toBe(200);
    expect((await database.getSession("a", id))!.state).toEqual(state);
  });

  it("lehnt Unsinn ab, säubert Text und übernimmt keine fremden Adressen", async () => {
    const database = postgresDatabase({ client });
    const studio = setup({ database });
    const id = randomUUID();
    const assetId = randomUUID();
    expect((await call(studio, "PUT", `/sessions/${id}`, write({ ...EMPTY_STATE, step: 9 } as never))).status).toBe(400);
    const shot: Shot = {
      id: randomUUID(),
      text: "",
      variant: {
        status: "done",
        result: {
          assetId,
          url: "javascript:alert(1)",
          width: 1,
          height: 1,
          mimeType: "image/png",
          origin: "ai-full",
          recipe: { task: "proposal", look: { id: "x", version: 1 }, aspectRatio: "1:1", model: "m", texts: [] },
        },
      },
    };
    const background = { lookId: "own", backgroundAssetId: randomUUID() };
    const state = { ...EMPTY_STATE, ...background, text: "a\0b\ud83d", versions: [shot] };
    expect((await call(studio, "PUT", `/sessions/${id}`, write(state))).status).toBe(200);
    const saved = (await database.getSession("a", id))!.state;
    expect(saved.text).toBe("ab�");
    expect(saved).toMatchObject(background);
    expect(saved.versions[0]!.variant!.result!.url).toBe(`/api/studio/assets/${assetId}`);
  });
});

describe("Zuschnitte in Durchläufen", () => {
  const frame = { x: -0.2, y: 0, width: 1.4, height: 1 };

  it("speichert Rahmen und Zusatzformat, damit Wiederholen nach dem Neuladen geht", async () => {
    const database = postgresDatabase({ client });
    const studio = setup({ database });
    const id = randomUUID();
    const crop = { baseAssetId: randomUUID(), baseWidth: 1024, baseHeight: 1024, ratio: "9:16", frame } as const;
    const shot: Shot = {
      id: randomUUID(),
      text: "",
      crop,
      variant: {
        status: "done",
        step: "cropping",
        result: {
          assetId: randomUUID(),
          url: "",
          width: 576,
          height: 1024,
          mimeType: "image/png",
          origin: "ai-full",
          recipe: {
            task: "crop",
            look: { id: "x", version: 1 },
            aspectRatio: "9:16",
            model: "m",
            texts: [],
            crop: { ...frame, extended: true },
          },
        },
      },
    };
    expect((await call(studio, "PUT", `/sessions/${id}`, write({ ...EMPTY_STATE, step: 3, shots: [shot] }))).status).toBe(200);
    const saved = (await database.getSession("a", id))!.state.shots[0]!;
    expect(saved.crop).toEqual(crop);
    expect(saved.variant!.result!.recipe).toEqual(shot.variant!.result!.recipe);
  });

  it("wählt bei einem fertigen Zuschnitt und einer fertigen Korrektur das Ausgangsbild ab", () => {
    const jobId = randomUUID();
    const crop = { baseAssetId: "base", baseWidth: 1, baseHeight: 1, ratio: "4:3", frame } as const;
    const variants = [{ index: 0, text: "", status: "done", result: { assetId: "neu" } as never }] as const;
    for (const origin of [{ crop }, { baseAssetId: "base" }]) {
      const state: SessionState = { ...EMPTY_STATE, selected: ["base", "other"], shots: [{ ...runningShot(jobId), ...origin }] };
      expect(applyJob(state, { id: jobId, status: "done", variants: [...variants] }).selected).toEqual(["other", "neu"]);
    }
  });
});

describe("applyJob", () => {
  it("wählt nur frisch fertige Varianten aus und lässt Unverändertes in Ruhe", () => {
    const jobId = randomUUID();
    const state: SessionState = { ...EMPTY_STATE, shots: [runningShot(jobId)] };
    const job: ImagesJob = { id: jobId, status: "running", variants: [{ index: 0, text: "", status: "running", step: "generating" }] };
    expect(applyJob(state, job)).toBe(state);
    const done = applyJob(state, {
      ...job,
      status: "done",
      variants: [{ ...job.variants[0]!, status: "done", step: undefined, result: { assetId: "x" } as never }],
    });
    expect(done.selected).toEqual(["x"]);
    const deselected = { ...done, selected: [] };
    expect(applyJob(deselected, { ...job, variants: [{ index: 0, text: "", status: "done" }] }).selected).toEqual([]);
  });
});
