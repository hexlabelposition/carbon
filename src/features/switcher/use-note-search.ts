import {
  placeNewNote,
  type NotePath,
  type TitleHit,
  type Vault,
} from "@carbon/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppSettings } from "../settings/app-settings";
import { useWorkspace } from "../workspace/workspace";
import { newNotePath } from "./new-note-path";

/** Notes looked for by title, as the lists of `NoteListDialog` show them. */
export interface NoteSearch {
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
}

/**
 * Looks for notes by title while `isOpen`: the ones opened last, but the
 * one shown now, until something is typed. A new note goes where new notes
 * go (a setting of the vault), or in the folders typed before its name.
 * `except` is never among the hits.
 */
export function useNoteSearch(
  vault: Vault,
  isOpen: boolean,
  except: NotePath | null = null,
): NoteSearch {
  const [query, setQueryState] = useState("");
  const [answer, setAnswer] = useState<{
    query: string;
    hits: readonly TitleHit[];
  }>({ query: "", hits: [] });
  const [selected, select] = useState(0);
  const { path: current } = useWorkspace();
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
    select(0);
  }, []);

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
  // the list opens, as the setting may have changed meanwhile.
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
  const found = answer.query === query ? answer.hits : [];
  const typed = newNotePath(query);
  const path =
    typed === null || folder === null ? null : placeNewNote(typed, folder);
  const exists =
    path !== null &&
    found.some((hit) => hit.path.toLowerCase() === path.toLowerCase());

  return {
    query,
    setQuery,
    hits: found.filter((hit) => hit.path !== except),
    newNote: pending || exists ? null : path,
    selected,
    select,
  };
}
