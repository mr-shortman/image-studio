import type { StudioText } from "./strings.js";

/**
 * Deutsche Texte in der Sie-Form: `<ImageStudio text={germanFormal} />`. Enthalten ist nur, was sonst duzt. Einzelnes
 * lässt sich darüber legen: `{ ...germanFormal, photoTitle: "Welches Gesteck möchten Sie zeigen?" }`.
 */
export const germanFormal = {
  runs: "Ihre Bilder",
  noRuns: "Hier finden Sie wieder, was Sie angefangen haben.",

  photoTitle: "Welches Produkt möchten Sie zeigen?",
  readyLead: "Wählen Sie eine Stimmung. Alles andere können Sie gleich noch ändern.",

  creatingTitle: "Ihr Vorschlag entsteht",
  changingTitle: "Ihre Änderung entsteht",
  waitingTips: [
    "Gleich können Sie in eigenen Worten sagen, was anders sein soll.",
    "Jede Änderung wird eine eigene Version. Nichts geht verloren.",
    "Sie können schon weiterarbeiten. Das Bild entsteht im Hintergrund.",
  ],
  waitingWish: "Ihre Änderung",
  proposalTitle: "Gefällt Ihnen das Bild?",
  proposalLead: "Sagen Sie, was anders sein soll, oder gehen Sie weiter.",
  showPhoto: "Ihr Foto zeigen",
  original: "Ihr Foto",

  planTitle: "Welche Varianten brauchen Sie?",
  planLead: "Passen Sie die Ideen an oder beschreiben Sie eigene.",
  findingIdeas: "Wir suchen passende Ideen zu Ihrem Bild.",
  pickTitle: "Welche Bilder möchten Sie übernehmen?",
  pickLead: "Tippen Sie auf ein Bild, um es auszuwählen.",
  variantPlaceholder: "Beschreiben Sie das Bild",
  anyVariant: "Überraschen Sie mich",
  approved: "Ihr Bild",
  pickFirst: "Wählen Sie mindestens ein Bild",
  pickFewer: (max: number) => (max === 1 ? "Wählen Sie nur ein Bild" : `Wählen Sie höchstens ${max} Bilder`),

  doneLead: "Sie können direkt mit dem nächsten Produkt weitermachen.",

  working: { checking: "Wird mit Ihrem Foto verglichen" },
  errors: {
    unauthorized: "Sie sind nicht angemeldet oder dürfen das Studio nicht benutzen.",
    "not-found": "Das Bild ist nicht mehr vorhanden. Laden Sie das Foto erneut hoch.",
    "invalid-request": "Das ging so nicht. Ändern Sie Ihre Angaben und versuchen Sie es erneut.",
    "unsupported-image": "Dieses Format geht nicht. Speichern Sie das Foto als JPEG, PNG oder WebP.",
    "image-too-small": "Das Foto ist zu klein. Nehmen Sie eins mit mindestens 256 Pixeln pro Seite.",
    busy: "Gerade ist viel los. Versuchen Sie es in einer Minute erneut.",
    "content-rejected": "Das lässt sich so nicht darstellen. Beschreiben Sie es anders.",
    timeout: "Das hat zu lange gedauert. Versuchen Sie es erneut.",
    internal: "Das hat nicht geklappt. Versuchen Sie es erneut.",
  },
} satisfies StudioText;
