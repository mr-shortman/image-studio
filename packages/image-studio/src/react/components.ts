import type { ComponentType, ReactNode } from "react";
import { CropDialog, type CropDialogProps } from "./CropDialog.js";
import { FormatPicker, LookPicker, PhotoStep } from "./PhotoStep.js";
import { ProposalStep, RefineForm, Stage, Versions, Waiting } from "./ProposalStep.js";
import { Sidebar, type SidebarProps } from "./Sidebar.js";
import { Lightbox, PendingTile, PlannedTile, ResultTile, VariantsStep } from "./VariantsStep.js";
import type { LightboxProps, PendingTileProps, PlannedTileProps, ResultTileProps } from "./VariantsStep.js";
import { Done, Layout, Loading, LoadError } from "./Wizard.js";
import * as ui from "./ui.js";

/**
 * Alles, was der Host durch eigene Komponenten ersetzen kann. Ohne Props holen sie sich Zustand und Aktionen
 * über useStudio().
 */
export type StudioComponents = {
  // Bausteine
  Button: ComponentType<ui.ButtonProps>;
  TextField: ComponentType<ui.TextFieldProps>;
  Icon: ComponentType<ui.IconProps>;
  Photo: ComponentType<ui.PhotoProps>;
  Heading: ComponentType<ui.HeadingProps>;
  Status: ComponentType<ui.StatusProps>;
  Suggestions: ComponentType<ui.SuggestionsProps>;
  Dialog: ComponentType<ui.DialogProps>;

  // Alle Durchläufe, auf schmalen Seiten in einem Dialog
  Sidebar: ComponentType<SidebarProps>;

  // Rahmen: children ist der aktuelle Schritt
  Layout: ComponentType<{ children: ReactNode }>;
  Stepper: ComponentType<ui.StepperProps>;
  Actions: ComponentType<ui.ActionsProps>;
  Loading: ComponentType;
  LoadError: ComponentType;
  Done: ComponentType;

  // Schritt 1
  PhotoStep: ComponentType;
  DropZone: ComponentType<ui.DropZoneProps>;
  LookPicker: ComponentType;
  FormatPicker: ComponentType;

  // Schritt 2
  ProposalStep: ComponentType;
  Stage: ComponentType;
  /** Neben dem Bild, solange es entsteht. */
  Waiting: ComponentType;
  RefineForm: ComponentType;
  Versions: ComponentType;

  // Schritt 3
  VariantsStep: ComponentType;
  ResultTile: ComponentType<ResultTileProps>;
  PlannedTile: ComponentType<PlannedTileProps>;
  PendingTile: ComponentType<PendingTileProps>;
  Lightbox: ComponentType<LightboxProps>;
  CropDialog: ComponentType<CropDialogProps>;
};

/** Die mitgelieferten Komponenten, um sie in eigenen weiterzuverwenden. */
export const defaultComponents: StudioComponents = {
  Button: ui.Button,
  TextField: ui.TextField,
  Icon: ui.Icon,
  Photo: ui.Photo,
  Heading: ui.Heading,
  Status: ui.Status,
  Suggestions: ui.Suggestions,
  Dialog: ui.Dialog,
  Sidebar,
  Layout,
  Stepper: ui.Stepper,
  Actions: ui.Actions,
  Loading,
  LoadError,
  Done,
  PhotoStep,
  DropZone: ui.DropZone,
  LookPicker,
  FormatPicker,
  ProposalStep,
  Stage,
  Waiting,
  RefineForm,
  Versions,
  VariantsStep,
  ResultTile,
  PlannedTile,
  PendingTile,
  Lightbox,
  CropDialog,
};
