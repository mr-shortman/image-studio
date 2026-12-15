"use client";
import { useState } from "react";
import { ImageStudio, type StudioResult } from "image-studio/react";

export function ProductImage() {
  const [images, setImages] = useState<StudioResult[]>([]);
  return (
    <>
      <p>{images.length ? `${images.length} Bilder übernommen` : "Noch kein Produktbild"}</p>
      <ImageStudio
        endpoint="/api/image-studio"
        product={{ id: "adventskranz" }}
        onSelect={setImages}
        style={{ "--is-accent": "#1f5a41", "--is-on-accent": "#fff" } as React.CSSProperties}
      />
    </>
  );
}
