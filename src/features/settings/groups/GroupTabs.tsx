import { type KeyboardEvent as ReactKeyboardEvent, type Ref } from "react";
import { useT } from "../../i18n/i18n";
import { TruncatedText } from "../../../ui/TruncatedText";
import {
  GROUPS,
  useModuleGroups,
  type GroupTab,
  type SettingsGroup,
} from "./settings-groups";

/**
 * The groups as a column of tabs, those of the modules that are on below
 * a line. Up and Down move between them all, as the arrows of other lists
 * do.
 */
export function GroupTabs({
  current,
  onShow,
  currentRef,
}: {
  /** The group shown; none while the settings are searched. */
  current: SettingsGroup | null;
  onShow: (group: SettingsGroup) => void;
  /** Given the tab of the group shown. */
  currentRef?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const modules = useModuleGroups();
  const all = [...GROUPS, ...modules];
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const at = all.findIndex((g) => g.group === current);
    const next = all[(at + step + all.length) % all.length].group;
    onShow(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  }

  function tab({ group, label, icon: GroupIcon }: GroupTab) {
    const selected = group === current;
    return (
      <button
        key={group}
        ref={selected ? currentRef : undefined}
        type="button"
        role="tab"
        id={`settings-tab-${group}`}
        aria-selected={selected}
        aria-controls="settings-panel"
        tabIndex={selected ? 0 : -1}
        className={`flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2.5 text-left whitespace-nowrap outline-none hover:bg-raise hover:text-fg focus-visible:ring-1 focus-visible:ring-line-strong ${
          selected ? "bg-selected font-medium text-fg" : "text-muted"
        }`}
        onClick={() => onShow(group)}
      >
        <GroupIcon className="size-4.5 shrink-0" />
        <TruncatedText text={t(label)} side="right" />
      </button>
    );
  }

  return (
    <div
      role="tablist"
      aria-orientation="vertical"
      aria-label={t("settings.title")}
      className="flex flex-col gap-0.5"
      onKeyDown={onKeyDown}
    >
      {GROUPS.map(tab)}
      {modules.length > 0 && (
        <div role="presentation" className="mx-2.5 my-1.5 h-px bg-line" />
      )}
      {modules.map(tab)}
    </div>
  );
}
