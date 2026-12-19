import type { ProductBox } from "./model.js";

/** Was am Bildausschnitt des ersten Vorschlags nicht stimmt: an welchem Rand das Produkt abgeschnitten ist, oder dass es nicht mittig steht. */
export type FramingFlaw = "top" | "bottom" | "left" | "right" | "off-centre";

/** Rahmen der Kontrolle sind auf etwa 1 % genau. Ein Produkt so nah am Rand ist abgeschnitten. */
const EDGE = 0.01;
/** Abweichung der Produktmitte von der Bildmitte, bezogen auf die Bildbreite. */
const OFF_CENTRE = 0.08;

/**
 * Prüft den Ausschnitt anhand des Rahmens um das Produkt. Ohne Rahmen gibt es nichts zu bemängeln.
 * `centred`: Das Produkt soll mittig stehen. Ein Wunsch wie „Viel Platz rechts“ oder ein eigener Hintergrund heben das auf.
 */
export function framingFlaws(box: ProductBox | undefined, { centred }: { centred: boolean }): FramingFlaw[] {
  if (!box) return [];
  const flaws: FramingFlaw[] = [];
  if (box.top <= EDGE) flaws.push("top");
  if (box.bottom >= 1 - EDGE) flaws.push("bottom");
  if (box.left <= EDGE) flaws.push("left");
  if (box.right >= 1 - EDGE) flaws.push("right");
  const sideCut = flaws.includes("left") || flaws.includes("right");
  if (centred && !sideCut && Math.abs((box.left + box.right) / 2 - 0.5) > OFF_CENTRE) flaws.push("off-centre");
  return flaws;
}
