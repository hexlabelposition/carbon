import { redo, undo } from "@codemirror/commands";
import { keys } from "../../commands/commands";
import { useT } from "../../i18n/i18n";
import { useShortcutLabel } from "../../shortcuts/shortcuts";
import {
  CopyIcon,
  CutIcon,
  EmojiIcon,
  ExtractIcon,
  LinkIcon,
  PasteIcon,
  RedoIcon,
  SelectAllIcon,
  UndoIcon,
  WikiLinkIcon,
} from "../../../ui/icons";
import { MenuItem, MenuItemBody, MenuSeparator } from "../../../ui/menu";
import type { EditorMenu } from "./use-editor-menu";

/**
 * The items of the menu of a note that act on its text, as those of a
 * text field in other apps: undo and redo, cut, copy, paste, an emoji
 * (`EmojiPicker`), a link to a note or to the web, moving the selected
 * text to another note, and select all.
 */
export function EditItems({
  menu,
  readOnly,
  canExtract,
}: {
  menu: EditorMenu;
  readOnly: boolean;
  /** Whether the selected text can be moved to another note. */
  canExtract: boolean;
}) {
  const t = useT();
  const emojiShortcut = useShortcutLabel("emoji.open");
  const { selected, steps } = menu.target;
  return (
    <>
      <MenuItem
        disabled={readOnly || !steps.undo}
        onClick={() => menu.run(undo)}
      >
        <MenuItemBody icon={UndoIcon} keys={keys("Mod+Z")}>
          {t("editor.undo")}
        </MenuItemBody>
      </MenuItem>
      <MenuItem
        disabled={readOnly || !steps.redo}
        onClick={() => menu.run(redo)}
      >
        <MenuItemBody icon={RedoIcon} keys={keys("Mod+Shift+Z")}>
          {t("editor.redo")}
        </MenuItemBody>
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        disabled={readOnly || !selected}
        onClick={() => menu.copy(true)}
      >
        <MenuItemBody icon={CutIcon} keys={keys("Mod+X")}>
          {t("editor.cut")}
        </MenuItemBody>
      </MenuItem>
      <MenuItem disabled={!selected} onClick={() => menu.copy(false)}>
        <MenuItemBody icon={CopyIcon} keys={keys("Mod+C")}>
          {t("editor.copy")}
        </MenuItemBody>
      </MenuItem>
      <MenuItem disabled={readOnly} onClick={menu.paste}>
        <MenuItemBody icon={PasteIcon} keys={keys("Mod+V")}>
          {t("editor.paste")}
        </MenuItemBody>
      </MenuItem>
      <MenuItem disabled={readOnly} onClick={menu.laterEmoji}>
        <MenuItemBody icon={EmojiIcon} keys={emojiShortcut}>
          {t("emoji.open")}
        </MenuItemBody>
      </MenuItem>
      <MenuSeparator />
      <MenuItem disabled={readOnly} onClick={() => menu.laterLink("note")}>
        <MenuItemBody icon={WikiLinkIcon}>{t("editor.addLink")}</MenuItemBody>
      </MenuItem>
      <MenuItem disabled={readOnly} onClick={() => menu.laterLink("web")}>
        <MenuItemBody icon={LinkIcon}>
          {t("editor.addExternalLink")}
        </MenuItemBody>
      </MenuItem>
      {canExtract && (
        <MenuItem disabled={readOnly || !selected} onClick={menu.laterExtract}>
          <MenuItemBody icon={ExtractIcon}>
            {t("composer.extract")}
          </MenuItemBody>
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem onClick={menu.selectAll}>
        <MenuItemBody icon={SelectAllIcon} keys={keys("Mod+A")}>
          {t("editor.selectAll")}
        </MenuItemBody>
      </MenuItem>
    </>
  );
}
