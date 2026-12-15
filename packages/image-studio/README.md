# @kalendium/image-studio

Einbettbares Studio, das aus einem Handyfoto einheitliche Shopbilder macht: Foto hochladen, Vorschlag verfeinern,
Varianten erstellen.

| Einstieg | Inhalt |
|---|---|
| `@kalendium/image-studio/react` | `<ImageStudio>` und `useImageStudio()` |
| `@kalendium/image-studio/server` | `createImageStudio()`, `r2Storage()`, `gemini()`, `postgresDatabase()` |

**Über HTTP:** `createImageStudio({ basePath, authorize, … }).fetch` als Route einhängen und der Komponente
`endpoint="/api/image-studio"` geben.

**Über tRPC:** `authorize: false` setzen, die Funktionen aus `studio.as({ tenantId })` in Procedures aufrufen und der
Komponente als `endpoint` einen `StudioClient` geben. Mit `enqueue` laufen die Aufträge im Worker des Hosts, der
`studio.run(task)` aufruft. `onUsage` meldet Verbrauch und Kosten je Bild. Bilder brauchen weiter eine GET-Adresse.

Die ausführliche Anleitung steht im README des Repositorys `image-studio`.

Veröffentlichen mit `npm publish`, nicht mit pnpm: Die Registry verlangt das README in den Metadaten.
