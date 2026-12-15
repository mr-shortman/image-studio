# Image Studio: Spezifikation

Stand: 15.12.2026 · Status: läuft lokal mit Nano Banana 3 und Cloudflare R2

## 1. Ziel

Ein einbettbares Studio, das aus einem Handyfoto einheitliche Shopbilder macht. Erste Nutzer sind Floristikbetriebe.

1. Das Produkt ist im Ergebnis eindeutig dasselbe: gleiche Blüten, Farben, Anzahl und Schrift.
2. Alle Produkte mit derselben Stimmung wirken wie aus einem Shooting.
3. Wer das Studio zum ersten Mal sieht, kommt ohne Erklärung zum fertigen Bild.
4. Eine Next.js- oder Vite-App bindet es mit einer Komponente und einer Server-Route ein.

**Nicht enthalten:** Prompts oder Modellwahl in der Oberfläche, Ebenenbearbeitung, Bildverwaltung, Video, Stapelverarbeitung.

## 2. Ablauf

Ein Wizard mit drei Schritten. Jeder Schritt stellt eine Frage und hat genau eine Hauptaktion.

| Schritt | Frage | Was passiert |
|---|---|---|
| 1 Foto | „Welches Produkt möchtest du zeigen?“, dann „Wie soll es wirken?“ | Foto hochladen, Stimmung und Format wählen, optional ein Wunsch. Ohne Foto geht es mit einer Beschreibung |
| 2 Vorschlag | „Gefällt dir das Bild?“ | **Ein** sauberer Vorschlag. Änderungen in eigenen Worten oder per Vorschlag. Jede Änderung wird eine Version, man kann zurück. Das eigene Foto ist immer mit einem Klick zu sehen |
| 3 Varianten | „Welche Varianten brauchst du?“, dann „Welche Bilder möchtest du übernehmen?“ | Drei Ideen sind vorbereitet, jede ist änderbar, eigene kommen dazu. Ein Klick erstellt alle. Fertige Bilder sind vorausgewählt |

- Die Hauptaktion steht immer unten rechts und sagt, was passiert („4 Varianten erstellen“), auf Wunsch des Hosts mit Kosten.
- Während ein Bild entsteht, steht die Kulisse schon da. Angezeigt wird der echte Arbeitsschritt, kein erfundener Prozentwert.
- Erreichte Schritte sind anklickbar. Nach dem Neuladen geht es an derselben Stelle weiter, laufende Bilder inklusive.
- Fehlgeschlagene Bilder werden einzeln wiederholt.
- Fertige Bilder lassen sich zuschneiden (Button auf jeder Kachel und in der Großansicht): sieben Formate, Ausschnitt per Ziehen, Mausrad, Pinch oder Regler.
  Liegt der Rahmen im Bild, wird ohne Modell zugeschnitten und ist das kostenlos. Ragt er hinaus, schreibt das Modell nur die fehlenden Ränder fort
  (gleiche Wand, gleiche Fläche, gleiches Licht, keine neuen Gegenstände); der originale Bildteil kommt mit weichem Übergang darüber und bleibt
  außerhalb davon unverändert. Das Ergebnis erscheint als eigene Kachel, das Ausgangsbild bleibt erhalten.

## 3. Qualität

### Feste Regeln

Anlass war ein erfundener Kranzständer ([No-Go](eval/referenz/nogo-kranzstaender.png), [gewünscht](eval/referenz/perfekt-kranz.png)).

- Das Produkt bleibt dasselbe Einzelstück. Was im Foto nicht zum Produkt gehört, fällt weg.
- **Es wird nichts erfunden:** kein Ständer, Draht, Haken, Topf, keine Vase.
- Produkte stehen ohne Hilfsmittel. Kränze und Herzen lehnen an der Wand, Kerzenkränze liegen.
- Ausdrückliche Wünsche des Nutzers gehen vor („daneben eine Kerze“).

Die Regeln stehen in [prompts.ts](packages/image-studio/src/server/prompts.ts).

### Automatische Kontrolle

Nach jedem Bild mit Foto vergleicht ein zweites Modell Foto und Ergebnis: Was ist hinzugekommen, was fehlt? Bei Befund wird **einmal** korrigiert,
mit dem Grund im Auftrag. Bleibt etwas, erscheint das bessere der beiden Bilder mit Hinweis und dem Button „Korrigieren lassen“.
Fällt die Kontrolle aus, kommt das Bild trotzdem. Alle bisherigen Wünsche eines Bildes werden mitgegeben, damit sie nicht als Fehler gelten.

Test am 15.12.2026 mit sieben Bildern, darunter No-Go und Wunschbild: `gemini-3.8-flash` lag siebenmal richtig, `gemini-3.5-flash-lite` fünfmal.

### Stimmungen

Eine Stimmung (`Look`) ist das Bild einer leeren Kulisse. Sie gibt Wand, Fläche und Licht vor und sorgt so für Einheitlichkeit. Das Paket bringt Warm,
Hell und Dunkel mit. Verfeinern und Varianten gehen vom freigegebenen Bild aus.

### Bisherige Messung

| Prüfung | Ergebnis |
|---|---|
| Erster Vorschlag mit den neuen Regeln | 7 von 7 ohne Befund: 4 × Kranz, 2 × Herz, 1 × Kerzenkranz ([Bilder](eval/m0/regeln-ohne-staender.png)) |
| Verfeinern und Varianten | 6 von 6 ohne Befund |
| Ganzer Ablauf live mit Trauerherz | 6 Bilder, keins bemängelt ([Bilder](eval/m0/wizard-live.png)) |

Das sind drei Produkte. Für eine belastbare Quote braucht es mehr Rohfotos, besonders Glasvasen und Sträuße.

**Bekannte Schwäche:** Reine Kamerawünsche wie „leicht von oben“ ändern das Bild kaum. Sie stehen deshalb nicht bei den Ideen.

## 4. Modelle und Kosten

Direkt über die Gemini API, ohne Zwischenhändler und dessen Aufladegebühr.

| Aufgabe | Modell | Kosten in USD |
|---|---|---|
| Bild, 1K (1024 px) | `gemini-nano-banana-3` | ca. 0,05 |
| Kontrolle | `gemini-3.8-flash` | ca. 0,003 (ab 1.1.2027 laut Preisliste doppelt) |
| Zuschneiden (Rahmen im Bild) | kein Modell | 0 |
| Rand ergänzen | `gemini-nano-banana-3` | ca. 0,05, mit Korrektur ca. 0,11 |

- Typisch pro Produkt: 1 Vorschlag, 1 Änderung, 4 Varianten = ca. 0,32 $. Eine automatische Korrektur kostet ein weiteres Bild.
- Dauer: rund 25 Sekunden pro Bild, vier Varianten zusammen rund 37 Sekunden.
- `store: false` verhindert, dass Google die Bildanfragen 55 Tage speichert. Für die Kontrolle (`generateContent`) ist die Speicherung noch zu klären.

## 5. Einbettung

Ein npm-Paket mit zwei Einstiegen, `image-studio/react` (14 KB gepackt) und `image-studio/server`. Verwendung siehe [README](README.md).

- Die Komponente rendert in einen Shadow Root. Host-CSS wirkt nicht hinein, nur Theme-Variablen und die Schrift.
- `onSelect` bekommt alle ausgewählten Bilder auf einmal. Der Host kopiert sie in seinen eigenen Speicher.
- Der Server ist ein Handler nach Web-Standard (`Request` → `Response`) und braucht Node, kein Edge. Gemessen: unter 0,5 GB RAM.
- Module Federation scheidet aus: `nextjs-mf` läuft aus und unterstützt weder App Router noch Turbopack.

## 6. Server-API

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/config` | Stimmungen, Grenzen, Kosten |
| GET | `/looks/:id` | Bild der Kulisse |
| POST, PUT | `/uploads`, `/uploads/:id` | Foto hochladen |
| POST | `/jobs` | `proposal`, `refine`, `variants` oder `crop` starten |
| GET | `/jobs/:id` | Stand aller Bilder eines Auftrags |
| GET | `/assets/:id?w=480` | Bild, optional als leichte WebP-Vorschau (480 oder 1200 px) |

- `authorize` ist Pflicht. Jeder Zugriff ist auf den Mandanten beschränkt.
- Der Idempotenzschlüssel ist die Job-ID, ein Doppelklick kostet nicht doppelt.
- Kosten werden vor jedem Modellaufruf vom Tagesbudget abgezogen (Standard 5 $). Die Sperre gilt pro Serverprozess, bei mehreren Instanzen
  ist das Budget daher nur ungefähr.
- Uploads: JPEG, PNG, WebP bis 25 MB, am Inhalt geprüft. Metadaten inkl. GPS gehen nicht an Google.
- Speicher: `r2Storage` (Bucket bleibt privat) oder `fileStorage` für die Entwicklung.

## 7. Kennzeichnung und Recht

Keine Rechtsberatung, vor Livegang prüfen lassen.

- Das Produkt ist neu gezeichnet. Nach Auswertungen der Kommissionsleitlinien zu Art. 50 KI-VO zählt, ob das Bild über das echte Produkt täuscht.
  Deshalb der Vergleich mit dem Foto und die Kontrolle.
- Bilder ohne Foto sind Symbolbilder (`origin: "ai-full"`) und dürfen nicht als Produktfoto erscheinen.
- Fotos gehen an Google und liegen in Cloudflare R2 (EU). Auftragsverarbeitung und Datenschutzhinweis sind zu klären, auch wegen Namen auf Schleifen.

## 8. Offen

- Unterstützt `gemini-nano-banana-3` alle sieben Zuschnitt-Formate (1:1, 4:5, 3:4, 16:9, 4:3, 3:2, 9:16)? Sonst nächstliegendes Format erzeugen und zuschneiden.
  Grenzwert und Breite des Übergangs beim Ergänzen sowie 1K oder 2K klärt der Vorabtest in [features/spec.md](features/spec.md).
- Mehr Rohfotos testen, möglichst mit dem fertigen Handbild desselben Produkts
- IPTC-Kennzeichnung und WebP für die fertigen Bilder
- Automatisches Löschen per Lifecycle-Regel am Bucket, direkter Upload zu R2 ungetestet
- Browsertests ins Repo, Test mit React 18 und strenger CSP

## 9. Entscheidungen

| Datum | Entscheidung |
|---|---|
| 15.12.2026 | npm-Paket statt Laufzeit-Einbettung, zuerst Next.js, Floristik |
| 15.12.2026 | Cloudflare R2 als Speicher, Gemini direkt statt OpenRouter |
| 15.12.2026 | KI darf das Produkt neu zeichnen, weil die bisherigen Shopbilder so entstanden sind |
| 15.12.2026 | Wizard statt Werkzeugoberfläche. Freisteller, KI-Szene und Maskeneditor sind entfallen, der alte Stand liegt in `~/gitp/image-studio-vor-wizard.tar.gz` |
| 15.12.2026 | Magic Crop: Zuschneiden bleibt bei `POST /jobs` (Vertrag Version 3). Im Bild wird ohne Modell zugeschnitten; bei fehlender Fläche ergänzt das Modell nur den grauen Rand, der originale Bildteil kommt mit ~24 px Übergang darüber. Zusätzliche Formate (4:3, 3:2, 9:16) nur für `crop` |
