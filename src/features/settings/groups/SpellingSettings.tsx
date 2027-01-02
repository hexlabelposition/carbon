import type { SpellLanguage } from "../../../workers/spell-messages";
import { SettingSwitch } from "../../../ui/controls";
import { CloseIcon } from "../../../ui/icons";
import { useT, type MessageKey } from "../../i18n/i18n";
import {
  ownWords,
  SPELL_LANGUAGES,
  spellLanguagesPreference,
  useOwnWords,
} from "../../spelling/spelling-options";
import { Row, RowBlock, Rows } from "./SettingsRows";

const LANGUAGE_NAMES: Record<SpellLanguage, MessageKey> = {
  en: "spelling.english",
  pl: "spelling.polish",
  ru: "spelling.russian",
};

/**
 * The settings of the module of spelling: the languages checked, and the
 * words the user added, each to be taken out again. A group of its own
 * while the module is on.
 */
export function SpellingSettings() {
  const t = useT();
  const languages = spellLanguagesPreference.use();
  const words = useOwnWords();
  return (
    <>
      <Rows title={t("spelling.languages")}>
        {SPELL_LANGUAGES.map((language) => (
          <Row key={language} label={t(LANGUAGE_NAMES[language])}>
            <SettingSwitch
              label={t(LANGUAGE_NAMES[language])}
              checked={languages.includes(language)}
              onChange={(on) =>
                spellLanguagesPreference.set(
                  SPELL_LANGUAGES.filter((other) =>
                    other === language ? on : languages.includes(other),
                  ),
                )
              }
            />
          </Row>
        ))}
      </Rows>
      <Rows title={t("spelling.ownWords")}>
        <RowBlock text={words.join("\n")}>
          {words.length === 0 ? (
            <p className="px-4 py-3 text-small text-faint">
              {t("spelling.noWords")}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5 px-4 py-3">
              {words.map((word) => (
                <li
                  key={word}
                  className="flex items-center gap-1 rounded-sm bg-raise py-0.5 pr-0.5 pl-2"
                >
                  {word}
                  <button
                    type="button"
                    aria-label={t("spelling.remove", { word })}
                    className="flex size-5 items-center justify-center rounded-sm text-muted hover:bg-selected hover:text-fg"
                    onClick={() => ownWords.remove(word)}
                  >
                    <CloseIcon className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </RowBlock>
      </Rows>
    </>
  );
}
