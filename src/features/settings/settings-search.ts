import { createContext, useContext } from "react";

/** A text as the search compares it: case and "ё" make no difference. */
function folded(text: string): string {
  return text.toLowerCase().replaceAll("ё", "е");
}

/** The words of what was typed in the search; none while it is empty. */
export function searchWords(query: string): readonly string[] {
  return folded(query)
    .split(/\s+/)
    .filter((word) => word !== "");
}

/** Whether each of `words` is in one of `texts`, as a part of it. */
export function matchesSearch(
  words: readonly string[],
  texts: readonly string[],
): boolean {
  const all = folded(texts.join("\n"));
  return words.every((word) => all.includes(word));
}

/**
 * The search the settings are shown for: its words, and the names a
 * setting stands under, of its group and its card. A setting is found by
 * these too, so "fonts" finds every setting of the card of fonts.
 */
export interface SettingsSearch {
  words: readonly string[];
  under: readonly string[];
}

/** Given by the dialog; with no words every setting shows. */
export const SettingsSearchContext = createContext<SettingsSearch>({
  words: [],
  under: [],
});

/** Whether the settings are shown as the results of a search. */
export function useSearchingSettings(): boolean {
  return useContext(SettingsSearchContext).words.length > 0;
}

/** Whether a setting with these texts shows: always, if nothing is searched. */
export function useSettingFound(...texts: readonly string[]): boolean {
  const { words, under } = useContext(SettingsSearchContext);
  return words.length === 0 || matchesSearch(words, [...under, ...texts]);
}
