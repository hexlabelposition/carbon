import { SettingSwitch } from "../../../ui/controls";
import { useT } from "../../i18n/i18n";
import {
  availableFonts,
  codeLigaturesPreference,
  MONO_FONTS,
  monoFontPreference,
  UI_FONTS,
  uiFontPreference,
  useSystemFonts,
  useWarmFonts,
  type FontChoice,
  type SystemFont,
} from "../fonts";
import { FontPicker } from "../FontPicker";
import { NOTE_FONTS, noteFontPreference } from "../note-style";
import { useSearchingSettings } from "../settings-search";
import { Row, Rows } from "./SettingsRows";

/**
 * The three fonts: of the interface, of the note text, and the monospace
 * one, for code and for note text set to monospace; and whether code is
 * drawn with ligatures. A part of the Appearance group.
 */
export function FontSettings({
  listFonts,
}: {
  listFonts: (() => Promise<readonly SystemFont[]>) | undefined;
}) {
  const t = useT();
  const ui = uiFontPreference.use();
  const text = noteFontPreference.use();
  const mono = monoFontPreference.use();
  const ligatures = codeLigaturesPreference.use();
  // Listed as the group opens: it takes a moment, and only once a run.
  const system = useSystemFonts(listFonts);
  // Loaded ahead, so a quick scroll of a list finds them ready. Not for a
  // search, which draws every group: the typing would wait for the fonts.
  const searching = useSearchingSettings();
  useWarmFonts(searching ? null : system);
  /** The installed choices, and the one chosen even if it is gone since. */
  const choices = (fonts: readonly FontChoice[], chosen: string) => {
    const available = availableFonts(fonts);
    return [
      ...available,
      ...fonts.filter((f) => f.value === chosen && !available.includes(f)),
    ].map((f) => ({
      value: f.value,
      label: f.name ?? t("settings.font.system"),
    }));
  };
  return (
    <Rows title={t("settings.fonts")}>
      <Row label={t("settings.font.ui")}>
        <FontPicker
          label={t("settings.font.ui")}
          value={ui}
          named={choices(UI_FONTS, ui)}
          system={system}
          onChange={uiFontPreference.set}
        />
      </Row>
      <Row label={t("settings.font.text")}>
        <FontPicker
          label={t("settings.font.text")}
          value={text}
          named={NOTE_FONTS.map(({ value, label }) => ({
            value,
            label: t(label),
          }))}
          system={system}
          onChange={noteFontPreference.set}
        />
      </Row>
      <Row label={t("settings.font.mono")}>
        <FontPicker
          label={t("settings.font.mono")}
          value={mono}
          named={choices(MONO_FONTS, mono)}
          system={system}
          monospace
          onChange={monoFontPreference.set}
        />
      </Row>
      <Row
        label={t("settings.font.codeLigatures")}
        hint={t("settings.font.codeLigatures.hint")}
      >
        <SettingSwitch
          label={t("settings.font.codeLigatures")}
          checked={ligatures}
          onChange={codeLigaturesPreference.set}
        />
      </Row>
    </Rows>
  );
}

/** The settings of a group, one row each. */
/**
 * The shortcuts the user can change: a click on the keys of one, then the
 * keys to give it. Keys another shortcut has too are marked red on both;
 * keys the app keeps for itself, or without Ctrl, Cmd or Alt, are not
 * taken.
 */
