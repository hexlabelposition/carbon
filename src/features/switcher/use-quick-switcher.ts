import {
  placeNewNote,
  type NotePath,
  type TitleHit,
  type Vault,
} from "@carbon/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommands } from "../commands/commands";
import { useT } from "../i18n/i18n";
import { useAppSettings } from "../settings/app-settings";
import { useWorkspace } from "../workspace/workspace";
import { useDialog } from "../../ui/dialog/open-dialog";
import { matchesShortcut, useShortcutLabel } from "../shortcuts/shortcuts";
import { newNotePath } from "./new-note-path";
import { errorText } from "../i18n/error-text";

export interface QuickSwitcher {
  isOpen: boolean;
  close(): void;
  query: string;
  setQuery(query: string): void;
  /** The notes that match, or the recent notes while nothing is typed. */
  hits: readonly TitleHit[];
  /**
   * Where a note named as typed would be made, or `null` if one is there
   * already, or nothing is typed.
   */
  newNote: NotePath | null;
  /** The chosen row: a hit, or past the hits, the new note. */
  selected: number;
  select(index: number): void;
  /** Opens a hit, in the active tab or, with `newTab`, in a new one. */
  choose(hit: TitleHit, newTab: boolean): void;
  /** Makes the note `newNote` and opens it. */
  create(newTab: boolean): void;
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
  const [query, setQueryState] = useState("");
  const [answer, setAnswer] = useState<{
    query: string;
    hits: readonly TitleHit[];
  }>({ query: "", hits: [] });
  const [selected, select] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { open, path: current } = useWorkspace();
  const { recentVaults } = useAppSettings();
  const remembered = recentVaults.find(
    (v) => v.path === vault.root,
  )?.recentNotes;
  // The note shown now is not one to switch to.
  const recent = useMemo(
    () => (remembered ?? []).filter((note) => note !== current),
    [remembered, current],
  );

  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    setError(null);
    select(0);
  }, []);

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

  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    vault.search.titles(query, { recent }).then(
      (hits) => {
        if (current) setAnswer({ query, hits });
      },
      // Without the tree there is nothing to match; creating still works.
      () => {
        if (current) setAnswer({ query, hits: [] });
      },
    );
    return () => {
      current = false;
    };
  }, [vault, isOpen, query, recent]);

  // Where a note by a name alone goes, for the note shown now: read as
  // the switcher opens, as the setting may have changed meanwhile.
  const [placed, setPlaced] = useState<{
    current: NotePath | null;
    folder: string;
  } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let stale = false;
    vault.notes.newNoteFolder(current).then(
      (folder) => !stale && setPlaced({ current, folder }),
      () => !stale && setPlaced({ current, folder: "" }),
    );
    return () => {
      stale = true;
    };
  }, [vault, isOpen, current]);
  const folder = placed?.current === current ? placed.folder : null;

  // Until the hits for this query come, nothing is offered: neither the
  // hits of an older one, nor a new note where one may be already.
  const pending = answer.query !== query || folder === null;
  const hits = answer.query === query ? answer.hits : [];
  const typed = newNotePath(query);
  const path =
    typed === null || folder === null ? null : placeNewNote(typed, folder);
  const exists =
    path !== null &&
    hits.some((hit) => hit.path.toLowerCase() === path.toLowerCase());
  const newNote = pending || exists ? null : path;

  const choose = useCallback(
    (hit: TitleHit, newTab: boolean) => {
      open(hit.path, { target: newTab ? "newTab" : "here" });
      close();
    },
    [open, close],
  );

  const create = useCallback(
    (newTab: boolean) => {
      if (newNote === null) return;
      vault.notes.create(newNote).then(
        (at) => {
          open(newNote, { target: newTab ? "newTab" : "here", at });
          close();
        },
        (reason: unknown) => setError(errorText(reason)),
      );
    },
    [vault, newNote, open, close],
  );

  return {
    isOpen,
    close,
    query,
    setQuery,
    hits,
    newNote,
    selected,
    select,
    choose,
    create,
    error,
  };
}
