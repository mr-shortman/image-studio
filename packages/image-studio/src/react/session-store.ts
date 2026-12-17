import {
  EMPTY_STATE,
  applyJob,
  failJob,
  isEmpty,
  runningJobs,
  type AspectRatio,
  type Session,
  type SessionState,
} from "../contract/index.js";
import { ApiError, type Api, type StudioErrorCode } from "./api.js";
import type { SessionBackend } from "./session-backend.js";

const SAVE_DELAY_MS = 600;
const RETRY_MS = 10_000;

export type SessionList = {
  sessions: Session[];
  openId: string;
  /** Im Hintergrund fertig geworden und noch nicht angesehen. */
  fresh: ReadonlySet<string>;
  /** Gibt es noch ältere, die nicht geladen sind? */
  moreActive: boolean;
  moreArchived: boolean;
  archiveLoaded: boolean;
  /** Der letzte Versuch zu speichern ist gescheitert, ein neuer folgt. */
  unsaved: boolean;
};

type Entry = {
  session: Session;
  /** Stand des Servers, von dem die Änderungen hier ausgehen. 0: noch nie gespeichert. */
  savedAt: number;
  dirty: boolean;
  saving: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

export type SessionStore = ReturnType<typeof createSessionStore>;

/** Hält alle Durchläufe eines Produkts, speichert Änderungen und verfolgt Bilder, die gerade entstehen. */
export function createSessionStore(options: {
  backend: SessionBackend;
  follow: Api["follow"];
  productId: string | null;
  /** Merkt sich pro Tab, welcher Durchlauf offen ist. */
  openKey: string;
  /** Merkt sich im Browser Stimmung und Format für das nächste Produkt. */
  settingsKey: string;
  /** Ohne gemerkten Durchlauf mit dem letzten weitermachen statt mit einem leeren. */
  resumeLatest: boolean;
  /** Format des ersten Durchlaufs. */
  aspectRatio?: AspectRatio;
  onError: (error: unknown) => StudioErrorCode;
}) {
  const { backend, productId, openKey, settingsKey, onError } = options;
  const lifetime = new AbortController();
  const entries = new Map<string, Entry>();
  const following = new Set<string>();
  const listeners = new Set<() => void>();
  const fresh = new Set<string>();
  const next = { active: null as string | null, archived: null as string | null };
  let openId = "";
  let archiveLoaded = false;
  const failedSaves = new Set<string>();

  const build = (): SessionList => ({
    sessions: [...entries.values()]
      .filter((entry) => entry.savedAt > 0 || !isEmpty(entry.session.state))
      .map((entry) => entry.session)
      .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1)),
    openId,
    fresh: new Set(fresh),
    moreActive: next.active !== null,
    moreArchived: next.archived !== null,
    archiveLoaded,
    unsaved: failedSaves.size > 0,
  });
  let snapshot = build();
  const emit = () => {
    snapshot = build();
    for (const listener of listeners) listener();
  };

  // --------------------------------------------------------------- Speichern

  async function flush(entry: Entry, leaving = false): Promise<void> {
    clearTimeout(entry.timer);
    if (!entry.dirty || (entry.saving && !leaving)) return;
    const { session } = entry;
    const { id } = session;
    entry.dirty = false;
    entry.saving = true;
    let delay = SAVE_DELAY_MS;
    try {
      entry.savedAt = await backend.save(session, leaving);
      // Die Uhr des Servers gilt, sonst stimmt die Reihenfolge zwischen Geräten nicht
      if (entry.session === session) entry.session = { ...session, updatedAt: entry.savedAt };
      if (failedSaves.delete(id)) emit();
    } catch (error) {
      entry.dirty = true;
      delay = RETRY_MS;
      if (!failedSaves.has(id)) {
        failedSaves.add(id);
        onError(error);
        emit();
      }
    }
    entry.saving = false;
    if (entry.dirty && !lifetime.signal.aborted) entry.timer = setTimeout(() => void flush(entry), delay);
  }

  function change(entry: Entry, update: Partial<Session>, save: "now" | "soon" | "never") {
    entry.session = { ...entry.session, ...update, ...(save === "never" ? {} : { updatedAt: Date.now() }) };
    if (save !== "never" && (entry.savedAt > 0 || !isEmpty(entry.session.state))) {
      if (entry.savedAt === 0 && entry.session.id === openId) rememberInTab();
      entry.dirty = true;
      clearTimeout(entry.timer);
      if (save === "now") void flush(entry);
      else entry.timer = setTimeout(() => void flush(entry), SAVE_DELAY_MS);
    }
    track(entry);
    emit();
  }

  // ------------------------------------------------------ Bilder in Arbeit

  function track(entry: Entry) {
    const { id } = entry.session;
    for (const jobId of runningJobs(entry.session.state)) {
      if (following.has(jobId)) continue;
      following.add(jobId);
      const apply = (update: (state: SessionState) => SessionState) => {
        const current = entries.get(id);
        if (!current || lifetime.signal.aborted) return;
        const before = current.session.state;
        const state = update(before);
        if (state === before) return;
        // Zwischenschritte kennt der Server selbst, gespeichert wird erst ein fertiges Bild
        const finished = runningJobs(state).length < runningJobs(before).length;
        if (finished && id !== openId) fresh.add(id);
        change(current, { state }, finished ? "now" : "never");
      };
      options
        .follow(jobId, lifetime.signal, (job) => {
          if (job.status !== "running") following.delete(jobId);
          apply((state) => {
            const next = applyJob(state, job);
            return job.status === "running" ? next : failJob(next, jobId, "internal");
          });
        })
        .catch((error: unknown) => {
          if (lifetime.signal.aborted) return;
          const code = onError(error);
          following.delete(jobId);
          apply((state) => failJob(state, jobId, code === "offline" ? "timeout" : code));
        });
    }
  }

  // ------------------------------------------------------------------ Laden

  /** Übernimmt, was neuer ist als hier. Eigene ungespeicherte Änderungen haben Vorrang. */
  function merge(sessions: Session[]) {
    for (const session of sessions) {
      const entry = entries.get(session.id);
      if (!entry) entries.set(session.id, { session, savedAt: session.updatedAt, dirty: false, saving: false });
      else if (!entry.dirty && !entry.saving && session.updatedAt > entry.savedAt) {
        entry.session = session;
        entry.savedAt = session.updatedAt;
      }
      track(entries.get(session.id)!);
    }
  }

  async function loadPage(archived: boolean, { after, refresh = false }: { after?: string; refresh?: boolean } = {}) {
    const list = archived ? "archived" : "active";
    const page = await backend.list({ archived, ...(after ? { after } : {}) }, lifetime.signal);
    if (lifetime.signal.aborted) return;
    merge(page.sessions);
    // Beim Auffrischen bleibt stehen, bis wohin der Nutzer schon geblättert hat
    if (!refresh || (archived && !archiveLoaded)) next[list] = page.next;
    if (archived) archiveLoaded = true;
    emit();
  }

  function remember(id: string) {
    openId = id;
    fresh.delete(id);
    for (const [other, entry] of entries) {
      if (other !== id && entry.savedAt === 0 && isEmpty(entry.session.state)) entries.delete(other);
    }
    rememberInTab();
  }

  /** Für das Neuladen. Ein leerer Durchlauf wird nicht gespeichert und deshalb auch nicht gemerkt. */
  function rememberInTab() {
    const entry = entries.get(openId);
    try {
      if (entry && (entry.savedAt > 0 || !isEmpty(entry.session.state))) sessionStorage.setItem(openKey, openId);
      else sessionStorage.removeItem(openKey);
    } catch {
      // Ohne Speicher geht es nach dem Neuladen mit einem leeren Durchlauf weiter
    }
  }

  /** Was der nächste Durchlauf übernimmt, auch bei einem anderen Produkt. So wirken alle Bilder wie aus einem Shooting. */
  const settingsOf = ({ lookId, backgroundAssetId, aspectRatio }: SessionState): Partial<SessionState> => ({
    ...(lookId ? { lookId } : {}),
    ...(backgroundAssetId ? { backgroundAssetId } : {}),
    aspectRatio,
  });
  function rememberSettings(state: SessionState) {
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settingsOf(state)));
    } catch {
      // Dann beginnt das nächste Produkt mit den Vorgaben
    }
  }
  function lastSettings(): Partial<SessionState> {
    const current = entries.get(openId);
    if (current) return settingsOf(current.session.state);
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as SessionState | null;
      if (saved) return settingsOf(saved);
    } catch {
      // siehe rememberSettings
    }
    return options.aspectRatio ? { aspectRatio: options.aspectRatio } : {};
  }

  /** Beginnt einen neuen Durchlauf. Stimmung, eigener Hintergrund und Format kommen vom letzten. */
  function create(state: Partial<SessionState> = {}, open = true): string {
    const now = Date.now();
    const entry: Entry = {
      session: {
        id: crypto.randomUUID(),
        productId,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        state: { ...EMPTY_STATE, ...lastSettings(), ...state },
      },
      savedAt: 0,
      dirty: false,
      saving: false,
    };
    entries.set(entry.session.id, entry);
    if (open) remember(entry.session.id);
    change(entry, {}, "now");
    return entry.session.id;
  }

  const leave = () => {
    for (const entry of entries.values()) void flush(entry, true);
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    get: (id: string) => entries.get(id)?.session,

    /** Lädt die Liste und öffnet den Durchlauf, der in diesem Tab zuletzt offen war. */
    async load() {
      await loadPage(false);
      let remembered: string | null = null;
      try {
        remembered = sessionStorage.getItem(openKey);
      } catch {
        // siehe rememberInTab
      }
      if (remembered && !entries.has(remembered)) await loadPage(true);
      if (lifetime.signal.aborted) return;
      const latest = options.resumeLatest ? snapshot.sessions.find((session) => session.archivedAt === null)?.id : undefined;
      const last = remembered ? entries.get(remembered)?.session : undefined;
      // Übernommen heißt fertig, dann geht es mit dem nächsten Bild los. Ohne Liste wäre das alte danach unerreichbar
      const id = last && (options.resumeLatest || !last.state.takenOver) ? last.id : latest;
      if (id) {
        remember(id);
        emit();
      } else create();
    },
    /** Holt Änderungen von anderen Geräten. */
    async refresh() {
      try {
        // Auch das Archiv, denn dorthin kann ein anderes Gerät etwas verschoben haben
        await Promise.all([loadPage(false, { refresh: true }), loadPage(true, { refresh: true })]);
      } catch (error) {
        if (!lifetime.signal.aborted) onError(error);
      }
    },
    async loadMore(archived: boolean) {
      const after = archived ? next.archived : next.active;
      if (!archived && after === null) return;
      await loadPage(archived, after === null ? {} : { after });
    },
    open(id: string) {
      if (!entries.has(id)) return;
      remember(id);
      emit();
    },
    create,
    /** now: sofort speichern, weil eine verlorene Änderung Geld kostet. */
    update(id: string, update: (state: SessionState) => SessionState, save: "now" | "soon" = "soon") {
      const entry = entries.get(id);
      if (entry) change(entry, { state: update(entry.session.state) }, save);
    },
    /** Trägt neue Bilder ein. Wer an etwas Archiviertem weiterarbeitet, holt es damit zurück. */
    started(id: string, update: (state: SessionState) => SessionState) {
      const entry = entries.get(id);
      if (!entry) return;
      change(entry, { state: { ...update(entry.session.state), takenOver: false }, archivedAt: null }, "now");
      rememberSettings(entry.session.state);
    },
    archive(id: string, archived: boolean) {
      const entry = entries.get(id);
      if (!entry) return;
      change(entry, { archivedAt: archived ? Date.now() : null }, "now");
      if (archived && id === openId) create();
    },
    leave,
    stop() {
      leave();
      lifetime.abort();
      for (const entry of entries.values()) clearTimeout(entry.timer);
    },
  };
}
