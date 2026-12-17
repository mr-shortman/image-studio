# Magic Crop: Spezifikation

Stand: 17.12.2026 · Status: umgesetzt, Vorabtest für das Ergänzen bestanden (Abschnitt 6) · Ergänzt [SPEC.md](../SPEC.md)

## 1. Ziel

Fertige Bilder in Schritt 3 lassen sich im Ausschnitt feinjustieren und in ein anderes Format bringen. Reicht das Bild für den Ausschnitt nicht aus, ergänzt die KI die fehlenden Ränder.

1. Der Nutzer sieht sofort, welcher Teil bleibt und welcher Teil ergänzt wird.
2. Reines Zuschneiden kostet nichts und ruft kein Modell auf.
3. Beim Ergänzen wird das vorhandene Bild nicht neu gezeichnet. Das Produkt bleibt unverändert.
4. Das Ausgangsbild bleibt erhalten. Aus einem Bild können mehrere Formate entstehen.

**Nicht enthalten:** Drehen, freies Seitenverhältnis, Pinsel oder Masken, automatische Motiverkennung, Hochskalieren, mehrere Bilder auf einmal zuschneiden.

## 2. Ablauf

Einstieg: Button „Zuschneiden“ auf jeder fertigen Kachel (auch beim freigegebenen Bild) und in der Großansicht. Er öffnet einen Dialog, der Wizard behält drei Schritte.

| Element | Verhalten |
|---|---|
| Format | Auswahl: 1:1, 4:5, 3:4, 4:3, 3:2, 16:9, 9:16. Vorausgewählt ist das Format des Bildes |
| Ausschnitt | Der Rahmen steht fest, das Bild wird darunter verschoben und gezoomt (Ziehen, Mausrad, Pinch, Regler) |
| „Füllen“ | Größter Ausschnitt ohne Ergänzung. Startzustand nach jedem Formatwechsel, immer kostenlos |
| „Ganzes Bild“ | Zeigt das ganze Bild im neuen Format, die fehlenden Ränder werden ergänzt |
| Fehlende Fläche | Schraffiert mit „Wird ergänzt“ |
| Hauptaktion | „Zuschneiden“ oder, sobald Fläche fehlt, „Zuschneiden und Rand ergänzen“, auf Wunsch des Hosts mit Kosten |

- Ragt der Rahmen weniger als 1 % über das Bild hinaus, rastet er am Rand ein: Er wird verschoben und nur verkleinert, wenn er größer als das Bild ist. Ein Haarspalt löst keinen bezahlten Auftrag aus.
- Die Ausgabegröße steht im Dialog. Unter 800 px an der langen Kante kommt ein Hinweis, bei 512 px endet der Zoom.
- Nach dem Bestätigen schließt der Dialog. Das Ergebnis erscheint als **eigene Kachel** neben dem Ausgangsbild, beschriftet mit dem Format.
- Ist das Ergebnis fertig, wird es ausgewählt und das Ausgangsbild abgewählt. Beides lässt sich ändern.
- „Zuschneiden“ auf einem Zuschnitt öffnet wieder das Ausgangsbild mit dem letzten Rahmen. So wird nie ein Zuschnitt vom Zuschnitt erstellt.
- Tastatur: Pfeiltasten verschieben, `+` und `-` zoomen, `Esc` bricht ab.

## 3. Technik

### Rahmen

`frame` steht in Anteilen des Ausgangsbildes. `{ x: 0, y: 0, width: 1, height: 1 }` ist das ganze Bild. Werte unter 0 oder über 1 bedeuten fehlende Fläche. Derselbe Rahmen kann auf einer Seite abschneiden und auf der anderen ergänzen.

### Weg A: Rahmen liegt im Bild

`sharp.extract` auf dem Original in voller Auflösung, ohne `forModel`. Kein Modell, kein Budget, keine Kontrolle. Ein vorhandener Hinweis (`review`) des Ausgangsbildes wird übernommen.

### Weg B: Rahmen ragt hinaus

Ist das Ausgangsbild an allen offenen Seiten einfarbig, setzt der Server diese Farbe selbst fort, ohne Modell und ohne Kosten. Als einfarbig gilt ein
8 px breiter Randstreifen, in dem 99,5 % der Pixel höchstens 7 von 255 vom Mittel abweichen. Freisteller auf Weiß liegen selbst mit Rauschen bei 6,5,
die zwölf geprüften Bilder mit Kulisse ab 10,5. Transparenz wird vorher auf Weiß gelegt. In allen anderen Fällen:

1. Der Server legt eine Fläche im Zielformat an und setzt den vorhandenen Bildteil an die richtige Stelle. Der Rest ist neutral grau. Lange Kante höchstens 2048 px.
2. Das Modell bekommt das Produktfoto (falls vorhanden) und diese Fläche, mit dem Auftrag, nur das Graue fortzusetzen: gleiche Wand, gleiche Fläche, gleiches Licht, keine neuen Gegenstände.
3. Die Antwort wird auf die Zielgröße gebracht. Darüber kommt **der originale Bildteil** mit weichem Übergang von etwa 24 px nach innen. Außerhalb des Übergangs ist er unverändert.
4. Passt die Antwort am Übergang nicht zum Original (Farbabweichung über 12 von 255), gilt der Versuch als misslungen. Verglichen werden 8 px breite Streifen direkt innen und außen, in 16 Abschnitten je Naht; es zählt der Median der schlechtesten Seite. So löst ein angeschnittenes Produkt, das kurz hinter der Naht endet, keinen Fehlalarm aus.
5. Passt der Übergang, läuft die vorhandene Kontrolle gegen das Foto. Sie bewertet nur neue Gegenstände in den ergänzten Rändern. Bei neuem Befund oder schlechtem Übergang gibt es insgesamt **eine** Korrektur. Befunde des Ausgangsbildes werden als Hinweis übernommen und lösen keine aus, denn der Originalteil ändert sich nicht.

Grenze: Der originale Bildteil muss mindestens 30 % der Zielfläche füllen. Das deckt „Ganzes Bild“ zwischen allen Formaten ab, auch 16:9 zu 9:16 (32 %).

**Sonderfall:** Ist das Produkt im Ausgangsbild angeschnitten, muss die KI es fortsetzen. Mit Foto dient dieses als Vorlage. Ohne Foto ist es frei erfunden, das Bild gilt aber ohnehin als Symbolbild.

### Vertrag

`CONTRACT_VERSION` steigt auf 4.

```ts
export const CROP_RATIOS = [...ASPECT_RATIOS, "4:3", "3:2", "9:16"] as const;
export type CropRatio = (typeof CROP_RATIOS)[number];

export const TASKS = ["proposal", "refine", "variants", "crop"] as const;

export type CropFrame = { x: number; y: number; width: number; height: number };

// ImagesRequest: aspectRatio wird zu CropRatio, neu dazu:
crop?: CropFrame;

// Recipe: aspectRatio wird zu CropRatio, neu dazu:
crop?: CropFrame & { extended: boolean };
```

- Schritt 1 bietet weiter nur `ASPECT_RATIOS` an. Die zusätzlichen Formate gelten nur für `crop`, der Server prüft das.
- Es bleibt bei `POST /jobs`. Damit gelten Idempotenz, Wiederaufnahme nach Neuladen, Wiederholen und Mandantentrennung ohne neuen Code.
- `crop` braucht `baseAssetId`, `crop` und `texts: [""]`. Ob ergänzt wird, entscheidet der Server anhand des Rahmens, nicht der Client.
- Der Server prüft endliche Zahlen, das Seitenverhältnis (1 % Toleranz), die Mindestgröße und die 30-%-Grenze. Sonst `invalid-request`.
- `VariantStep` bekommt `"cropping"` für Weg A. Weg B nutzt die vorhandenen Schritte.
- Wünsche und Herkunft (`origin`) gehen vom Ausgangsbild auf den Zuschnitt über.

### Betroffene Dateien

| Datei | Änderung |
|---|---|
| `contract/index.ts`, `contract/ratio.ts` | Typen und Formate wie oben |
| `server/crop.ts` (neu) | Rahmen prüfen, zuschneiden, Fläche anlegen, zusammensetzen, Übergang messen |
| `server/studio.ts` | Schema, Verzweigung für `crop` in `runImages` |
| `server/prompts.ts` | Auftrag zum Fortsetzen, mit und ohne Foto |
| `server/model.ts`, `server/gemini.ts` | Nimmt `CropRatio` an |
| `react/CropDialog.tsx` (neu) | Dialog, Rahmenberechnung als reine Funktionen |
| `react/VariantsStep.tsx` | Button, Kacheln mit eigenem Seitenverhältnis |
| `react/useWizard.ts` | `Shot` merkt sich Ausgangsbild, Format und Rahmen |
| `react/strings.ts`, `react/styles.ts` | Texte in Deutsch und Englisch, Stile |

Keine neue Abhängigkeit. Gesten laufen über Pointer Events.

## 4. Kosten

| Fall | Kosten in USD |
|---|---|
| Zuschneiden | 0 |
| Einfarbigen Rand ergänzen | 0 |
| Rand ergänzen | ca. 0,05, mit Korrektur ca. 0,11 |

Bei 1K wird der ergänzte Rand hochgerechnet (etwa um das 1,35-Fache). Im Vorabtest fiel das nicht auf, es bleibt deshalb bei 1K. Alternative ist 2K für ca. 0,07 $.

## 5. Abnahme

- [ ] 1:1 zu 16:9 mit „Füllen“: richtiges Format, kein Modellaufruf, Budget unverändert
- [ ] 1:1 zu 16:9 mit „Ganzes Bild“: Ränder ergänzt, Original außerhalb des Übergangs pixelgleich
- [ ] Ein Rahmen, der links abschneidet und rechts ergänzt, sitzt richtig
- [ ] Ergänzte Ränder enthalten keine neuen Gegenstände
- [ ] Ungültige Rahmen (falsches Verhältnis, `NaN`, zu klein, unter 30 %) werden abgelehnt
- [ ] Doppelklick erzeugt ein Bild und kostet einmal
- [ ] Neuladen während des Ergänzens setzt den Auftrag fort
- [ ] Ein Fehlschlag lässt das Ausgangsbild und seine Auswahl unberührt und ist wiederholbar
- [ ] `onSelect` liefert Zuschnitte mit richtiger Breite, Höhe und `recipe.crop`
- [ ] Bedienbar per Touch und Tastatur

Rahmenberechnung und Server-Weg werden mit `vitest` und `demoModel` getestet.

## 6. Reihenfolge

1. **Vorabtest Ergänzen:** mindestens 10 Fälle mit vorhandenen Bildern, alle drei Stimmungen, quer und hoch. Ziel: 9 von 10 ohne sichtbare Kante und ohne neue Gegenstände. Daraus folgen Grenzwert und Breite des Übergangs sowie 1K oder 2K.
2. Vertrag und Server, Weg A
3. Dialog und Kacheln. Ab hier ist kostenloses Zuschneiden nutzbar
4. Weg B mit Kontrolle und Kostenanzeige

Scheitert der Vorabtest, erscheinen nur die Schritte 2 und 3. „Ganzes Bild“ entfällt dann.

**Ergebnis vom 15.12.2026: bestanden, 12 von 12 Fällen** ohne sichtbare Kante und ohne neue Gegenstände, alle im ersten Versuch.

- Drei Produktfotos, je eines pro Stimmung, Ausgangsbild immer 1:1. Je „Ganzes Bild“ in 16:9, 9:16 und einem weiteren Format (3:2, 4:5, 4:3) sowie ein versetzter Rahmen in 3:4. Ein Fall ohne Produktfoto.
- Farbabweichung am Übergang: 0,7 bis 4,6. Ein Rand aus der falschen Stimmung kam auf 17,9 und mehr. Der Grenzwert liegt deshalb bei 12 statt 24, die Breite des Übergangs bleibt bei 24 px.
- Auffällig: Im dunklen 16:9-Bild wiederholt sich links die Struktur der Wand leicht.
- Nachtrag vom 15.12.2026: Der Durchschnitt über die ganze Naht verwarf gute Bilder mit angeschnittenem Produkt (gemessen 20,9). Mit dem Median der Abschnitte sind es dort 1,5, sieben echte Ergebnisse liegen zwischen 0,6 und 1,9.
- Nicht geprüft: 16:9 zu 9:16 (nur 32 % Original).

## 7. Offen

- Braucht der Host eigene Formate, etwa feste Pixelmaße für Banner? Vorschlag: erst auf Nachfrage.
- Ergänzen mit dem echten Modell bei 16:9 zu 9:16 prüfen.
