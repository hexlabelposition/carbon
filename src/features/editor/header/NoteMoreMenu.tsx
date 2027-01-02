import { Menu } from "@base-ui/react/menu";
import { useT } from "../../i18n/i18n";
import { barButton } from "../../../ui/button-styles";
import {
  ExportIcon,
  MergeIcon,
  MoreIcon,
  TrashIcon,
  VersionsIcon,
} from "../../../ui/icons";
import { showHistoryPanel } from "../../history/history-preview";
import { historyEnabledPreference } from "../../history/history-options";
import {
  MenuItem,
  MenuItemBody,
  MenuPanel,
  MenuSeparator,
} from "../../../ui/menu";
import { Tooltip } from "../../../ui/Tooltip";

/**
 * "More" at the right end of the bar above a note: three dots, one above
 * another, and a menu of what can be done with the note besides: its
 * history of versions (while that module is on), "Export to PDF",
 * merging it with another (`useNoteComposer`) and at the end, apart, "Move to trash".
 */
export function NoteMoreMenu({
  onExportPdf,
  onMerge,
  onDelete,
}: {
  onExportPdf: () => void;
  onMerge: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  // Left out while the module of the history is off.
  const history = historyEnabledPreference.use();
  return (
    <Menu.Root>
      <Tooltip label={t("editor.more")}>
        <Menu.Trigger aria-label={t("editor.more")} className={barButton}>
          <MoreIcon className="size-5" />
        </Menu.Trigger>
      </Tooltip>
      <MenuPanel
        positioner={{
          side: "bottom",
          align: "end",
          sideOffset: 4,
          collisionPadding: 8,
        }}
        // Not back to the button: closed by Escape, base-ui would draw its
        // focus ring on it.
        popup={{ finalFocus: false }}
        className="w-max"
      >
        {history && (
          <MenuItem onClick={showHistoryPanel}>
            <MenuItemBody icon={VersionsIcon}>
              {t("editor.versionHistory")}
            </MenuItemBody>
          </MenuItem>
        )}
        <MenuItem onClick={onExportPdf}>
          <MenuItemBody icon={ExportIcon}>{t("editor.exportPdf")}</MenuItemBody>
        </MenuItem>
        <MenuItem onClick={onMerge}>
          <MenuItemBody icon={MergeIcon}>{t("composer.merge")}</MenuItemBody>
        </MenuItem>
        <MenuSeparator />
        <MenuItem className="text-danger" onClick={onDelete}>
          <MenuItemBody icon={TrashIcon}>{t("tree.delete")}</MenuItemBody>
        </MenuItem>
      </MenuPanel>
    </Menu.Root>
  );
}
