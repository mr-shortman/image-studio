import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, resolve, sep } from "node:path";

export type StoredObject = { bytes: Buffer; contentType: string };

export interface StudioStorage {
  get(key: string): Promise<StoredObject | null>;
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Schreibt nur, wenn der Schlüssel frei ist. Liefert false, wenn er schon existiert. Muss atomar sein. */
  putIfAbsent(key: string, bytes: Uint8Array, contentType: string): Promise<boolean>;
  /** Mindestabstand zwischen zwei Schreibvorgängen unter demselben Schlüssel, falls der Speicher einen verlangt. */
  writeIntervalMs?: number;
  /** Direkter Upload aus dem Browser, z. B. eine vorsignierte R2-URL. Ohne diese Methode nimmt der Handler den Upload an. */
  createUpload?(
    key: string,
    contentType: string,
  ): Promise<{ url: string; method: "PUT"; headers: Record<string, string> }>;
}

/** Speichert auf der lokalen Platte. Gedacht für Entwicklung und Tests. */
export function fileStorage(options: { directory: string }): StudioStorage {
  const root = resolve(options.directory);
  const pathOf = (key: string) => {
    const path = resolve(root, key);
    if (!path.startsWith(root + sep)) throw new Error(`Ungültiger Schlüssel: ${key}`);
    return path;
  };
  // Inhaltstyp und Daten liegen in einer Datei, damit ein Schreibvorgang genügt
  const encode = (bytes: Uint8Array, contentType: string) =>
    Buffer.concat([Buffer.from(`${contentType}\n`), bytes]);

  return {
    async get(key) {
      try {
        const raw = await readFile(pathOf(key));
        const end = raw.indexOf(10);
        return { contentType: raw.toString("utf8", 0, end), bytes: raw.subarray(end + 1) };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async put(key, bytes, contentType) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, encode(bytes, contentType));
      await rename(temporary, path);
    },
    async putIfAbsent(key, bytes, contentType) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      try {
        await writeFile(path, encode(bytes, contentType), { flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    },
  };
}
