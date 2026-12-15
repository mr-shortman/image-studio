import type { Session } from "../contract/index.js";

export type SessionQuery = {
  tenantId: string;
  productId: string | null;
  archived: boolean;
  limit: number;
  /** Nur Durchläufe, die in der Reihenfolge nach diesem kommen. */
  after?: { updatedAt: number; id: string };
};

/**
 * Speichert die Durchläufe der Nutzer. Für Postgres gibt es `postgresDatabase`, andere Datenbanken
 * binden diese drei Methoden selbst an. Die Bilder liegen weiter im `storage`.
 */
export interface StudioDatabase {
  /** Zuletzt geänderte zuerst, bei gleicher Zeit nach id absteigend. */
  listSessions(query: SessionQuery): Promise<Session[]>;
  getSession(tenantId: string, id: string): Promise<Session | null>;
  /**
   * Legt den Durchlauf an oder ersetzt ihn, `createdAt` bleibt dabei erhalten. Eine id gilt nur innerhalb
   * ihres Mandanten. Mit `ifUpdatedAt` wird nur ersetzt, was seitdem unverändert ist, sonst kommt false zurück.
   */
  saveSession(tenantId: string, session: Session, options?: { ifUpdatedAt?: number }): Promise<boolean>;
}
