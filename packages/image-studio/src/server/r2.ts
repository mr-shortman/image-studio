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

/** Speichert in Cloudflare R2. Der Bucket bleibt privat, Bilder liefert der Handler aus. */
export function r2Storage(options: R2Options): StudioStorage {
  const { accountId, bucket, accessKeyId, secretAccessKey, jurisdiction, prefix } = options;
  for (const [name, value] of Object.entries({ accountId, bucket, accessKeyId, secretAccessKey })) {
    if (!value) throw new Error(`image-studio: r2Storage braucht '${name}'.`);
  }
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 3 });
  const host = `${accountId}.${jurisdiction ? `${jurisdiction}.` : ""}r2.cloudflarestorage.com`;
  const urlOf = (key: string) =>
    `https://${host}/${bucket}/${[...(prefix?.split("/").filter(Boolean) ?? []), ...key.split("/")].map(encodeURIComponent).join("/")}`;

  async function fail(action: string, response: Response): Promise<never> {
    const code = /<Code>(.*?)<\/Code>/.exec(await response.text())?.[1] ?? "";
    throw new Error(`R2 ${action}: ${response.status} ${code}`.trim());
  }
  const put = (key: string, bytes: Uint8Array, contentType: string, headers: Record<string, string> = {}) =>
    client.fetch(urlOf(key), {
      method: "PUT",
      body: new Uint8Array(bytes),
      headers: { "content-type": contentType, ...headers },
    });

  return {
    async get(key) {
      const response = await client.fetch(urlOf(key));
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) return fail("GET", response);
      return {
        bytes: Buffer.from(await response.arrayBuffer()),
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
      };
    },
    async put(key, bytes, contentType) {
      const response = await put(key, bytes, contentType);
      if (!response.ok) await fail("PUT", response);
    },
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
