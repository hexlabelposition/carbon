import { DEFAULT_TEMPLATE_SETTINGS } from "@carbon/core";
import { isWithin } from "../../../lib/paths";
import { useT } from "../../i18n/i18n";
import { useVaultSession } from "../../vault/vault-session";
import { SettingSuggestText } from "../../../ui/controls";
import { useVaultSetting, useVaultTree } from "../use-vault-setting";
import { FormatSetting } from "./FormatSetting";
import { Row, Rows } from "./SettingsRows";

/** The formats offered in the lists, besides one of your own. */
const DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"];
const TIME_FORMATS = ["HH:mm", "HH:mm:ss", "h:mm A"];

/**
 * The settings of the module of templates: the folder they are kept in,
 * whose notes are offered as the template of new notes and of the daily
 * ones, the template every new note starts from, and the formats their `{{date}}` and `{{time}}` are written by. A setting
 * of the open vault, which travels with it, as in `.carbon/config.json`.
 * A group of its own while the module is on.
 */
export function TemplateSettings() {
  const t = useT();
  const { vault } = useVaultSession();
  const [settings, set] = useVaultSetting(
    vault,
    (v) => v.templates.settings(),
    (v, value) => v.templates.setSettings(value),
    "the settings of templates",
  );
  const { folders, notes } = useVaultTree(vault);
  if (vault === null) {
    return <p className="px-1 text-faint">{t("modules.noVault")}</p>;
  }
  if (settings === null) return null;
  const templates = notes
    .filter((path) => isWithin(path, settings.folder))
    .map((path) => path.replace(/\.md$/i, ""));
  return (
    <Rows>
      <Row label={t("templates.folder")}>
        <SettingSuggestText
          label={t("templates.folder")}
          value={settings.folder}
          suggestions={folders}
          // The root, offered whatever is typed.
          pinned={["/"]}
          placeholder="/"
          onChange={(folder) => set({ ...settings, folder })}
        />
      </Row>
      <Row label={t("templates.newNotes")} hint={t("templates.newNotes.hint")}>
        <SettingSuggestText
          label={t("templates.newNotes")}
          value={settings.newNote}
          suggestions={templates}
          placeholder={t("settings.dailyNotes.noTemplate")}
          onChange={(newNote) => set({ ...settings, newNote })}
        />
      </Row>
      <FormatSetting
        label={t("templates.dateFormat")}
        field="{{date}}"
        value={settings.dateFormat}
        presets={DATE_FORMATS}
        fallback={DEFAULT_TEMPLATE_SETTINGS.dateFormat}
        onChange={(dateFormat) => set({ ...settings, dateFormat })}
      />
      <FormatSetting
        label={t("templates.timeFormat")}
        field="{{time}}"
        value={settings.timeFormat}
        presets={TIME_FORMATS}
        fallback={DEFAULT_TEMPLATE_SETTINGS.timeFormat}
        onChange={(timeFormat) => set({ ...settings, timeFormat })}
      />
    </Rows>
  );
}
