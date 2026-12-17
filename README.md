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
import { ImageStudio } from "@kalendium/image-studio/react";

<ImageStudio
  endpoint="/api/image-studio"
  product={{ id: "kranz-12" }}
  onSelect={(images) => saveToProduct(images)}
  theme={{ accent: "#1f5a41", onAccent: "#fff" }}
/>
```

Server, hier als Next.js-Route `app/api/image-studio/[...path]/route.ts`:

```ts
import { after } from "next/server";
import { createImageStudio, defaultLooks, gemini, postgresDatabase, r2Storage } from "@kalendium/image-studio/server";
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
- Nutzer können in Schritt 1 auch ein eigenes Bild als Hintergrund hochladen. `features={{ ownBackground: false }}` schaltet das ab.
- Fotos rechnet der Browser vor dem Hochladen um: höchstens 2048 px, ohne Metadaten wie den Aufnahmeort.
- Ein eigener Speicher (`StudioStorage`) braucht drei Methoden. Verträgt er wie R2 nur wenige Schreibvorgänge unter demselben Schlüssel,
  nennt er den Mindestabstand in `writeIntervalMs`.

### Über tRPC und mit eigenem Worker

Statt `fetch` als Route einzuhängen, lässt sich jede Funktion einzeln aufrufen. Den Zugriff prüft dann der Host:

```ts
const studio = createImageStudio({
  authorize: false, // fetch ist aus, es gibt nur as() und run()
  enqueue: (task) => queue.add("image-studio", task), // Aufträge laufen im Worker, weglassen für denselben Prozess
  onUsage: (usage) => recordUsage(usage), // ein Aufruf je Bild, z. B. für die Abrechnung pro Mandant
  …
});

studio.as({ tenantId }).startImages(input); // in der tRPC-Procedure, Fehler sind StudioError mit code
await studio.run(task);                     // im Worker
```

`imagesSchema`, `ideasSchema`, `uploadSchema` und `sessionSchema` sind Zod-Schemas für die Eingaben. Im Browser bekommt `endpoint`
statt einer Adresse einen `StudioClient`. Fehler meldet er als `StudioClientError` mit demselben `code`.
Nur die Bilder brauchen weiter eine GET-Adresse (`lookUrl`, `previewUrl` und `${basePath}/assets/:id`), z. B. mit
`studio.as(user).asset(id, width)`. Sie ändern sich nie: `Cache-Control: private, max-age=31536000, immutable` ohne `Vary: Cookie`,
sonst lädt der Browser sie nach jeder Erneuerung der Sitzung neu.

Die Ideen passend zum Bild (`ideas`) fragt der Server direkt, auch mit `enqueue`. Der Prozess hinter der Procedure braucht
dafür den Gemini-Schlüssel. Lässt der `StudioClient` die Funktion weg, gelten die festen Ideen.

### Seitenleiste und Datenbank

Jeder Durchlauf des Wizards steht in der Seitenleiste und lässt sich fortsetzen oder archivieren. Was gerade entsteht, liegt unten
unter „In Arbeit“ (eingeklappt sind die neuesten zwei zu sehen) und kommt fertig wieder nach oben. Mit `product.id` zeigt sie nur Durchläufe dieses Produkts. `sidebar={false}` blendet sie aus.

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

## Anpassen

Von wenig nach viel. Alles lässt sich kombinieren, und `pnpm dev` zeigt jede Stufe als Beispiel.

| Ziel | Mittel |
|---|---|
| Farben, Formen, Schrift, Abstände | `theme` |
| Texte, Anrede, weitere Sprache | `text` |
| Seitenleiste, Schritte und Formate weglassen | `sidebar`, `features`, `aspectRatios` |
| Einzelne Elemente gestalten | `::part(name)`, `classNames`, `css` |
| Button, Dialog oder ganze Schritte ersetzen | `components` |
| Komplett eigene Oberfläche | `useImageStudio()` |

### Aussehen, Texte und Ablauf

```tsx
<ImageStudio
  theme={{ accent: "var(--primary)", radius: "4px", radiusControl: "4px", space: "3px", colorScheme: "light" }}
  text={{ photoTitle: "Welches Gesteck möchtest du zeigen?", errors: { busy: "Bitte gleich noch einmal." } }}
  features={{ variants: false, withoutPhoto: false, wish: false, ownBackground: false }}
  aspectRatios={["4:5", "1:1"]}
  maxImages={3}
/>
```

- Alle Werte stehen in [theme.ts](packages/image-studio/src/react/theme.ts). Im CSS der App heißen sie `--is-accent`, `--is-radius-control` usw.
- Ohne `colorScheme` folgen Hell und Dunkel dem `color-scheme` der App. Schaltet sie nur eine Klasse um, `colorScheme` mitgeben.
- Alle Texte stehen in [strings.ts](packages/image-studio/src/react/strings.ts). `locale` bleibt `"de"` oder `"en"` und bestimmt auch die Sprache der Bildkontrolle.
- Die deutschen Texte duzen. Für die Sie-Form gibt es fertige: `import { germanFormal }` und `text={germanFormal}`.
- Ohne `variants` wird das Bild aus Schritt 2 direkt übernommen.
- `maxImages` sagt, für wie viele Bilder der Host noch Platz hat. Sind mehr ausgewählt, lassen sie sich nicht übernehmen.
- Vorschläge für den besonderen Wunsch und für Varianten macht ein kleines Modell passend zum Bild (`ideasModel` in `gemini()`). Wer
  `text.wishIdeas` oder `text.variantIdeas` angibt, bekommt genau diese, und das Modell wird nicht gefragt. `wishIdeas: []` schaltet sie ab.
- Hinweise während der Wartezeit stehen in `text.waitingTips`, die angekündigte Dauer in `text.creatingLead`. Den Bereich ersetzt `components.Waiting`.
- In einem eigenen Dialog: den Rahmen mit `::part(root) { border: 0 }` und `theme.radiusFrame: "0"` entfernen, nicht mit `borderWidth`, das gilt für
  alle Linien. Escape in einem Dialog des Studios erreicht den Host nicht, er kann seinen eigenen also einfach damit schließen.
- Das Studio füllt eine vorgegebene Höhe aus, z. B. `style={{ height: "100%" }}`. Passt ein Schritt nicht hinein, scrollt nur sein Inhalt,
  die Hauptaktion bleibt stehen. Die Mindesthöhe regelt `theme.minHeight`, die größte Höhe der Bilder `theme.stageHeight`.

### Einzelne Elemente

Jedes Element hat einen Namen aus [slots.ts](packages/image-studio/src/react/slots.ts). Im CSS der App:

```css
.studio::part(root) { border: 0; }
.studio::part(button-primary) { text-transform: uppercase; }
```

(`.studio` ist der eigene `className` am `<ImageStudio>`.) In der Prop `css` heißen dieselben Elemente `.is-root` und `.is-button-primary`.

### Komponenten und Klassen der App

Das Studio liegt normalerweise in einem Shadow Root. CSS der App wirkt dort nicht, also auch nicht auf eigene Komponenten.
Mit `isolated={false}` liegt es normal im Dokument:

```tsx
import { ImageStudio, useStudio, type StudioComponents } from "@kalendium/image-studio/react";

// Außerhalb des Renderns anlegen, sonst geht der Zustand der Komponenten verloren
const components: Partial<StudioComponents> = {
  Button: ({ tone, busy, ...props }) => (
    <Button type="button" variant={tone === "primary" ? "default" : "ghost"} {...props} disabled={props.disabled || busy} />
  ),
  Stepper: () => <Progress value={useStudio().state.step} max={3} />,
};

<ImageStudio isolated={false} cssLayer="image-studio" components={components} classNames={{ root: "border-0 shadow-lg" }} />
```

Damit Klassen von Tailwind 4 Vorrang haben, die Ebene des Studios einmal im CSS der App einordnen:

```css
@layer theme, base, image-studio, components, utilities;
```

- Austauschbar ist alles in [components.ts](packages/image-studio/src/react/components.ts), vom Icon über Seitenleiste und Zuschnitt-Dialog bis zum ganzen Schritt.
- `useStudio()` liefert eigenen Komponenten Zustand und Aktionen, `defaultComponents` die mitgelieferten zum Weiterverwenden.
- Ausblenden: `components={{ Stepper: () => null }}`.
- `unstyled` lässt das mitgelieferte CSS ganz weg.

### Eigene Oberfläche

`useImageStudio()` liefert Durchläufe, Upload, Aufträge, Versionen, Zuschnitt, Auswahl und Wiederaufnahme ohne eine Zeile Oberfläche:

```tsx
const studio = useImageStudio({ endpoint: "/api/image-studio", onSelect });
// studio.choosePhoto(file), studio.propose(), studio.refine("heller"), studio.finish([result]) …
```

Ein vollständiges Beispiel steht in [Headless.tsx](examples/vite/src/Headless.tsx).

## Entwickeln

```sh
pnpm test
pnpm typecheck
```
