import type { Vault } from "@carbon/core";
import { CommandPalette } from "../../features/commands/CommandPalette";
import { useCommandPalette } from "../../features/commands/use-command-palette";
import { SearchDialog } from "../../features/search/SearchDialog";
import { LayoutsDialog } from "../../features/workspace/layouts/LayoutsDialog";
import {
  useLayouts,
  type PanelsAccess,
} from "../../features/workspace/layouts/use-layouts";
import { TabSwitcher } from "../../features/workspace/TabSwitcher";
import { useTabSwitcher } from "../../features/workspace/use-tab-switcher";
import { useSearch } from "../../features/search/use-search";
import { QuickSwitcher } from "../../features/switcher/QuickSwitcher";
import { NotePicker } from "../../features/composer/NotePicker";
import { useNotePicker } from "../../features/composer/use-note-picker";
import { TemplatePicker } from "../../features/templates/TemplatePicker";
import { useTemplatePicker } from "../../features/templates/use-template-picker";
import { useQuickSwitcher } from "../../features/switcher/use-quick-switcher";

/** The command palette, shown while it is open (Ctrl+P). */
export function CommandPaletteHost() {
  const palette = useCommandPalette();
  return palette.isOpen ? <CommandPalette palette={palette} /> : null;
}

/**
 * The search dialog, shown while it is open (Ctrl+Shift+F). The hook stays
 * mounted, for its shortcut and command and to keep the last query.
 */
export function SearchHost({ vault }: { vault: Vault }) {
  const search = useSearch(vault);
  return search.isOpen ? <SearchDialog search={search} /> : null;
}

/** The quick switcher, shown while it is open (Ctrl+O). */
export function QuickSwitcherHost({ vault }: { vault: Vault }) {
  const switcher = useQuickSwitcher(vault);
  return switcher.isOpen ? <QuickSwitcher switcher={switcher} /> : null;
}

/** The tab switcher, shown while it is open (Ctrl+I). */
export function TabSwitcherHost({ vault }: { vault: Vault }) {
  const switcher = useTabSwitcher(vault);
  return switcher.isOpen ? <TabSwitcher switcher={switcher} /> : null;
}

/** The saved layouts, shown while they are open. */
export function LayoutsHost({
  vault,
  panels,
}: {
  vault: Vault;
  panels: PanelsAccess;
}) {
  const layouts = useLayouts(vault, panels);
  return layouts.isOpen ? <LayoutsDialog layouts={layouts} /> : null;
}

/** The list of notes to move text to, shown while it is open. */
export function NotePickerHost({ vault }: { vault: Vault }) {
  const picker = useNotePicker(vault);
  return picker.isOpen ? <NotePicker picker={picker} /> : null;
}

/** The list of templates, shown while it is open ("Insert template"). */
export function TemplatePickerHost({ vault }: { vault: Vault }) {
  const picker = useTemplatePicker(vault);
  return picker.isOpen ? <TemplatePicker picker={picker} /> : null;
}
