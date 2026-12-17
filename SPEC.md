# Image Studio: Spezifikation

Stand: 17.12.2026 · Status: läuft im florist-Dashboard für Plattform-Admins, mit Nano Banana 3 und Cloudflare R2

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
| 1 Foto | „Welches Produkt möchtest du zeigen?“, dann „Wie soll es wirken?“ | Foto hochladen (auswählen, hineinziehen oder mit Strg+V einfügen), Stimmung oder eigenen Hintergrund und Format wählen, optional ein Wunsch mit Vorschlägen passend zum Foto. Ohne Foto geht es mit einer Beschreibung |
| 2 Vorschlag | „Gefällt dir das Bild?“ | **Ein** sauberer Vorschlag. Änderungen in eigenen Worten oder per Vorschlag. Jede Änderung wird eine Version, man kann zurück. Das eigene Foto ist immer mit einem Klick zu sehen |
| 3 Varianten | „Welche Varianten brauchst du?“, dann „Welche Bilder möchtest du übernehmen?“ | Drei zum Bild passende Ideen sind vorbereitet, jede ist änderbar, eigene kommen dazu. Ein Klick erstellt alle. Fertige Bilder sind vorausgewählt |

- Die Hauptaktion steht immer unten rechts und sagt, was passiert („4 Varianten erstellen“), auf Wunsch des Hosts mit Kosten.
- Während ein Bild entsteht, steht die Kulisse schon da. Angezeigt wird der echte Arbeitsschritt, kein erfundener Prozentwert.
- Jeder Klick wirkt sofort: Der nächste Schritt steht schon da, während der Server den Auftrag noch annimmt. Lehnt er ab, geht es mit Meldung zurück.
- Der Browser rechnet Fotos vor dem Hochladen um: höchstens 2048 px, mehr nutzt das Modell nicht, und ohne Metadaten wie den Aufnahmeort. Aus
  3,4 MB wurden im Test 0,8 MB. HEIC oder AVIF gehen, sofern der Browser sie lesen kann. Klappt das Umrechnen nicht, geht die Datei unverändert hoch.
- „Vorschlag erstellen“ geht schon während des Hochladens. Der Upload zeigt den echten Fortschritt, mehrere Varianten die Zahl der fertigen Bilder.
- Ein neues Bild ist zu sehen, sobald es da ist, auch wenn die Kontrolle noch läuft. Wird korrigiert, bleibt es stehen, bis feststeht, welches besser ist.
- Ein neues Bild löst die Vorlage erst ab, wenn es geladen ist. Es gibt nie eine leere Fläche dazwischen.
- Wer im System weniger Bewegung eingestellt hat, bekommt alles ohne Animationen.
- Erreichte Schritte sind anklickbar. Nach dem Neuladen geht es an derselben Stelle weiter, laufende Bilder inklusive.
- Ein neues Foto beginnt einen neuen Durchlauf, sobald es zum alten schon Bilder gibt.
- Änderungen und Varianten behalten das Format ihres Ausgangsbildes, auch wenn in Schritt 1 inzwischen ein anderes gewählt ist.
- Stimmung, eigener Hintergrund und Format gelten auch für das nächste Produkt im selben Browser. So wirken alle Bilder wie aus einem Shooting.
- Nach dem Übernehmen beginnt das nächste Öffnen mit einem neuen Durchlauf. Ohne Seitenleiste bleibt der letzte offen.
- Fehlgeschlagene Bilder werden einzeln wiederholt.
- Fertige Bilder lassen sich zuschneiden (Button auf jeder Kachel und in der Großansicht): sieben Formate, Ausschnitt per Ziehen, Mausrad, Pinch oder Regler.
  Liegt der Rahmen im Bild oder ist der Rand einfarbig (etwa Weiß), geht das ohne Modell und ist kostenlos. Sonst schreibt das Modell nur die
  fehlenden Ränder fort (gleiche Wand, gleiche Fläche, gleiches Licht, keine neuen Gegenstände); der originale Bildteil kommt mit weichem Übergang
  darüber und bleibt außerhalb davon unverändert. Das Ergebnis erscheint als eigene Kachel, das Ausgangsbild bleibt erhalten.

### Seitenleiste

Jeder Durchlauf steht in der Seitenleiste mit Bild, Titel und dem nächsten Schritt („Vorschlag ansehen“).

| Abschnitt | Inhalt |
|---|---|
| Oben | Was auf den Nutzer wartet, zuletzt geändertes zuerst |
| Im Fuß: In Arbeit, eingeklappt | Es entstehen gerade Bilder. Bis zu zwei Durchläufe sind auch eingeklappt zu sehen, ausklappen lässt es sich erst ab drei. Danach geht der Durchlauf mit Punkt markiert wieder nach oben |
| Im Fuß: Archiv, eingeklappt | Vom Nutzer abgelegt. Wer dort neue Bilder erstellt, holt den Durchlauf zurück |

- Der Fuß bleibt immer sichtbar, nur die Liste darüber scrollt. Es ist höchstens einer der beiden Abschnitte offen.
- Mehrere Durchläufe können gleichzeitig Bilder erstellen.
- Leere Durchläufe erscheinen nicht und werden nicht gespeichert.
- Unter 900 px Breite des Studios liegt die Seitenleiste in einer Schublade.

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
mit dem Grund im Auftrag. Bleibt etwas, erscheint das bessere der beiden Bilder mit Hinweis und dem Button „Korrigieren lassen“. In Schritt 3 kommt
die Korrektur als eigene Kachel dazu und löst das bemängelte Bild in der Auswahl ab.
Hatte schon das Ausgangsbild einen Befund, wird nicht automatisch korrigiert: Der Nutzer kennt ihn, und jede Variante würde doppelt kosten. Der
Hinweis bleibt. Fällt die Kontrolle aus, kommt das Bild trotzdem. Alle bisherigen Wünsche eines Bildes werden mitgegeben, damit sie nicht als Fehler gelten.

Test am 15.12.2026 mit sieben Bildern, darunter No-Go und Wunschbild: `gemini-3.8-flash` lag siebenmal richtig, `gemini-3.5-flash-lite` fünfmal.

### Stimmungen

Eine Stimmung (`Look`) ist das Bild einer leeren Kulisse. Sie gibt Wand, Fläche und Licht vor und sorgt so für Einheitlichkeit. Das Paket bringt Warm,
Hell und Dunkel mit. Verfeinern und Varianten gehen vom freigegebenen Bild aus.

**Eigener Hintergrund:** Nutzer können statt einer Stimmung ein eigenes Bild hochladen. Es muss keine leere Kulisse sein: Was darauf steht, bleibt
stehen, und die Kontrolle bekommt es als drittes Bild, damit sie es nicht bemängelt. Alles, was aus einem Bild entsteht, behält dessen Hintergrund.
Der nächste Durchlauf übernimmt ihn. Abschaltbar mit `features.ownBackground`. Mit dem echten Modell noch nicht geprüft.

### Vorschläge für den besonderen Wunsch

Sobald das Foto hochgeladen ist, sieht es sich ein kleines Modell an und schlägt bis zu vier Wünsche vor. Sie stehen unter dem Feld, ein Tipp
ergänzt den Text, mehrere lassen sich kombinieren.

- Vorgeschlagen wird: Fremdes am Produkt weglassen (Etikett, Folie), Schrift lesbar zeigen, Kerzen brennen, Kranz oder Herz liegend von oben,
  das eine besondere Detail und freier Platz auf einer Seite.
- Nicht vorgeschlagen wird, was das Produkt umbaut oder was Stimmung und Format schon regeln. Namen auf Schleifen nennt das Modell nicht.
- Vorgeschlagen wird nur, was das Bildmodell auch sichtbar umsetzt. Wassertropfen auf Blüten ignorierte es in drei von drei Versuchen.
- Das Modell muss zu jedem Wunsch erst sagen, was es wo sieht und ob es zum Produkt gehört. Ohne das schlug es eine lesbare Schleife vor, wo keine
  war, und das Bildmodell hätte sie erfunden.
- Gefragt wird je Foto und Sprache einmal. Kommt nichts, bleibt das Feld ohne Vorschläge, eine Meldung gibt es nicht.

Test am 16.12.2026 mit `gemini-3.5-flash-lite`: drei Handyfotos und zehn Shopbilder, je mehrmals, Antwort in rund einer Sekunde. Mit Vorschlägen
erstellt wurden unter anderem ein Adventskranz ohne Etikett mit brennenden Kerzen, ein liegender Kranz von oben und ein Herz mit freiem Platz
rechts. Diese Wünsche waren im Bild zu sehen, die Kontrolle bemängelte keinen. Danach kam nur noch die Vorgabe dazu, freien Platz immer als letzten
Wunsch zu nennen. Sie ist mit dem echten Modell noch nicht geprüft; vorher bekamen schlichte Sträuße oft nur einen Vorschlag.

### Ideen für Varianten

Sobald ein Vorschlag fertig ist, sieht sich ein kleines Modell das Bild an und schlägt sechs weitere Aufnahmen vor. Drei davon sind in Schritt 3
eingeplant, der Rest steht darunter zum Antippen. So entstehen passende Varianten ohne jede Eingabe.

- Jede Idee bleibt bei Kulisse, Licht und Produkt des Bildes. Neue Orte, Requisiten oder Personen schlägt das Modell nicht vor.
- Die ersten drei sind verschiedene Aufnahmen: Nahaufnahme des schönsten Details, anderer Blickwinkel, viel freier Platz.
- Gefragt wird schon in Schritt 2, je Bild und Sprache einmal, auch bei mehreren Tabs. Wer schneller weitergeht, sieht kurz Platzhalter.
- Fällt das Modell aus, ist das Budget aufgebraucht oder dauert es über 15 Sekunden, gelten die festen Ideen aus den Texten.

Test am 15.12.2026 mit sechs Shopbildern: `gemini-3.5-flash-lite` antwortet in 1 bis 1,5 Sekunden, `gemini-3.8-flash` in 9 bis 17 Sekunden ohne
deutlich bessere Ideen. Drei daraus erstellte Varianten eines Rosenstraußes blieben alle in der Kulisse und unterschieden sich klar.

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
| Ideen für Wünsche und Varianten | `gemini-3.5-flash-lite` | ca. 0,0006 je Anfrage, im Budget mit 0,001 gerechnet |
| Zuschneiden (Rahmen im Bild oder einfarbiger Rand) | kein Modell | 0 |
| Rand ergänzen | `gemini-nano-banana-3` | ca. 0,05, mit Korrektur ca. 0,11 |

- Typisch pro Produkt: 1 Vorschlag, 1 Änderung, 4 Varianten = ca. 0,32 $. Eine automatische Korrektur kostet ein weiteres Bild.
- Dauer: rund 25 Sekunden pro Bild, vier Varianten zusammen rund 37 Sekunden. Zu sehen ist es schon vor der Kontrolle. Bevor es sie
  gab, war ein Bild nach 14 Sekunden da.
- Bei Überlastung, Störungen und abgerissener Verbindung versucht es der Server noch zweimal. Abgelehnte Aufrufe berechnet Google nicht, sie
  zählen deshalb weder zum Tagesbudget noch zu den gemeldeten Kosten.
- `store: false` verhindert, dass Google die Bildanfragen 55 Tage speichert. Für die Kontrolle (`generateContent`) ist die Speicherung noch zu klären.

## 5. Einbettung

Ein npm-Paket mit zwei Einstiegen, `image-studio/react` (35 KB gepackt) und `image-studio/server`. Verwendung siehe [README](README.md).

- Die Komponente rendert in einen Shadow Root. Host-CSS wirkt nicht hinein, nur Theme-Variablen, `::part()` und die Schrift.
- Der Host kann die Oberfläche vollständig anpassen: Theme, Texte, Ablauf, einzelne Elemente, eigene Komponenten oder nur die Logik
  als Hook (`useImageStudio`). Mit `isolated={false}` entfällt der Shadow Root, damit Komponenten und Klassen der App wirken.
- Namen der Elemente (`slots.ts`), Theme-Werte, Texte und austauschbare Komponenten sind öffentlich. Umbenennen bricht Hosts.
- `onSelect` bekommt alle ausgewählten Bilder auf einmal. Der Host kopiert sie in seinen eigenen Speicher. Hat er nur begrenzt Platz, nennt er `maxImages`.
- Geprüft mit React 18 und 19 und mit strenger CSP (`script-src`, `style-src` und `connect-src` nur `'self'`, `img-src` zusätzlich `blob:`).
- Der Server ist ein Handler nach Web-Standard (`Request` → `Response`) und braucht Node, kein Edge. Gemessen: unter 0,5 GB RAM.
- Module Federation scheidet aus: `nextjs-mf` läuft aus und unterstützt weder App Router noch Turbopack.

## 6. Server-API

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/config` | Stimmungen, Grenzen, Kosten |
| GET | `/looks/:id` | Bild der Kulisse |
| POST, PUT | `/uploads`, `/uploads/:id` | Foto hochladen |
| POST | `/jobs` | `proposal`, `refine`, `variants` oder `crop` starten |
| POST | `/ideas` | `wishes` zu einem Foto oder `variants` zu einem fertigen Bild |
| GET | `/jobs/:id` | Stand aller Bilder eines Auftrags |
| GET | `/sessions?product=&archived=1&after=` | Durchläufe, 50 pro Seite. Nur mit Datenbank |
| PUT | `/sessions/:id` | Durchlauf speichern. Nur mit Datenbank |
| GET | `/assets/:id?w=480` | Bild, optional als leichte WebP-Vorschau (160, 480 oder 1200 px) |

- `authorize` ist Pflicht. Jeder Zugriff ist auf den Mandanten beschränkt.
- Ohne HTTP: `as(user)` bietet dieselben Funktionen einzeln, z. B. für tRPC. `fetch` ist nur eine Hülle darum, mit `authorize: false` ist sie aus.
- `enqueue` gibt Aufträge an die Warteschlange des Hosts, der Worker führt sie mit `run` aus. Beginnt er erst nach fünf Minuten, gilt der
  Auftrag als gescheitert und wird nicht mehr ausgeführt. Nach einem Abbruch erzeugt `run` nur die fehlenden Bilder.
- `onUsage` meldet je Bild Modellaufrufe, Tokens und geschätzte Kosten. Reines Zuschneiden und Ideen melden nichts.
- Ideen laufen nie über `enqueue`, sondern im Prozess, der gefragt wird.
- Der Idempotenzschlüssel ist die Job-ID, ein Doppelklick kostet nicht doppelt.
- Vorschauen werden einmal berechnet und abgelegt. Zu neuen Bildern liegen sie schon bereit, wenn der Browser danach fragt.
- R2 nimmt je Schlüssel einen Schreibvorgang pro Sekunde an und antwortet sonst mit 429. Zwischenstände eines Auftrags und Buchungen auf das
  Budget werden deshalb zusammengefasst.
- Kosten werden vor jedem Modellaufruf vom Tagesbudget abgezogen (Standard 5 $). Die Sperre gilt pro Serverprozess, bei mehreren Instanzen
  ist das Budget daher nur ungefähr.
- Uploads: JPEG, PNG, WebP bis 25 MB, am Inhalt geprüft. Metadaten inkl. GPS gehen nicht an Google.
- Durchläufe: `database` nach `StudioDatabase`, fertig dabei ist `postgresDatabase`. Ohne liegen sie im `localStorage`, getrennt nach Mandant.
- Wird ein Bild fertig, trägt der Server es selbst in den Durchlauf ein. Was dabei verpasst wird, holt er beim nächsten Laden nach.
- Ändern zwei Geräte denselben Durchlauf gleichzeitig, gilt die letzte Änderung. Abgeglichen wird, sobald der Tab wieder sichtbar ist.
- Speicher: `r2Storage` (Bucket bleibt privat) oder `fileStorage` für die Entwicklung. Eine vertauschte Account-ID lehnt `r2Storage` beim Start ab,
  sonst stünde der geheime Schlüssel als Teil der Adresse in DNS-Anfragen und Logs.

## 7. Kennzeichnung und Recht

Keine Rechtsberatung, vor Livegang prüfen lassen.

- Das Produkt ist neu gezeichnet. Nach Auswertungen der Kommissionsleitlinien zu Art. 50 KI-VO zählt, ob das Bild über das echte Produkt täuscht.
  Deshalb der Vergleich mit dem Foto und die Kontrolle.
- Bilder ohne Foto sind Symbolbilder (`origin: "ai-full"`) und dürfen nicht als Produktfoto erscheinen.
- Fotos gehen an Google und liegen in Cloudflare R2 (EU). Für die Wunschvorschläge gehen sie schon beim Hochladen an Google, nicht erst mit
  „Vorschlag erstellen“. Auftragsverarbeitung und Datenschutzhinweis sind zu klären, auch wegen Namen auf Schleifen.

## 8. Offen

- Eigenen Hintergrund mit dem echten Modell prüfen: volle Räume, Außenaufnahmen, Bilder ohne Wand
- Ränder ergänzen bei 16:9 zu 9:16 mit dem echten Modell prüfen. Der übrige Vorabtest ist bestanden, siehe [features/spec.md](features/spec.md)
- Mehr Rohfotos testen, möglichst mit dem fertigen Handbild desselben Produkts
- IPTC-Kennzeichnung und WebP für die fertigen Bilder
- Durchläufe löschen. Bisher lassen sie sich nur archivieren
- Automatisches Löschen per Lifecycle-Regel am Bucket
- Browsertests ins Repo

## 9. Entscheidungen

| Datum | Entscheidung |
|---|---|
| 15.12.2026 | npm-Paket statt Laufzeit-Einbettung, zuerst Next.js, Floristik |
| 15.12.2026 | Cloudflare R2 als Speicher, Gemini direkt statt OpenRouter |
| 15.12.2026 | KI darf das Produkt neu zeichnen, weil die bisherigen Shopbilder so entstanden sind |
| 15.12.2026 | Wizard statt Werkzeugoberfläche. Freisteller, KI-Szene und Maskeneditor sind entfallen, der alte Stand liegt in `~/gitp/image-studio-vor-wizard.tar.gz` |
| 15.12.2026 | Magic Crop: Zuschneiden bleibt bei `POST /jobs` (Vertrag Version 4). Im Bild wird ohne Modell zugeschnitten; bei fehlender Fläche ergänzt das Modell nur den grauen Rand, der originale Bildteil kommt mit ~24 px Übergang darüber. Zusätzliche Formate (4:3, 3:2, 9:16) nur für `crop` |
| 15.12.2026 | Veröffentlicht als `@kalendium/image-studio`. `endpoint` nimmt auch einen eigenen Client an, weil florist alles über tRPC und einen BullMQ-Worker führt |
| 15.12.2026 | Seitenleiste nach dem Vorbild von T3 Code. Datenbank ist optional und kommt vom Host, das Paket bringt keinen Treiber mit |
| 15.12.2026 | Eigener Hintergrund als weitere Stimmung mit der festen id `own` (Vertrag Version 5), nicht als eigener Schritt |
| 15.12.2026 | Ideen für Varianten kommen passend zum Bild von einem kleinen Modell (Vertrag Version 6). Sie ändern nie die Kulisse, damit die Bilder eine Serie bleiben |
| 16.12.2026 | Auch der besondere Wunsch bekommt Vorschläge passend zum Foto, über denselben Endpunkt `/ideas` mit `kind`. Nichts wird von selbst eingetragen |
| 17.12.2026 | Das Bild ist schon während der Kontrolle zu sehen (Vertrag Version 7). Es kann danach noch einmal wechseln, ist dafür aber deutlich früher da |
| 17.12.2026 | Einfarbige Ränder ergänzt der Server selbst. In Produktion scheiterte ein solcher Auftrag nach zwei bezahlten Versuchen, vermutlich ließ das Modell auf weißem Grund das Füllgrau stehen |
| 15.12.2026 | Oberfläche in Stufen anpassbar statt fester Optik. Shadow Root bleibt Standard, ist aber abschaltbar, weil eigene Komponenten sonst ohne ihr CSS dastehen |
