import { useT } from "../../i18n/i18n";
import { historyEnabledPreference } from "../../history/history-options";
import { templatesEnabledPreference } from "../../templates/template-options";
import { dailyNotesEnabledPreference } from "../../daily-notes/daily-note-options";
import { calendarEnabledPreference } from "../../calendar/calendar-options";
import { graphEnabledPreference } from "../../graph/graph-options";
import { uniqueNoteEnabledPreference } from "../../unique-note/unique-note-options";
import { formatterEnabledPreference } from "../../formatter/formatter-options";
import { spellingEnabledPreference } from "../../spelling/spelling-options";
import { layoutsEnabledPreference } from "../../workspace/layouts/layout-options";
import { homeEnabledPreference } from "../../home/home-options";
import { SettingSwitch } from "../../../ui/controls";
import { Tooltip } from "../../../ui/Tooltip";
import {
  BellIcon,
  CalendarIcon,
  DailyNoteIcon,
  FormatNoteIcon,
  GraphIcon,
  HomeIcon,
  InteractiveModeIcon,
  LayoutsIcon,
  SandboxIcon,
  SyncIcon,
  UniqueNoteIcon,
  SlidersIcon,
  SpellingIcon,
  TemplatesIcon,
  VersionsIcon,
  type IconComponent,
} from "../../../ui/icons";
import { Rows } from "./SettingsRows";
import { useSettingFound } from "../settings-search";
import type { SettingsGroup } from "./settings-groups";

/**
 * The modules: parts of the app that can be turned off, one row each with
 * its switch, and while it is on a button to its settings, a group of
 * their own in the column (`MODULE_GROUPS`). The history of versions, for
 * a start, the start page, the graph, the daily notes, the unique notes,
 * the templates, the formatting of notes, the spelling, the calendar, the
 * saved layouts, the notifications, the sync and the interactive mode. A module with no
 * settings, as the graph, has no button; one still in the
 * making, as the last three, is marked experimental, and cannot be turned
 * on yet.
 */
export function ModuleSettings({
  onShow,
}: {
  /** Shows the group of settings of a module. */
  onShow: (group: SettingsGroup) => void;
}) {
  const t = useT();
  const history = historyEnabledPreference.use();
  const home = homeEnabledPreference.use();
  const graph = graphEnabledPreference.use();
  const dailyNotes = dailyNotesEnabledPreference.use();
  const uniqueNote = uniqueNoteEnabledPreference.use();
  const templates = templatesEnabledPreference.use();
  const formatter = formatterEnabledPreference.use();
  const spelling = spellingEnabledPreference.use();
  const calendar = calendarEnabledPreference.use();
  const layouts = layoutsEnabledPreference.use();
  return (
    <Rows>
      <Module
        name={t("modules.history")}
        about={t("modules.history.about")}
        icon={VersionsIcon}
        enabled={history}
        onEnabled={historyEnabledPreference.set}
        onSettings={() => onShow("history")}
      />
      <Module
        name={t("modules.home")}
        about={t("modules.home.about")}
        icon={HomeIcon}
        enabled={home}
        onEnabled={homeEnabledPreference.set}
      />
      <Module
        name={t("modules.graph")}
        about={t("modules.graph.about")}
        icon={GraphIcon}
        enabled={graph}
        onEnabled={graphEnabledPreference.set}
      />
      <Module
        name={t("modules.dailyNotes")}
        about={t("modules.dailyNotes.about")}
        icon={DailyNoteIcon}
        enabled={dailyNotes}
        onEnabled={dailyNotesEnabledPreference.set}
        onSettings={() => onShow("dailyNotes")}
      />
      <Module
        name={t("modules.uniqueNote")}
        about={t("modules.uniqueNote.about")}
        icon={UniqueNoteIcon}
        enabled={uniqueNote}
        onEnabled={uniqueNoteEnabledPreference.set}
      />
      <Module
        name={t("modules.templates")}
        about={t("modules.templates.about")}
        icon={TemplatesIcon}
        enabled={templates}
        onEnabled={templatesEnabledPreference.set}
        onSettings={() => onShow("templates")}
      />
      <Module
        name={t("modules.formatter")}
        about={t("modules.formatter.about")}
        icon={FormatNoteIcon}
        enabled={formatter}
        onEnabled={formatterEnabledPreference.set}
        onSettings={() => onShow("formatter")}
      />
      <Module
        name={t("modules.spelling")}
        about={t("modules.spelling.about")}
        icon={SpellingIcon}
        enabled={spelling}
        onEnabled={spellingEnabledPreference.set}
        onSettings={() => onShow("spelling")}
      />
      <Module
        name={t("modules.calendar")}
        about={t("modules.calendar.about")}
        icon={CalendarIcon}
        enabled={calendar}
        onEnabled={calendarEnabledPreference.set}
      />
      <Module
        name={t("modules.layouts")}
        about={t("modules.layouts.about")}
        icon={LayoutsIcon}
        enabled={layouts}
        onEnabled={layoutsEnabledPreference.set}
      />
      <Module
        name={t("modules.notifications")}
        about={t("modules.notifications.about")}
        icon={BellIcon}
        experimental
        enabled={false}
      />
      <Module
        name={t("modules.sync")}
        about={t("modules.sync.about")}
        icon={SyncIcon}
        experimental
        enabled={false}
      />
      <Module
        name={t("modules.interactive")}
        about={t("modules.interactive.about")}
        icon={InteractiveModeIcon}
        experimental
        enabled={false}
      />
    </Rows>
  );
}

/**
 * A module: its icon, name and what it does, the button to its settings
 * while it is on, if it has any, and the switch that turns it on and off.
 * One still in the making has a mark beside its name; with no
 * `onEnabled`, its switch cannot be turned.
 */
function Module({
  name,
  about,
  icon: ModuleIcon,
  experimental = false,
  enabled,
  onEnabled,
  onSettings,
}: {
  name: string;
  about: string;
  icon: IconComponent;
  /** Still in the making: marked so beside its name. */
  experimental?: boolean;
  enabled: boolean;
  onEnabled?: (enabled: boolean) => void;
  onSettings?: () => void;
}) {
  const t = useT();
  const settingsLabel = t("modules.settings", { name });
  const found = useSettingFound(name, about);
  if (!found) return null;
  return (
    <div data-setting className="flex min-h-14 items-center gap-3 px-4 py-2.5">
      <ModuleIcon className="size-5 shrink-0 text-muted" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2">
          <span className="font-medium">{name}</span>
          {experimental && <ExperimentalMark />}
        </span>
        <span className="text-small text-faint">{about}</span>
      </div>
      {enabled && onSettings !== undefined && (
        <Tooltip label={settingsLabel}>
          <button
            type="button"
            aria-label={settingsLabel}
            // Framed as the controls of the settings beside it.
            className="flex size-7 shrink-0 items-center justify-center rounded-md border border-line-strong bg-panel text-muted outline-none hover:bg-raise hover:text-fg focus-visible:ring-1 focus-visible:ring-line-strong"
            onClick={onSettings}
          >
            <SlidersIcon className="size-4.5" />
          </button>
        </Tooltip>
      )}
      <SettingSwitch
        label={name}
        checked={enabled}
        onChange={(checked) => onEnabled?.(checked)}
        disabled={onEnabled === undefined}
      />
    </div>
  );
}

/**
 * "Experimental": a small pill with a flask, in the color of things still
 * being tried out, beside the name of a module in the making.
 */
function ExperimentalMark() {
  const t = useT();
  return (
    <span className="flex h-4.5 shrink-0 items-center gap-1 rounded-full border border-experimental/30 bg-experimental/10 px-1.5 text-label font-medium text-experimental">
      <SandboxIcon className="size-3" />
      {t("modules.experimental")}
    </span>
  );
}
