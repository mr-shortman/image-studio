export { ImageStudio } from "./ImageStudio.js";
export type { ImageStudioProps } from "./ImageStudio.js";
export type { StudioTheme } from "./theme.js";
export type { StudioClassNames, StudioSlot } from "./slots.js";
export type { StudioText } from "./strings.js";

// Eigene Komponenten innerhalb von <ImageStudio>
export { defaultComponents } from "./components.js";
export type { StudioComponents } from "./components.js";
export { useStudio, useStudioComponents } from "./context.js";
export type {
  ActionsProps,
  ButtonProps,
  ButtonTone,
  DialogProps,
  DropZoneProps,
  HeadingProps,
  IconProps,
  PhotoProps,
  StatusProps,
  StepperProps,
  SuggestionsProps,
  TextFieldProps,
} from "./ui.js";
export type { LightboxProps, PendingTileProps, PlannedTileProps, ResultTileProps } from "./VariantsStep.js";

// Eigene Oberfläche ohne <ImageStudio>
export { useImageStudio } from "./useImageStudio.js";
export type { Studio, StudioFeatures, StudioOptions, StudioStep } from "./useImageStudio.js";
export { isPlanned, isRunning } from "./useWizard.js";
export type { Shot, Step, WizardState } from "./useWizard.js";

export type { StudioErrorCode } from "./api.js";
export { ASPECT_RATIOS } from "../contract/index.js";
export type { AspectRatio, Locale, Recipe, Review, StudioConfig, StudioResult } from "../contract/index.js";
