import type { Review, Task } from "../contract/index.js";
import type { CropSeams } from "./crop.js";
import type { FramingFlaw } from "./framing.js";

type PromptInput = {
  task: Task;
  hasPhoto: boolean;
  text: string;
  ownBackground?: boolean;
  rejected?: Review;
  /** Was am Ausschnitt des vorigen Versuchs nicht stimmte. */
  framing?: FramingFlaw[];
};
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

/**
 * Das Bildmodell übernahm oft den Ausschnitt des Handyfotos: Produkt am Rand und oben abgeschnitten (19.12.2026).
 * „Drei Viertel des Bildes“ verstand es bei hohen Produkten als ganze Bildhöhe.
 */
const FRAMING = `Frame the photo anew like a catalogue photo, regardless of how image 1 is framed or cropped. The complete product is in the picture and nothing of it touches or is cut off by an edge of the picture: free wall is visible above its highest point and free space on both sides. The product's height takes up about 70 percent of the picture height at most, and its width about 70 percent of the picture width at most.`;

const PHOTO_STYLE = `Photorealistic professional shop photo, neutral white balance on the product, soft realistic contact shadow. No people, no added text.`;

/** Anders als eine Kulisse ist ein eigener Hintergrund selten leer und hat nicht immer eine Wand. */
const OWN_BACKGROUND_RULES = `The shop owner chose the background in image 2. Objects that belong to it are not part of the product and do not count as invented; unless requested otherwise, they stay as they are. If there is no wall the product could lean against, it lies flat on the surface.`;

export function buildPrompt({ task, hasPhoto, text, ownBackground = false, rejected, framing }: PromptInput): string {
  const parts = hasPhoto ? withPhoto(task, text, ownBackground) : withoutPhoto(task, text, ownBackground);
  return [...parts, ...rejection(rejected, framing)].join("\n\n");
}

const FRAMING_PROBLEMS: Record<FramingFlaw, string> = {
  top: "the product was cut off at the top edge of the picture",
  bottom: "the product was cut off at the bottom edge of the picture",
  left: "the product was cut off at the left edge of the picture",
  right: "the product was cut off at the right edge of the picture",
  "off-centre": "the product was not in the horizontal middle of the picture",
};

/** Was der erste Versuch falsch gemacht hat. Ohne Befund entfällt der Absatz. */
function rejection(rejected: Review | undefined, framing: FramingFlaw[] = []): string[] {
  const problems = [
    ...(rejected?.added ?? []).map((item) => `it contained "${item}", which must not be there`),
    ...(rejected?.missing ?? []).map((item) => `"${item}" was missing or replaced`),
    ...framing.map((flaw) => FRAMING_PROBLEMS[flaw]),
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
Re-photograph the product from image 1 at the place shown in image 2. The place stays recognisable: same surroundings, same surface, same colours, same light direction and mood. Put the product on a free surface there, at a believable size and lit like everything around it. Show the whole product as the clear subject; move the camera closer if the background shows a large area.
${FRAMING}`
          : `Image 1 is a casual phone photo of a florist's product. Image 2 is an empty photo set.
Re-photograph the product from image 1 in the set of image 2: same wall, same surface, same light direction and mood. Camera at eye level or slightly above.
${FRAMING} The product stands in the horizontal middle of the picture, with equally much free space to its left and right.`,
        rules,
        PHOTO_STYLE,
        ...(text ? [`Additional wish of the shop owner, it takes precedence over the framing above: ${text}`] : []),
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
          ? `The image shows the background a florist chose. Take a photo for the florist's shop at this place: same surroundings, same surface, same colours, same light. The subject rests on a free surface at a believable size and is clearly the main thing in the photo. The complete subject is in the picture, with free space above and beside it.
Subject: ${text}`
          : `The image shows an empty photo set. Take a photo for a florist's shop in this set: same wall, same surface, same light. The complete subject stands in the horizontal middle of the picture, with free wall above it and free space on both sides.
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
  { extension, ownBackground, locate }: { extension?: ReviewExtension; ownBackground?: boolean; locate?: boolean } = {},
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
Describe each finding in two to four words in ${language}.${
    locate
      ? `\nAlso give "box_2d": the bounding box of the whole product in image 2, including all branches, ribbons and decorations, as [ymin, xmin, ymax, xmax] scaled to 0–1000.`
      : ""
  }`;
}

const IDEA_EXAMPLES = {
  German: `"Nahaufnahme der weißen Rosen", "Schräg von der Seite", "Viel freier Platz links daneben"`,
  English: `"Close-up of the white roses", "From the side at an angle", "Plenty of free space on the left"`,
};

/** Die Ideen landen unverändert als Wunsch in buildPrompt und stehen vorher kurz und änderbar in der Oberfläche. */
export function buildIdeasPrompt(wishes: string[], count: number, language: keyof typeof IDEA_EXAMPLES): string {
  return `The image is the approved shop photo of a florist product. Suggest ${count} further photos of exactly this product for the same shop page.
Look at the image first: what the product is, which details are worth showing, and where it stands.

Rules for every idea:
- Same series: wall, surface, surroundings, colours and mood stay as in the image. Never suggest another place, material, season or time of day.
- Same product: only what is clearly visible in the image. Never add, remove or rearrange parts, and never add props, people, hands, vases or stands.
- Clearly visible difference from the image and from the other ideas: a close-up of one particular detail, the product seen from the side, seen straight from above, small in the frame with much empty space on one side, cropped tightly so that it runs out of the frame, focus on one part with the rest blurred. Slight changes of camera angle or light are not enough.
- Possible with this product: it has to stay in the same position and cannot show its back.

Order them by usefulness for a customer who wants to buy the product. The first three must cover three different kinds of shot: a close-up of the most beautiful detail, another angle, and one with much empty space.
Write each idea in ${language}, in three to seven plain everyday words a florist would use, with correct spelling${language === "German" ? " including ä, ö, ü and ß" : ""}. No photo jargon. Say concretely what is seen, from where, or on which side the space is. Name a flower only if you are sure of it, otherwise name its colour.
Style: ${IDEA_EXAMPLES[language]}. No numbering, no full stop.${
    wishes.length
      ? `\nThe shop owner already asked for the following, so respect it and do not repeat it: ${wishes.map((wish) => `"${wish}"`).join(", ")}`
      : ""
  }`;
}

const WISH_EXAMPLES = {
  German: `"Schrift auf der Schleife gut lesbar", "Preisschild weglassen", "Kerzen brennen", "Kranz flach liegend von oben zeigen", "Viel freier Platz rechts vom Strauß", "Goldene Kugeln schön zur Geltung bringen"`,
  English: `"Lettering on the ribbon easy to read", "Leave out the price tag", "Candles are lit", "Show the wreath lying flat from above", "Plenty of free space right of the bouquet", "Bring out the golden baubles"`,
};

/**
 * Die Wünsche landen unverändert als Zusatz in buildPrompt. Sie dürfen den Regeln dort nicht widersprechen und nichts
 * nennen, was es nicht gibt: Das Bildmodell würde es erfinden. Deshalb muss jeder Wunsch erst belegt werden. Nur
 * Wirkungen aufnehmen, die man bei 1K sieht: Wassertropfen auf Blüten hat das Bildmodell am 16.12.2026 stets ignoriert.
 */
export function buildWishesPrompt(count: number, language: keyof typeof WISH_EXAMPLES): string {
  return `The image is a florist's casual phone photo of a product. From it, a professional shop photo of exactly this product will be made: new neutral background, good light, the whole product centred and unchanged. The florist may add one special wish. Suggest up to ${count} wishes that make sense for this particular photo.

Go through these kinds in this order and take what fits:
1. Something foreign attached to the product that does not belong in a shop photo, such as a price tag, a label or sticker, plastic wrap. Wish: leave it out.
2. A ribbon, card or packaging with lettering. Wish: lettering easy to read.
3. The product has candles. Wish: candles are lit.
4. The product is a wreath or heart without candles; it would be shown standing upright. Wish: show it lying flat from above. Never for bouquets, vases or anything with candles.
5. The one detail that makes this product special, such as decorations, cones, a striking bloom. Wish: bring it out. At most one.
6. Always, as the last one: room for text in the shop. Wish: plenty of free space on one side of the product; name the product and the side.
For each, put into "seen" in English which part it is about and where exactly in the image it is. Set "onProduct" to false if it only stands, lies or hangs next to or behind the product, like a sign, furniture or another product. Then write the wish into "wish".

Rules:
- Most photos have nothing of kind 1 or 2. Then use only the others. Never mention a ribbon, card, label or damage that is not in the image.
- Apart from kinds 3 and 4 the product stays exactly as it is. Never suggest turning, moving, straightening, tidying, adding, replacing or recolouring flowers or parts.
- Never mention background, surroundings, objects next to the product, mood, brightness, image format, camera, focus or blur.
- Never quote names or lettering from ribbons, cards or labels.
- Each wish has a clearly visible effect on the photo and is different from the others. Two good wishes are better than four far-fetched ones.

Write each wish in ${language}, in two to six plain everyday words a florist would use, with correct spelling${language === "German" ? " including ä, ö, ü and ß" : ""}. Name a flower only if you are sure of it, otherwise name its colour.
Style: ${WISH_EXAMPLES[language]}. Vary the wording. No numbering, no full stop.`;
}
