import type { Review, Task } from "../contract/index.js";
import type { CropSeams } from "./crop.js";

type PromptInput = { task: Task; hasPhoto: boolean; text: string; ownBackground?: boolean; rejected?: Review };
type ExtendInput = { hasPhoto: boolean; seams: CropSeams; rejected?: Review; seam?: boolean };
/** Angaben zur Kontrolle eines ergänzten Bildes: neue Ränder und bereits bekannte Befunde. */
export type ReviewExtension = { seams: CropSeams; known: string[] };

const SIDES = ["left", "right", "top", "bottom"] as const;
const sideList = (seams: CropSeams) => new Intl.ListFormat("en").format(SIDES.filter((side) => seams[side]));

/** Abgestimmt am 15.12.2026 mit echten Handyfotos und der Rückmeldung zu einem erfundenen Kranzständer. */
const PRODUCT_RULES = `The product must stay the same individual piece as in image 1: identical flower types, colours, number and position of blooms, foliage, candles, decorations and overall shape. Keep ribbon lettering exactly as it is.
Leave out everything in image 1 that does not belong to the product, such as furniture, benches, shoes, hands, people, signs and other products.

Never invent anything that image 1 does not show. In particular no stand, easel, tripod, wire, hook, frame, vase, pot or other support, not even partly hidden behind the product or visible through an opening.
The product rests directly on the surface by itself. A wreath or heart stands upright on its lower edge and leans slightly back against the wall; through the opening of a wreath only the plain wall is visible. A wreath with candles lies flat on the surface. A bouquet without a vase in image 1 lies on the surface.`;

const PHOTO_STYLE = `Photorealistic professional shop photo, neutral white balance on the product, soft realistic contact shadow. No people, no added text.`;

/** Anders als eine Kulisse ist ein eigener Hintergrund selten leer und hat nicht immer eine Wand. */
const OWN_BACKGROUND_RULES = `The shop owner chose the background in image 2. Objects that belong to it are not part of the product and do not count as invented; unless requested otherwise, they stay as they are. If there is no wall the product could lean against, it lies flat on the surface.`;

export function buildPrompt({ task, hasPhoto, text, ownBackground = false, rejected }: PromptInput): string {
  const parts = hasPhoto ? withPhoto(task, text, ownBackground) : withoutPhoto(task, text, ownBackground);
  return [...parts, ...rejection(rejected)].join("\n\n");
}

/** Was der erste Versuch falsch gemacht hat. Ohne Befund entfällt der Absatz. */
function rejection(rejected: Review | undefined): string[] {
  const problems = [
    ...(rejected?.added ?? []).map((item) => `it contained "${item}", which must not be there`),
    ...(rejected?.missing ?? []).map((item) => `"${item}" was missing or replaced`),
  ];
  return problems.length > 0 ? [`A previous attempt was rejected: ${problems.join("; ")}. Avoid this.`] : [];
}

function withPhoto(task: Task, text: string, ownBackground: boolean): string[] {
  const rules = ownBackground ? `${PRODUCT_RULES}\n\n${OWN_BACKGROUND_RULES}` : PRODUCT_RULES;
  switch (task) {
    case "crop":
      // Der Zuschnitt mit Ergänzung nutzt buildExtendPrompt
      throw new Error("buildPrompt: crop erwartet buildExtendPrompt");
    case "proposal":
      return [
        ownBackground
          ? `Image 1 is a casual phone photo of a florist's product. Image 2 is the background the shop owner chose for it.
Re-photograph the product from image 1 at the place shown in image 2. The place stays recognisable: same surroundings, same surface, same colours, same light direction and mood. Put the product on a free surface there, at a believable size and lit like everything around it. Show the whole product as the clear subject, filling about two thirds of the frame; move the camera closer if the background shows a large area.`
          : `Image 1 is a casual phone photo of a florist's product. Image 2 is an empty photo set.
Re-photograph the product from image 1 in the set of image 2: same wall, same surface, same light direction and mood. Show the whole product centred, filling about three quarters of the frame, camera at eye level or slightly above.`,
        rules,
        PHOTO_STYLE,
        ...(text ? [`Additional wish of the shop owner: ${text}`] : []),
      ];
    case "refine":
      return [
        `Image 1 is the original phone photo of a florist's product. Image 2 is the current shop photo of it.
Edit image 2 and change only this: ${text}
Everything else in image 2 stays exactly as it is: composition, background, light and product.`,
        `${rules}
The requested change takes precedence over these rules.`,
        PHOTO_STYLE,
      ];
    case "variants":
      return [
        `Image 1 is the original phone photo of a florist's product. Image 2 is the approved shop photo of it.
Take another photo of the same product for the same shop page, clearly different from image 2: ${text || "a different camera angle and distance"}.
Unless requested otherwise, keep wall, surface, light and colours of image 2 so that both photos look like one series.`,
        `${rules}
The requested description takes precedence over these rules.`,
        PHOTO_STYLE,
      ];
  }
}

function withoutPhoto(task: Task, text: string, ownBackground: boolean): string[] {
  switch (task) {
    case "crop":
      // Der Zuschnitt mit Ergänzung nutzt buildExtendPrompt
      throw new Error("buildPrompt: crop erwartet buildExtendPrompt");
    case "proposal":
      return [
        ownBackground
          ? `The image shows the background a florist chose. Take a photo for the florist's shop at this place: same surroundings, same surface, same colours, same light. The subject rests on a free surface at a believable size and is clearly the main thing in the photo.
Subject: ${text}`
          : `The image shows an empty photo set. Take a photo for a florist's shop in this set: same wall, same surface, same light.
Subject: ${text}`,
        PHOTO_STYLE,
      ];
    case "refine":
      return [`Edit the image and change only this: ${text}\nEverything else stays exactly as it is.`, PHOTO_STYLE];
    case "variants":
      return [
        `The image is an approved photo for a florist's shop. Take another photo of the same subject, clearly different from it: ${text || "a different camera angle and distance"}.
Unless requested otherwise, keep wall, surface, light and colours so that both photos look like one series.`,
        PHOTO_STYLE,
      ];
  }
}

/** Auftrag zum Fortsetzen für "crop", wenn der Rahmen über das Bild hinausragt (Weg B). */
export function buildExtendPrompt({ hasPhoto, seams, rejected, seam }: ExtendInput): string {
  const grey = `the plain grey area at the ${sideList(seams)} shows what is missing`;
  const task = hasPhoto
    ? `Image 1 is the original phone photo of a florist's product, it is the template for the product. Image 2 is a shop photo whose edges are missing: the photo part shows the existing image, ${grey}.
Continue only the grey area of image 2: the same wall, the same surface, the same light and colours as in the photo part. If the product is cut off at an edge of the photo part, continue the product as it appears in image 1.`
    : `Image 1 is a shop photo whose edges are missing: the photo part shows the existing image, ${grey}.
Continue only the grey area of image 1: the same wall, the same surface, the same light and colours as in the photo part. Continue any cut-off part of the subject consistently.`;
  const parts = [
    task,
    `Never add new objects, no stand, vase, pot, person, text or decoration that the photo part or image 1 does not show. The photo part itself must not change: do not redraw, move or recolour anything in it.`,
    PHOTO_STYLE,
  ];
  if (seam) {
    parts.push(`A previous attempt had a visible edge where the continued area met the photo part. Match the colour, grain and light of the existing image exactly at that boundary.`);
  }
  return [...parts, ...rejection(rejected)].join("\n\n");
}

export function buildReviewPrompt(
  wishes: string[],
  language: string,
  { extension, ownBackground }: { extension?: ReviewExtension; ownBackground?: boolean } = {},
): string {
  return `Image 1 is the customer's original phone photo of a florist product. Image 2 is an AI-made shop photo of the same product.
Find serious mistakes in image 2 that a shop owner would reject. Report only what you clearly see:
- "added": physical objects in image 2 that are not part of the product in image 1, for example a stand, easel, tripod, wire frame, hook, vase, pot, person, or leftovers of the original surroundings such as bench slats or a foreign bauble. The plain wall, the surface and shadows are intended and are never mistakes.
- "missing": clearly visible main parts of the product that are gone or replaced, for example a candle, a ribbon, a different type or colour of main flower. Parts outside the frame of a close-up are not missing.
Ignore changes of camera angle, light, background, small leaves and tiny filler flowers.${
    ownBackground
      ? `\nImage 3 is the background the shop owner chose for image 2. Objects and surfaces that image 3 shows are intended and never mistakes.`
      : ""
  }${
    wishes.length
      ? `\nThe shop owner asked for the following, so it is never a mistake: ${wishes.map((wish) => `"${wish}"`).join(", ")}`
      : ""
  }${
    extension
      ? `\nImage 2 is an approved photo that was only extended at the ${sideList(extension.seams)}. Report only objects that were newly added in these outer margins. Never report anything in the rest of the image, and leave "missing" empty: parts of the product may be cropped on purpose.${
          extension.known.length
            ? ` Already known, do not report again: ${extension.known.map((item) => `"${item}"`).join(", ")}.`
            : ""
        }`
      : ""
  }
Describe each finding in two to four words in ${language}.`;
}
