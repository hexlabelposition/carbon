import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCommands } from "../commands/commands";
import { useLanguage, useT } from "../i18n/i18n";
import { AppDialog } from "../../ui/dialog/AppDialog";
import { openDialog, useDialog } from "../../ui/dialog/open-dialog";
import { matchesShortcut, useShortcutLabel } from "../shortcuts/shortcuts";
import { useFonts, type SystemFont } from "./fonts";
import { resetNoteSize, useNoteStyle } from "./note-style";
import { ScrollArea } from "../../ui/ScrollArea";
import { DialogHeader } from "../../ui/dialog/DialogHeader";
import { AppearanceSettings } from "./groups/AppearanceSettings";
import { EditorSettings } from "./groups/EditorSettings";
import { GeneralSettings } from "./groups/GeneralSettings";
import { ModuleSettings } from "./groups/ModuleSettings";
import { GroupTabs } from "./groups/GroupTabs";
import {
  GROUPS,
  MODULE_GROUPS,
  useModuleGroups,
  type SettingsGroup,
} from "./groups/settings-groups";
import { HistorySettings } from "./groups/HistorySettings";
import { TemplateSettings } from "./groups/TemplateSettings";
import { FormatterSettings } from "./groups/FormatterSettings";
import { SpellingSettings } from "./groups/SpellingSettings";
import { DailyNoteSettings } from "./groups/DailyNoteSettings";
import { ShortcutSettings } from "./groups/ShortcutSettings";
import { useHelp } from "./groups/use-help";
import { SettingsSearchContext, searchWords } from "./settings-search";
import { SettingsSearchField } from "./SettingsSearchField";

/** Opens the settings dialog; another dialog open closes. */
function openSettings(): void {
  openDialog("settings");
}

/**
 * Offers "Open settings" (Ctrl+, or Cmd+, on a Mac by default) while it
 * is mounted.
 * The shell mounts it only where the settings may open: not on the start
 * screen, where a vault is opened or made.
 */
export function SettingsOpener() {
  const t = useT();
  const shortcut = useShortcutLabel("settings.open");

  useCommands(
    useMemo(
      () => [
        {
          id: "settings.open",
          title: t("settings.open"),
          shortcut,
          run: openSettings,
        },
      ],
      [t, shortcut],
    ),
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!matchesShortcut(event, "settings.open")) return;
      event.preventDefault();
      event.stopPropagation();
      openSettings();
    }
    // Capture: the shortcut is taken before the focused element sees it.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return null;
}

/**
 * The settings of the app: applies the note settings and the language
 * and shows the dialog while it is open. Mount it once, inside the
 * commands provider. What opens it is `SettingsOpener`, mounted apart.
 * `openLogFolder` shows where the log file is (C-606), `openWebPage`
 * opens the page to report a bug on: each is offered in the General group
 * and in the command palette where the platform gives it.
 */
export function Settings({
  openLogFolder,
  openWebPage,
  listFonts,
}: {
  openLogFolder?: () => Promise<void>;
  openWebPage?: (url: string) => Promise<void>;
  /** The font families of the system, offered in the Appearance group. */
  listFonts?: () => Promise<readonly SystemFont[]>;
}) {
  useNoteStyle();
  useFonts();
  const t = useT();
  const language = useLanguage();
  const [open, setOpen] = useDialog("settings");
  /** The group shown: the last one, while the app runs. */
  const [chosen, setGroup] = useState<SettingsGroup>("general");
  // The group of a module turned off is gone: its list shows instead.
  const modules = useModuleGroups();
  const group =
    MODULE_GROUPS.some((g) => g.group === chosen) &&
    !modules.some((g) => g.group === chosen)
      ? "modules"
      : chosen;
  const [query, setQuery] = useState("");
  // The next time the dialog opens, it opens with no search.
  if (!open && query !== "") setQuery("");
  const words = useMemo(() => searchWords(query), [query]);
  const searching = words.length > 0;
  /** Takes the focus as the dialog opens: what is typed is searched. */
  const searchField = useRef<HTMLInputElement>(null);
  /** The tab of the group shown, where the arrows go from the search. */
  const groupTab = useRef<HTMLButtonElement>(null);

  function showGroup(next: SettingsGroup) {
    setGroup(next);
    setQuery("");
  }

  // The language of the page: hyphenation follows it.
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const help = useHelp(openLogFolder, openWebPage);

  useCommands(
    useMemo(
      () => [
        {
          id: "settings.resetNoteSize",
          title: t("settings.resetNoteSize"),
          run: resetNoteSize,
        },
        ...(help.openLogs === undefined
          ? []
          : [{ id: "logs.open", title: t("logs.open"), run: help.openLogs }]),
        ...(help.reportBug === undefined
          ? []
          : [
              {
                id: "help.reportBug",
                title: t("help.reportBug"),
                run: help.reportBug,
              },
            ]),
      ],
      [t, help],
    ),
  );

  const content: Record<SettingsGroup, () => ReactNode> = {
    general: () => <GeneralSettings help={help} />,
    appearance: () => <AppearanceSettings listFonts={listFonts} />,
    editor: () => <EditorSettings />,
    modules: () => <ModuleSettings onShow={showGroup} />,
    history: () => <HistorySettings />,
    dailyNotes: () => <DailyNoteSettings />,
    templates: () => <TemplateSettings />,
    formatter: () => <FormatterSettings />,
    spelling: () => <SpellingSettings />,
    shortcuts: () => <ShortcutSettings />,
  };
  // A search looks through every group there is a tab for.
  const shown = [...GROUPS, ...modules].filter(
    (g) => searching || g.group === group,
  );

  return (
    <AppDialog
      open={open}
      onClose={() => setOpen(false)}
      initialFocus={searchField}
      // Centered by its margins, not moved back by half its size: a move of
      // half an odd size lands between pixels, and the text in it is drawn
      // blurred. Sizes in pixels, not as the classes of the scale: the root
      // text is 13px, so a step of the scale is 3.25px, and "w-220" would be
      // 715px, not 880.
      className="dialog-center flex h-[min(600px,var(--cb-dialog-max-h))] w-[880px] max-w-(--cb-dialog-max-w) flex-col overflow-hidden rounded-lg border border-line bg-bg shadow-dialog"
    >
      <DialogHeader title={t("settings.title")} />
      <div className="flex min-h-0 flex-1">
        {/* The groups at the left, one shown at a time at the right. */}
        {/* A share of the dialog, so it grows and shrinks with it; a name
            that has not the room is cut short (`TruncatedText`). */}
        <nav className="flex w-[27%] max-w-[260px] min-w-[180px] shrink-0 flex-col border-r border-line bg-panel p-2">
          <SettingsSearchField
            ref={searchField}
            query={query}
            onQuery={setQuery}
            onLeave={() => groupTab.current?.focus()}
          />
          <GroupTabs
            current={searching ? null : group}
            onShow={showGroup}
            currentRef={groupTab}
          />
          <p className="mt-auto px-2.5 pb-1 text-small text-faint">
            {t("settings.version", { version: __CARBON_VERSION__ })}
          </p>
        </nav>
        <ScrollArea
          rootClassName="min-w-0 flex-1"
          autoHide
          className="flex-1"
          role="tabpanel"
          id="settings-panel"
          aria-label={searching ? t("settings.search") : undefined}
          aria-labelledby={searching ? undefined : `settings-tab-${group}`}
        >
          {/* A readable column, as the text of a note: 600px wide at most. */}
          <div className="group/settings mx-auto flex max-w-[600px] flex-col gap-6 px-8 pt-6 pb-8">
            {shown.map(({ group: id, label }) => (
              <SettingsSearchContext
                key={id}
                value={{ words, under: [t(label)] }}
              >
                {/* A group with nothing found in it is not shown: its
                    settings know if they are (`data-setting`). */}
                <section
                  className={`flex flex-col gap-6 ${
                    searching ? "not-has-[[data-setting]]:hidden" : ""
                  }`}
                >
                  <h2 className="text-h2 font-semibold">{t(label)}</h2>
                  {content[id]()}
                </section>
              </SettingsSearchContext>
            ))}
            {searching && (
              <p className="text-muted group-has-[[data-setting]]/settings:hidden">
                {t("settings.searchEmpty")}
              </p>
            )}
          </div>
        </ScrollArea>
      </div>
    </AppDialog>
  );
}
