import type { Session } from "../contract/index.js";
import type { StudioDatabase } from "./database.js";

/** Passt direkt auf `Pool` und `Client` aus `pg`, auf Neon und auf PGlite. */
export type PostgresClient = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

export type PostgresOptions = {
  client: PostgresClient;
  /** Auch mit Schema, z. B. "shop.image_studio_sessions". */
  table?: string;
  /** Legt die Tabelle beim ersten Zugriff an. Aus, wenn eigene Migrationen `postgresSchema()` ausführen. */
  createTable?: boolean;
};

const DEFAULT_TABLE = "image_studio_sessions";

function quoted(table: string): string {
  const parts = table.split(".");
  if (parts.length > 2 || !parts.every((part) => /^[a-z_][a-z0-9_]{0,50}$/i.test(part))) {
    throw new Error(`image-studio: Ungültiger Tabellenname '${table}'.`);
  }
  return parts.map((part) => `"${part}"`).join(".");
}

/** SQL für eigene Migrationen. Mehrfaches Ausführen schadet nicht. */
export function postgresSchema(table: string = DEFAULT_TABLE): string {
  const name = table.split(".").at(-1)!;
  return `create table if not exists ${quoted(table)} (
  tenant_id text not null,
  id uuid not null,
  product_id text,
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  primary key (tenant_id, id)
);
create index if not exists "${name}_recent" on ${quoted(table)} (tenant_id, product_id, updated_at desc, id desc);`;
}

/** Speichert die Durchläufe in Postgres. Die Verbindung bringt der Host mit. */
export function postgresDatabase(options: PostgresOptions): StudioDatabase {
  const { client } = options;
  const table = quoted(options.table ?? DEFAULT_TABLE);
  let ready: Promise<unknown> | undefined;

  async function query(text: string, values: unknown[]): Promise<unknown[]> {
    if (options.createTable !== false) {
      // Die Sperre verhindert, dass zwei Serverprozesse die Tabelle gleichzeitig anlegen
      ready ??= client
        .query(`do $$ begin perform pg_advisory_xact_lock(7305291846); ${postgresSchema(options.table)} end $$`)
        .catch((error: unknown) => {
          ready = undefined; // Beim nächsten Zugriff erneut versuchen
          throw error;
        });
      await ready;
    }
    return (await client.query(text, values)).rows;
  }

  const millis = (column: string) => `(extract(epoch from ${column}) * 1000)::float8 as ${column}`;
  const columns = `id, product_id, state, ${["created_at", "updated_at", "archived_at"].map(millis).join(", ")}`;
  const time = (value: number | null) => (value === null ? null : new Date(value).toISOString());

  return {
    async listSessions({ tenantId, productId, archived, limit, after }) {
      const rows = await query(
        `select ${columns} from ${table}
         where tenant_id = $1 and product_id is not distinct from $2::text
           and (archived_at is not null) = $3::boolean
           and ($4::timestamptz is null or (updated_at, id) < ($4::timestamptz, $5::uuid))
         order by ${table}.updated_at desc, id desc limit $6::int`,
        [tenantId, productId, archived, time(after?.updatedAt ?? null), after?.id ?? null, limit],
      );
      return rows.map(toSession);
    },
    async getSession(tenantId, id) {
      const rows = await query(`select ${columns} from ${table} where tenant_id = $1 and id = $2::uuid`, [tenantId, id]);
      return rows[0] ? toSession(rows[0]) : null;
    },
    async saveSession(tenantId, session, { ifUpdatedAt } = {}) {
      const { id, productId, state, createdAt, updatedAt, archivedAt } = session;
      // Über text, weil manche Treiber einen String für jsonb sonst ein zweites Mal kodieren
      const change = [tenantId, id, productId, JSON.stringify(state), time(updatedAt), time(archivedAt)];
      const rows =
        ifUpdatedAt === undefined
          ? await query(
              `insert into ${table} (tenant_id, id, product_id, state, updated_at, archived_at, created_at)
               values ($1, $2::uuid, $3, $4::text::jsonb, $5::timestamptz, $6::timestamptz, $7::timestamptz)
               on conflict (tenant_id, id) do update set product_id = excluded.product_id, state = excluded.state,
                 updated_at = excluded.updated_at, archived_at = excluded.archived_at
               returning id`,
              [...change, time(createdAt)],
            )
          : await query(
              `update ${table} set product_id = $3, state = $4::text::jsonb, updated_at = $5::timestamptz,
                 archived_at = $6::timestamptz
               where tenant_id = $1 and id = $2::uuid and updated_at = $7::timestamptz
               returning id`,
              [...change, time(ifUpdatedAt)],
            );
      return rows.length > 0;
    },
  };
}

function toSession(row: unknown): Session {
  const { id, product_id, state, created_at, updated_at, archived_at } = row as Record<string, unknown>;
  return {
    id: String(id),
    productId: product_id as string | null,
    createdAt: Math.round(Number(created_at)),
    updatedAt: Math.round(Number(updated_at)),
    archivedAt: archived_at === null ? null : Math.round(Number(archived_at)),
    state: (typeof state === "string" ? JSON.parse(state) : state) as Session["state"],
  };
}
