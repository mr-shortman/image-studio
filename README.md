# Image Studio

Einbettbares Studio, das aus einem Handyfoto einheitliche Shopbilder macht: Foto hochladen, Vorschlag verfeinern, Varianten erstellen. Eine
React-Komponente und ein Server-Handler. Hintergründe stehen in [SPEC.md](SPEC.md).

## Ausprobieren

Voraussetzungen: Node ab 22.18 und pnpm.

```sh
pnpm install
cp .env.example .env   # Gemini-Schlüssel und R2-Zugang eintragen
pnpm dev               # Vite-Beispiel: http://localhost:5180
pnpm dev:next          # Next.js-Beispiel: http://localhost:3100
```

Ohne Schlüssel liefert das Studio Platzhalter, ohne R2-Zugang speichert es lokal.

## Einbinden

Komponente, läuft in Vite und Next.js ohne CSS-Import:

```tsx
import { ImageStudio } from "image-studio/react";

<ImageStudio
  endpoint="/api/image-studio"
  product={{ id: "kranz-12" }}
  onSelect={(images) => saveToProduct(images)}
  style={{ "--is-accent": "#1f5a41", "--is-on-accent": "#fff" }}
/>
```

Server, hier als Next.js-Route `app/api/image-studio/[...path]/route.ts`:

```ts
import { after } from "next/server";
import { createImageStudio, defaultLooks, gemini, postgresDatabase, r2Storage } from "image-studio/server";
import { Pool } from "pg";

const studio = createImageStudio({
  basePath: "/api/image-studio",
  looks: defaultLooks,
  model: gemini({ apiKey: process.env.GEMINI_API_KEY! }),
  storage: r2Storage({
    accountId: process.env.R2_ACCOUNT_ID!,
    bucket: process.env.R2_BUCKET!,
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    jurisdiction: "eu", // nur bei Buckets mit EU-Jurisdiktion
  }),
  database: postgresDatabase({ client: new Pool({ connectionString: process.env.DATABASE_URL }) }), // optional
  authorize: async (request) => getStudioUser(request), // { tenantId } oder null
  limits: { maxVariants: 8, dailyBudgetUsd: 5 },
  waitUntil: after,
});

export const GET = studio.fetch;
export const POST = studio.fetch;
export const PUT = studio.fetch;
```

- Eine reine Vite-App braucht ein kleines Backend, siehe [examples/vite/server.ts](examples/vite/server.ts).
- Die Beispiele lassen jeden zu (`authorize`) und lauschen deshalb nur auf `localhost`.
- Eigene Stimmungen: `looks` um `{ id, version, label, setImage }` ergänzen. `setImage` ist das Bild einer leeren Kulisse.

### Seitenleiste und Datenbank

Jeder Durchlauf des Wizards steht in der Seitenleiste und lässt sich fortsetzen oder archivieren. Was gerade entsteht, liegt unten eingeklappt
unter „In Arbeit“ und kommt fertig wieder nach oben. Mit `product.id` zeigt sie nur Durchläufe dieses Produkts. `sidebar={false}` blendet sie aus.

| `database` | Wo die Durchläufe liegen |
|---|---|
| nicht gesetzt | Im Browser des Nutzers, nur auf diesem Gerät |
| `postgresDatabase({ client })` | In eurer Postgres, auf jedem Gerät gleich. Fertige Bilder trägt der Server selbst ein |
| eigenes Objekt | Jede andere Datenbank: drei Methoden nach `StudioDatabase` |

- `client` ist alles mit `query(text, values)`: `Pool` aus `pg` oder Neon, PGlite. Für postgres.js:
  `{ query: async (text, values) => ({ rows: await sql.unsafe(text, values) }) }`
- Die Tabelle `image_studio_sessions` entsteht beim ersten Zugriff. Für eigene Migrationen `createTable: false` setzen und
  `postgresSchema()` ausführen. Den Namen ändert `table`, auch mit Schema.
- In Postgres steht der Stand der Durchläufe. Fotos und Bilder liegen weiter im `storage`.
- Wer die Datenbank später ergänzt: Durchläufe aus dem Browser werden nicht übertragen.

Theme-Variablen: `--is-accent`, `--is-on-accent`, `--is-surface`, `--is-ground`, `--is-text`, `--is-muted`,
`--is-border`, `--is-danger`, `--is-radius`, `--is-font`. Hell und Dunkel folgen dem `color-scheme` der App.

## Entwickeln

```sh
pnpm test
pnpm typecheck
```
