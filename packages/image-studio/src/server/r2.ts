import { AwsClient } from "aws4fetch";
import type { StudioStorage } from "./storage.js";

export type R2Options = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Muss zum Bucket passen. Buckets mit EU-Jurisdiktion haben eine eigene Adresse. */
  jurisdiction?: "eu";
  /** Ordner im Bucket, falls er auch anderes enthält. */
  prefix?: string;
  /**
   * Browser laden Fotos direkt zu R2 hoch statt über den Handler. Braucht eine CORS-Regel am Bucket,
   * lohnt sich bei Hosting mit kleiner Grenze für die Anfragegröße.
   */
  directUpload?: boolean;
};

const UPLOAD_SECONDS = 600;
const TIMEOUT_MS = 60_000;
/** R2 nimmt je Schlüssel einen Schreibvorgang pro Sekunde an. Etwas mehr, weil Anfragen verschieden lange brauchen. */
const WRITE_INTERVAL_MS = 1200;
/** Wartezeiten, wenn die Verbindung abreißt. Antworten mit 429 und 5xx wiederholt schon aws4fetch. */
const RECONNECT_MS = [300, 1000];

/** Speichert in Cloudflare R2. Der Bucket bleibt privat, Bilder liefert der Handler aus. */
export function r2Storage(options: R2Options): StudioStorage {
  const { accountId, bucket, accessKeyId, secretAccessKey, jurisdiction, prefix } = options;
  for (const [name, value] of Object.entries({ accountId, bucket, accessKeyId, secretAccessKey })) {
    if (!value) throw new Error(`image-studio: r2Storage braucht '${name}'.`);
  }
  // Die Account-ID wird Teil der Adresse. Steht hier versehentlich der geheime Schlüssel, landete er in DNS und Logs
  if (!/^[0-9a-f]{32}$/i.test(accountId)) {
    throw new Error("image-studio: 'accountId' ist keine Cloudflare-Account-ID (32 Zeichen aus 0-9 und a-f).");
  }
  // Bei zu schnellen Schreibvorgängen antwortet R2 mit 429. Das Warten muss über die Sekunde hinausreichen
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 5, initRetryMs: 250 });
  const host = `${accountId}.${jurisdiction ? `${jurisdiction}.` : ""}r2.cloudflarestorage.com`;
  const urlOf = (key: string) =>
    `https://${host}/${bucket}/${[...(prefix?.split("/").filter(Boolean) ?? []), ...key.split("/")].map(encodeURIComponent).join("/")}`;

  async function fail(action: string, response: Response): Promise<never> {
    const code = /<Code>(.*?)<\/Code>/.exec(await response.text())?.[1] ?? "";
    throw new Error(`R2 ${action}: ${response.status} ${code}`.trim());
  }
  const send = (key: string, init: RequestInit = {}) =>
    client.fetch(urlOf(key), { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const put = (key: string, bytes: Uint8Array, contentType: string, headers: Record<string, string> = {}) =>
    send(key, { method: "PUT", body: new Uint8Array(bytes), headers: { "content-type": contentType, ...headers } });

  return {
    writeIntervalMs: WRITE_INTERVAL_MS,
    get: (key) =>
      reconnecting(async () => {
        const response = await send(key);
        if (response.status === 404) {
          await response.body?.cancel();
          return null;
        }
        if (!response.ok) return fail("GET", response);
        return {
          bytes: Buffer.from(await response.arrayBuffer()),
          contentType: response.headers.get("content-type") ?? "application/octet-stream",
        };
      }),
    async put(key, bytes, contentType) {
      const response = await reconnecting(() => put(key, bytes, contentType));
      if (!response.ok) await fail("PUT", response);
    },
    // Ohne neuen Versuch: War der erste doch angekommen, sähe der Schlüssel danach fremd belegt aus
    async putIfAbsent(key, bytes, contentType) {
      const response = await put(key, bytes, contentType, { "if-none-match": "*" });
      if (response.status === 412) return false;
      if (!response.ok) await fail("PUT", response);
      return true;
    },
    ...(options.directUpload
      ? {
          async createUpload(key: string, contentType: string) {
            const signed = await client.sign(`${urlOf(key)}?X-Amz-Expires=${UPLOAD_SECONDS}`, {
              method: "PUT",
              headers: { "content-type": contentType },
              aws: { signQuery: true, allHeaders: true },
            });
            return { url: signed.url, method: "PUT" as const, headers: { "content-type": contentType } };
          },
        }
      : {}),
  };
}

/** fetch wirft einen TypeError, wenn die Verbindung abreißt oder gar nicht zustande kommt. */
async function reconnecting<T>(task: () => Promise<T>): Promise<T> {
  for (const wait of RECONNECT_MS) {
    try {
      return await task();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  return task();
}
