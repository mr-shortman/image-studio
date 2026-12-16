import { ImageStudio } from "@kalendium/image-studio/react";
import type { ExampleProps } from "./main";

/** Aussehen, Texte und Ablauf nur über Props, das Studio bleibt abgeschottet. */
export function Themed({ onSelect }: ExampleProps) {
  return (
    <ImageStudio
      className="themed"
      endpoint="/api/image-studio"
      product={{ id: "theme" }}
      aspectRatios={["4:5", "1:1"]}
      features={{ variants: false, withoutPhoto: false }}
      theme={{
        colorScheme: "light",
        accent: "#7a2e3b",
        surface: "#fffaf3",
        ground: "#f5ebdd",
        border: "#e3d3bd",
        radius: "2px",
        radiusControl: "2px",
        fontHeading: "Georgia, serif",
        headingWeight: 400,
        space: "5px",
      }}
      text={{
        steps: ["Foto", "Bild", "Varianten"],
        photoTitle: "Welches Gesteck möchten Sie zeigen?",
        readyLead: "Wählen Sie eine Stimmung. Alles andere können Sie gleich noch ändern.",
      }}
      onSelect={onSelect}
    />
  );
}
