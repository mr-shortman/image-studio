export { ImageStudio } from "./ImageStudio.js";
export type { ImageStudioProps } from "./ImageStudio.js";
export type { StudioTheme } from "./theme.js";
export type { StudioClassNames, StudioSlot } from "./slots.js";
export type { StudioText } from "./strings.js";
export { germanFormal } from "./german-formal.js";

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

// Eigener Weg zum Server, z. B. tRPC
export { ApiError as StudioClientError } from "./api.js";
export type { StudioClient, StudioErrorCode } from "./api.js";
export {
  ASPECT_RATIOS,
  CROP_RATIOS,
  ERROR_CODES,
  OWN_LOOK,
  isPlanned,
  isRunning,
  statusOf,
} from "../contract/index.js";
export type {
  AspectRatio,
  CropFrame,
  CropRatio,
  ErrorCode,
  ImagesJob,
  ImagesRequest,
  Locale,
  PreviewWidth,
  Recipe,
  Review,
  Session,
  SessionState,
  SessionPage,
  SessionsRequest,
  SessionStatus,
  SessionWrite,
  Shot,
  Step,
  StudioConfig,
  StudioResult,
  UploadRequest,
  UploadTicket,
} from "../contract/index.js";
