import { z } from "zod";
import {
  ASPECT_RATIOS,
  CROP_RATIOS,
  ERROR_CODES,
  TASKS,
  VARIANT_STEPS,
  type SessionState,
  type SessionWrite,
} from "../contract/index.js";

const MAX_IMAGES = 500;

const id = z.uuid();
// Postgres nimmt in jsonb weder Nullzeichen noch halbe Emojis an
const text = z
  .string()
  .max(2000)
  .transform((value) => value.replaceAll("\0", "").toWellFormed());
const time = z.number().int().min(0).max(8.64e15);

const frame = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });

const result = z.object({
  assetId: id,
  url: z.string().max(2000),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mimeType: z.literal("image/png"),
  origin: z.enum(["ai-product", "ai-full", "placeholder"]),
  review: z.object({ added: z.array(text).max(100), missing: z.array(text).max(100) }).optional(),
  recipe: z.object({
    task: z.enum(TASKS),
    look: z.object({ id: text, version: z.number() }),
    backgroundAssetId: id.optional(),
    aspectRatio: z.enum(CROP_RATIOS),
    model: text,
    texts: z.array(text).max(MAX_IMAGES),
    photoAssetId: id.optional(),
    baseAssetId: id.optional(),
    crop: frame.extend({ extended: z.boolean() }).optional(),
  }),
});

const shots = z
  .array(
    z.object({
      id,
      text,
      jobId: id.optional(),
      index: z.number().int().min(0).optional(),
      baseAssetId: id.optional(),
      variant: z
        .object({
          status: z.enum(["running", "done", "failed"]),
          step: z.enum(VARIANT_STEPS).optional(),
          previewAssetId: id.optional(),
          error: z.enum(ERROR_CODES).optional(),
          result: result.optional(),
        })
        .optional(),
      crop: z
        .object({
          baseAssetId: id,
          baseWidth: z.number().int().positive(),
          baseHeight: z.number().int().positive(),
          ratio: z.enum(CROP_RATIOS),
          frame,
        })
        .optional(),
    }),
  )
  .max(MAX_IMAGES);

const state: z.ZodType<SessionState, SessionState> = z.object({
  step: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  photoAssetId: id.optional(),
  withoutPhoto: z.boolean(),
  lookId: text.optional(),
  backgroundAssetId: id.optional(),
  aspectRatio: z.enum(ASPECT_RATIOS),
  text,
  versions: shots,
  currentId: id.optional(),
  approvedId: id.optional(),
  shots,
  awaitingIdeas: z.boolean().optional(),
  selected: z.array(id).max(2 * MAX_IMAGES),
  takenOver: z.boolean().optional(),
});

export const sessionSchema: z.ZodType<SessionWrite, SessionWrite> = z.object({
  productId: text.nullable(),
  createdAt: time,
  archivedAt: time.nullable(),
  state,
});
