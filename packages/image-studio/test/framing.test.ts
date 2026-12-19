import { expect, it } from "vitest";
import { framingFlaws } from "../src/server/framing.js";

const box = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right });

it("findet abgeschnittene Ränder und ein seitlich stehendes Produkt", () => {
  expect(framingFlaws(box(0.15, 0.25, 0.85, 0.75), { centred: true })).toEqual([]);
  expect(framingFlaws(box(0, 0.2, 0.95, 0.75), { centred: true })).toEqual(["top"]);
  expect(framingFlaws(box(0.1, 0.05, 0.9, 0.55), { centred: true })).toEqual(["off-centre"]);
  // Steht es am Rand, genügt dieser Befund
  expect(framingFlaws(box(0.1, 0, 0.9, 0.5), { centred: true })).toEqual(["left"]);
  expect(framingFlaws(box(0.1, 0.05, 1, 0.55), { centred: false })).toEqual(["bottom"]);
  expect(framingFlaws(undefined, { centred: true })).toEqual([]);
});
