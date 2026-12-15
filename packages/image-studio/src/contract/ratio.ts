import type { CropRatio } from "./index.js";

export function ratioOf(aspectRatio: CropRatio): number {
  const [width, height] = aspectRatio.split(":").map(Number) as [number, number];
  return width / height;
}
