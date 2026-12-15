import type { Look } from "../contract/index.js";
import { brightSet, darkSet, warmSet } from "./look-images.js";

export const defaultLooks: Look[] = [
  { id: "warm-natuerlich", version: 3, label: { de: "Warm", en: "Warm" }, setImage: warmSet },
  { id: "hell-neutral", version: 3, label: { de: "Hell", en: "Bright" }, setImage: brightSet },
  { id: "dunkel-edel", version: 3, label: { de: "Dunkel", en: "Dark" }, setImage: darkSet },
];
