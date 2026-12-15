import type { Session, SessionPage, StudioConfig } from "../contract/index.js";
import type { Api } from "./api.js";

/** Wo die Durchläufe liegen. Der Rest der Oberfläche merkt keinen Unterschied. */
export type SessionBackend = {
  list(query: { archived: boolean; after?: string }, signal: AbortSignal): Promise<SessionPage>;
  /** Liefert die Zeit, unter der der Stand jetzt gespeichert ist. */
  save(session: Session, leaving: boolean): Promise<number>;
};

export function createBackend(api: Api, endpoint: string, config: StudioConfig, productId: string | null) {
  return config.sessions.storage === "database"
    ? serverBackend(api, productId)
    : browserBackend(`image-studio:3:${JSON.stringify([endpoint, config.sessions.scope, productId])}:`);
}

function serverBackend(api: Api, productId: string | null): SessionBackend {
  return {
    list: ({ archived, after }, signal) =>
      api.sessions(
        {
          ...(productId === null ? {} : { product: productId }),
          ...(archived ? { archived: "1" } : {}),
          ...(after ? { after } : {}),
        },
        signal,
      ),
    save: async ({ id, updatedAt: _, ...session }, leaving) => (await api.saveSession(id, session, leaving)).updatedAt,
  };
}

/** Ein Eintrag je Durchlauf, damit sich zwei offene Tabs nicht gegenseitig überschreiben. */
export function browserBackend(prefix: string): SessionBackend {
  const read = (key: string): Session[] => {
    try {
      const session = JSON.parse(localStorage.getItem(key) ?? "null") as Session | null;
      return session && Array.isArray(session.state?.versions) && Array.isArray(session.state.shots) ? [session] : [];
    } catch {
      return [];
    }
  };
  return {
    async list({ archived }) {
      let keys: string[] = [];
      try {
        keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix));
      } catch {
        // Speicher gesperrt. Das Speichern meldet es dem Nutzer
      }
      const sessions = keys.flatMap(read).filter((session) => (session.archivedAt !== null) === archived);
      return { sessions, next: null };
    },
    async save(session) {
      localStorage.setItem(prefix + session.id, JSON.stringify(session));
      return session.updatedAt;
    },
  };
}
