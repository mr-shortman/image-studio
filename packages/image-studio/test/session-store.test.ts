import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STATE, type ImagesJob, type Session } from "../src/contract/index.js";
import { browserBackend, type SessionBackend } from "../src/react/session-backend.js";
import { createSessionStore } from "../src/react/session-store.js";

const memory = () => {
  const data: Record<string, unknown> = {};
  Object.defineProperties(data, {
    getItem: { value: (key: string) => data[key] ?? null },
    removeItem: { value: (key: string) => void delete data[key] },
    setItem: { value: (key: string, value: string) => void (data[key] = value) },
  });
  return data as unknown as Storage;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", memory());
  vi.stubGlobal("sessionStorage", memory());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Follow = Parameters<typeof createSessionStore>[0]["follow"];

type Options = { backend?: SessionBackend; follow?: Follow; resumeLatest?: boolean; openKey?: string };

async function open(options: Options = {}) {
  const store = createSessionStore({
    backend: options.backend ?? browserBackend("test:"),
    follow: options.follow ?? (() => new Promise(() => {})),
    productId: null,
    openKey: options.openKey ?? "open",
    settingsKey: "settings",
    resumeLatest: options.resumeLatest ?? false,
    onError: () => "internal",
  });
  await store.load();
  const openId = () => store.getSnapshot().openId;
  const type = (text: string) => store.update(openId(), (state) => ({ ...state, text }));
  return { store, openId, type, texts: () => store.getSnapshot().sessions.map((session) => session.state.text) };
}
const running = { id: "s1", text: "", jobId: "j1", index: 0, variant: { status: "running", step: "generating" } } as const;
const doneJob = { id: "j1", status: "done", variants: [{ index: 0, text: "", status: "done", result: { assetId: "a" } }] } as ImagesJob;

describe("Durchläufe im Browser", () => {
  it("listet Leeres nicht und macht nach dem Neuladen an derselben Stelle weiter", async () => {
    const first = await open();
    expect(first.texts()).toEqual([]);
    first.type("Tulpen");
    first.store.create();
    first.store.create();
    vi.advanceTimersByTime(5);
    first.type("Rosen");
    expect(first.texts()).toEqual(["Rosen", "Tulpen"]);
    const id = first.openId();
    first.store.stop();

    const second = await open();
    expect(second.texts()).toEqual(["Rosen", "Tulpen"]);
    expect(second.openId()).toBe(id);
  });

  it("archiviert, öffnet dann einen leeren Durchlauf und holt beim Weiterarbeiten zurück", async () => {
    const { store, type, openId } = await open();
    type("Tulpen");
    const id = openId();
    store.archive(id, true);
    expect(openId()).not.toBe(id);
    expect(store.get(id)!.archivedAt).not.toBeNull();
    store.stop();

    const again = await open({ resumeLatest: true });
    expect(again.texts()).toEqual([]);
    await again.store.loadMore(true);
    again.store.open(id);
    again.store.started(id, (state) => ({ ...state, versions: [running] }));
    expect(again.store.get(id)!.archivedAt).toBeNull();
  });

  it("beginnt nach dem Übernehmen ein neues Bild, ohne Seitenleiste bleibt das letzte offen", async () => {
    const { store, type, openId } = await open();
    type("Tulpen");
    const id = openId();
    store.update(id, (state) => ({ ...state, takenOver: true }));
    store.stop();

    const again = await open();
    expect(again.openId()).not.toBe(id);
    expect(again.texts()).toEqual(["Tulpen"]);
    again.store.stop();
    expect((await open({ resumeLatest: true })).openId()).toBe(id);
  });

  it("übernimmt Stimmung und Format für das nächste Produkt", async () => {
    const { store, openId } = await open();
    const look = { lookId: "own", backgroundAssetId: "wand", aspectRatio: "4:5" } as const;
    store.started(openId(), (state) => ({ ...state, ...look, text: "Tulpen", versions: [running] }));
    store.stop();

    const other = await open({ openKey: "anderes Produkt", backend: browserBackend("anderes:") });
    expect(other.store.get(other.openId())!.state).toEqual({ ...EMPTY_STATE, ...look });
  });

  it("meldet im Hintergrund fertige Bilder, bis sie angesehen wurden", async () => {
    let finish = (_: ImagesJob) => {};
    const { store, openId } = await open({
      follow: (_, __, onChange) => new Promise((done) => (finish = (job) => (onChange(job), done()))),
    });
    const id = openId();
    store.started(id, (state) => ({ ...state, versions: [running] }));
    store.create();
    finish(doneJob);
    expect(store.getSnapshot().fresh.has(id)).toBe(true);
    expect(store.get(id)!.state.versions[0]!.variant!.status).toBe("done");
    store.open(id);
    expect(store.getSnapshot().fresh.has(id)).toBe(false);
  });
});

describe("Abgleich mit dem Server", () => {
  function server() {
    const saved = new Map<string, Session>();
    let clock = 1_000_000;
    const state = { offline: false, saves: 0 };
    const backend: SessionBackend = {
      list: async ({ archived }) => ({
        sessions: [...saved.values()].filter((session) => (session.archivedAt !== null) === archived),
        next: null,
      }),
      async save(session) {
        state.saves++;
        if (state.offline) throw new Error("offline");
        saved.set(session.id, { ...session, updatedAt: ++clock });
        return clock;
      },
    };
    const edit = (id: string, change: Partial<Session>) => saved.set(id, { ...saved.get(id)!, ...change, updatedAt: ++clock });
    return { saved, state, backend, edit };
  }

  it("fasst Tippen zusammen und versucht es nach einem Ausfall erneut", async () => {
    const { backend, state, saved } = server();
    const { store, type, openId } = await open({ backend });
    state.offline = true;
    for (const text of ["T", "Tu", "Tul"]) type(text);
    await vi.advanceTimersByTimeAsync(700);
    expect(state.saves).toBe(1);
    expect(store.getSnapshot().unsaved).toBe(true);
    state.offline = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.getSnapshot().unsaved).toBe(false);
    expect(saved.get(openId())!.state.text).toBe("Tul");
  });

  it("übernimmt Änderungen anderer Geräte, aber nicht über eigene ungespeicherte", async () => {
    const { backend, edit } = server();
    const { store, type, openId } = await open({ backend });
    type("Tulpen");
    const id = openId();
    await vi.advanceTimersByTimeAsync(700);
    edit(id, { state: { ...EMPTY_STATE, text: "vom Handy" } });
    await store.refresh();
    expect(store.get(id)!.state.text).toBe("vom Handy");
    type("hier getippt");
    edit(id, { state: { ...EMPTY_STATE, text: "wieder vom Handy" } });
    await store.refresh();
    expect(store.get(id)!.state.text).toBe("hier getippt");
    await vi.advanceTimersByTimeAsync(700);
    edit(id, { archivedAt: 5 });
    await store.refresh();
    expect(store.get(id)!.archivedAt).toBe(5);
  });
});
