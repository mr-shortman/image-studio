import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ImageStudio, type StudioResult } from "image-studio/react";
import "./host.css";

function App() {
  const [images, setImages] = useState<StudioResult[]>([]);
  return (
    <main>
      <header>
        <h1>Produktbilder</h1>
        {images.length === 0 ? (
          <p>Noch keine Bilder für dieses Produkt.</p>
        ) : (
          <div className="images">
            {images.map((image) => (
              <a key={image.assetId} href={image.url} target="_blank" rel="noreferrer">
                <img src={`${image.url}?w=480`} alt="Produktbild" />
              </a>
            ))}
          </div>
        )}
      </header>
      <ImageStudio
        endpoint="/api/image-studio"
        defaultLook="hell-neutral"
        onSelect={(results) => setImages((current) => [...current, ...results])}
        onError={(error) => console.warn("Studio:", error.code)}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
