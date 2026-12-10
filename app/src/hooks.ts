import { strings, type Strings } from "./i18n";
import { useStore } from "./store";

export function useT(): Strings {
  const lang = useStore((s) => s.settings.lang);
  return strings[lang];
}
