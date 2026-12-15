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
export type { CropDialogProps, CropTarget } from "./CropDialog.js";
export type { SidebarProps } from "./Sidebar.js";
export type { LightboxProps, PendingTileProps, PlannedTileProps, ResultTileProps } from "./VariantsStep.js";

// Eigene Oberfläche ohne <ImageStudio>
export { useImageStudio } from "./useImageStudio.js";
export type { Studio, StudioFeatures, StudioOptions, StudioStep } from "./useImageStudio.js";
export type { SessionList } from "./session-store.js";

export type { StudioErrorCode } from "./api.js";
export { ASPECT_RATIOS, CROP_RATIOS, OWN_LOOK, isPlanned, isRunning, statusOf } from "../contract/index.js";
export type {
  AspectRatio,
  CropFrame,
  CropRatio,
  Locale,
  Recipe,
  Review,
  Session,
  SessionState,
  SessionStatus,
  Shot,
  Step,
  StudioConfig,
  StudioResult,
} from "../contract/index.js";
