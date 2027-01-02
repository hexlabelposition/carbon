import type { NotePath, TitleHit, Vault } from "@carbon/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommands } from "../commands/commands";
import { useT } from "../i18n/i18n";
import { useWorkspace } from "../workspace/workspace";
import { useDialog } from "../../ui/dialog/open-dialog";
import { matchesShortcut, useShortcutLabel } from "../shortcuts/shortcuts";
import { useNoteSearch, type NoteSearch } from "./use-note-search";
import { errorText } from "../i18n/error-text";

export interface QuickSwitcher {
  isOpen: boolean;
  close(): void;
  search: NoteSearch;
  /** Opens a hit, in the active tab or, with `newTab`, in a new one. */
  choose(hit: TitleHit, newTab: boolean): void;
  /** Makes the note at `path` and opens it. */
  create(path: NotePath, newTab: boolean): void;
  /** Why the last `create` failed, until the query changes. */
  error: string | null;
}

/**
 * The quick switcher: Ctrl+O (Cmd+O on a Mac) opens it with the notes
 * opened last, typing narrows the notes by title, and a note that is not
 * there can be made, where new notes go (a setting of the vault) or in
 * the folders typed before its name. It is the one way to make a note by its name: there is no
 * dialog of its own for that.
 */
export function useQuickSwitcher(vault: Vault): QuickSwitcher {
  const t = useT();
  const [isOpen, setOpen] = useDialog("switcher");
  const shortcut = useShortcutLabel("switcher.open");
  const { open } = useWorkspace();
  const found = useNoteSearch(vault, isOpen);
  const { setQuery: search } = found;
  const [error, setError] = useState<string | null>(null);

  const setQuery = useCallback(
    (next: string) => {
      search(next);
      setError(null);
    },
    [search],
  );

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, [setOpen, setQuery]);

  // Empty each time: another dialog may have closed it, not `close`.
  const show = useCallback(() => {
    setQuery("");
    setOpen(true);
  }, [setOpen, setQuery]);

  useCommands(
    useMemo(
      () => [
        {
          id: "switcher.open",
          title: t("switcher.open"),
          shortcut,
          run: show,
        },
      ],
      [t, show, shortcut],
    ),
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!matchesShortcut(event, "switcher.open")) return;
      show();
      // Not the browser's "open file", nor the editor's use of the key.
      event.preventDefault();
      event.stopPropagation();
    }
    // Capture: the shortcut is taken before the focused element sees it.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [show]);

  const choose = useCallback(
    (hit: TitleHit, newTab: boolean) => {
      open(hit.path, { target: newTab ? "newTab" : "here" });
      close();
    },
    [open, close],
  );

  const create = useCallback(
    (path: NotePath, newTab: boolean) => {
      vault.notes.create(path).then(
        (at) => {
          open(path, { target: newTab ? "newTab" : "here", at });
          close();
        },
        (reason: unknown) => setError(errorText(reason)),
      );
    },
    [vault, open, close],
  );

  return {
    isOpen,
    close,
    search: { ...found, setQuery },
    choose,
    create,
    error,
  };
}
