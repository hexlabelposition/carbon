import { ContextMenu } from "@base-ui/react/context-menu";
import type { EditorView } from "@codemirror/view";
import type { ReactNode } from "react";
import { MenuPanel, MenuSeparator, SpecialItems } from "../../../ui/menu";
import { PaneItems, type PaneActions } from "./PaneItems";
import { scrollParentOf } from "../glide";
import { heldTableFocus } from "../table/drawn-table";
import type { NoteName } from "../MarkdownEditor";
import { EditItems } from "./EditItems";
import { NoteLookItems } from "./NoteLookItems";
import {
  CodeItems,
  HeadingItems,
  ImageItems,
  TableItems,
  ListItems,
  TaskItems,
  WebLinkItems,
} from "./TargetItems";
import { SpellingItems } from "./SpellingItems";
import { useEditorMenu } from "./use-editor-menu";

interface EditorContextMenuProps extends PaneActions {
  /** The editor the menu acts on, once it is made. */
  view: () => EditorView | null;
  /** Read only: nothing can be cut or pasted. */
  readOnly: boolean;
  /** The path of the note, to remember what is set for it alone. */
  notePath?: string;
  /**
   * The name of the note: on its first heading the menu gives the note
   * the heading as its name, or the heading the name.
   */
  title?: NoteName;
  /** Moves the selected text to another note: offered when given. */
  onExtract?: () => void;
  /** The editor, which the right button opens the menu over. */
  children: ReactNode;
}

/**
 * The menu of the right button in a note. First what depends on where it
 * was opened (`TargetItems`): a word spelled wrong (`SpellingItems`), the first heading, a list with tasks, a web link or an email
 * address, a drawn image, a table, code. Then the text (`EditItems`), the
 * look of notes (`NoteLookItems`) and the pane and the tab (`PaneItems`). It takes the place
 * of the menu of the WebView, which the app shuts (`useContextMenuGuard`).
 * What it was opened on and what its items do is in `useEditorMenu`.
 */
export function EditorContextMenu({
  view,
  readOnly,
  notePath,
  title,
  onExtract,
  children,
  ...pane
}: EditorContextMenuProps) {
  const menu = useEditorMenu({ view, readOnly, notePath, title, onExtract });

  return (
    <ContextMenu.Root
      onOpenChange={menu.onOpenChange}
      onOpenChangeComplete={menu.onOpenChangeComplete}
    >
      <ContextMenu.Trigger
        className="flex flex-1 flex-col"
        onContextMenuCapture={menu.onContextMenuCapture}
      >
        {children}
      </ContextMenu.Trigger>
      <MenuPanel
        popup={{
          // Back to the text, where the cursor is; to read, to the scroll
          // of the note, so the keys scroll it.
          finalFocus: () => {
            const editor = view();
            if (editor === null) return false;
            // To the selected cells of a table, so the keys act on them.
            const table = heldTableFocus();
            if (table !== null) return table;
            if (!readOnly) return editor.contentDOM;
            return scrollParentOf(editor.dom) ?? false;
          },
        }}
      >
        {/* What it was opened on: icons in the accent color, apart from the rest. */}
        <SpecialItems>
          <SpellingItems menu={menu} notePath={notePath} />
          {title !== undefined && !readOnly && (
            <HeadingItems menu={menu} title={title} />
          )}
          <TaskItems menu={menu} />
          <ListItems menu={menu} />
          <WebLinkItems menu={menu} />
          <ImageItems menu={menu} />
          <TableItems menu={menu} readOnly={readOnly} notePath={notePath} />
          <CodeItems menu={menu} />
        </SpecialItems>
        <EditItems
          menu={menu}
          readOnly={readOnly}
          canExtract={onExtract !== undefined}
        />
        <MenuSeparator />
        <NoteLookItems notePath={notePath} />
        <PaneItems {...pane} />
      </MenuPanel>
    </ContextMenu.Root>
  );
}
