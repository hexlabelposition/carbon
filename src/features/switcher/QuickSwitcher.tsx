import { useT } from "../i18n/i18n";
import { NoteListDialog } from "./NoteListDialog";
import type { QuickSwitcher as Switcher } from "./use-quick-switcher";

/**
 * The quick switcher dialog: picks the note to open, in the active tab or,
 * with Ctrl, in a new one, or makes it.
 */
export function QuickSwitcher({ switcher }: { switcher: Switcher }) {
  const t = useT();
  const { search, error } = switcher;
  return (
    <NoteListDialog
      search={search}
      label={t("switcher.label")}
      placeholder={t("switcher.placeholder")}
      error={
        error === null ? null : t("switcher.createFailed", { reason: error })
      }
      onClose={switcher.close}
      onChoose={switcher.choose}
      onCreate={switcher.create}
    />
  );
}
