import type { AspectRatio } from "./index.js";

export function ratioOf(aspectRatio: AspectRatio): number {
  const [width, height] = aspectRatio.split(":").map(Number) as [number, number];
  return width / height;
}
