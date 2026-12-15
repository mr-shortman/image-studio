"use client";
import { useState } from "react";
import { ImageStudio, type StudioResult } from "@kalendium/image-studio/react";

export function ProductImage() {
  const [images, setImages] = useState<StudioResult[]>([]);
  return (
    <>
      <p>{images.length ? `${images.length} Bilder übernommen` : "Noch kein Produktbild"}</p>
      <ImageStudio
        endpoint="/api/image-studio"
        product={{ id: "adventskranz" }}
        onSelect={setImages}
        theme={{ accent: "#1f5a41", onAccent: "#fff" }}
      />
    </>
  );
}
