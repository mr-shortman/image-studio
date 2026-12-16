import { useEffect, useRef, useState } from "react";
import type { IdeaKind, Locale } from "../contract/index.js";
import type { Api } from "./api.js";

/**
 * Ideen, die zu einem Bild passen: Wünsche zum Foto oder Varianten zum fertigen Bild. Gefragt wird, sobald das Bild da
 * ist: Bis der Nutzer sie braucht, sind sie meist schon da. Liefert undefined, solange sie noch kommen. Klappt es nicht, gelten die festen.
 */
export function useIdeas(options: {
  api: Api;
  kind: IdeaKind;
  locale: Locale;
  /** Das Bild, zu dem es Ideen braucht. Ohne wird nicht gefragt. */
  assetId: string | undefined;
  /** false: Es gelten immer die festen Ideen. */
  enabled: boolean;
  fallback: string[];
}): string[] | undefined {
  const { api, kind, locale, assetId, enabled, fallback } = options;
  const [found, setFound] = useState<Readonly<Record<string, string[]>>>({});
  const asked = useRef(new Set<string>());
  const key = `${locale}:${assetId}`;
  useEffect(() => {
    if (!enabled || !assetId || asked.current.has(key)) return;
    asked.current.add(key);
    const keep = (ideas: string[]) => setFound((all) => ({ ...all, [key]: ideas }));
    // Ein Ausfall ist keine Meldung wert, der Nutzer kommt auch mit den festen Ideen weiter
    void api.ideas({ kind, assetId, locale }).then(
      ({ ideas }) => keep(ideas ?? []),
      () => keep([]),
    );
  }, [api, kind, locale, assetId, enabled, key]);
  if (!enabled) return fallback;
  const ideas = found[key];
  return ideas?.length === 0 ? fallback : ideas;
}
