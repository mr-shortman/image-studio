import { createContext, useContext } from "react";
import type { StudioComponents } from "./components.js";
import type { SlotFunction } from "./slots.js";
import type { Studio } from "./useImageStudio.js";

type Context = { studio: Studio; components: StudioComponents; slot: SlotFunction };

export const StudioContext = createContext<Context | null>(null);

function useStudioContext(): Context {
  const context = useContext(StudioContext);
  if (!context) throw new Error("Nur innerhalb von <ImageStudio> verwendbar. Ohne <ImageStudio> gibt es useImageStudio().");
  return context;
}

/** Zustand und Aktionen des Studios, für eigene Komponenten innerhalb von <ImageStudio>. */
export const useStudio = (): Studio => useStudioContext().studio;

/** Die geltenden Bausteine: die des Hosts, sonst die mitgelieferten. */
export const useStudioComponents = (): StudioComponents => useStudioContext().components;

export const useSlot = (): SlotFunction => useStudioContext().slot;
