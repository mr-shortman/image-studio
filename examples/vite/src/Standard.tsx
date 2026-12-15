import { ImageStudio } from "@kalendium/image-studio/react";
import type { ExampleProps } from "./main";

/** Ohne Anpassung. Die störenden Regeln unter .hostile dürfen im Studio nicht ankommen. */
export function Standard({ onSelect }: ExampleProps) {
  return (
    <div className="hostile">
      <ImageStudio
        endpoint="/api/image-studio"
        defaultLook="hell-neutral"
        onSelect={onSelect}
        onError={(error) => console.warn("Studio:", error.code)}
      />
    </div>
  );
}
