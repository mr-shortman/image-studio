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
import { createImageStudio, defaultLooks, gemini, r2Storage } from "image-studio/server";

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

Theme-Variablen: `--is-accent`, `--is-on-accent`, `--is-surface`, `--is-ground`, `--is-text`, `--is-muted`,
`--is-border`, `--is-danger`, `--is-radius`, `--is-font`. Hell und Dunkel folgen dem `color-scheme` der App.

## Entwickeln

```sh
pnpm test
pnpm typecheck
```
