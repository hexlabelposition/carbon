import type { NotePath, Vault } from "@carbon/core";
import { useCallback } from "react";
import { openDialog, useDialog } from "../../ui/dialog/open-dialog";
import { useNoteSearch, type NoteSearch } from "../switcher/use-note-search";

/** The note picked: one that is there, or one to make at `path`. */
export interface PickedNote {
  path: NotePath;
  create: boolean;
}

interface PickRequest {
  /** What the note is picked for. */
  kind: "extract" | "merge";
  /** The note it is done to: not one to pick. */
  source: NotePath;
  pick: (note: PickedNote) => void;
}

/** What is done with the note picked: the one asked for last. */
let request: PickRequest | null = null;

/** Opens the list of notes; `pick` is not called if it is just closed. */
export function pickNote(asked: PickRequest): void {
  request = asked;
  openDialog("notePicker");
}

export interface NotePicker {
  isOpen: boolean;
  kind: PickRequest["kind"];
  search: NoteSearch;
  close(): void;
  /** Closes the list, then does with the note what was asked. */
  pick(note: PickedNote): void;
}

/** The list of notes that `pickNote` opens. */
export function useNotePicker(vault: Vault): NotePicker {
  const [isOpen, setOpen] = useDialog("notePicker");
  const asked = isOpen ? request : null;
  const search = useNoteSearch(vault, isOpen, asked?.source);
  const { query, setQuery } = search;
  // Empty each time, whatever closed it.
  if (!isOpen && query !== "") setQuery("");

  const close = useCallback(() => setOpen(false), [setOpen]);
  const pick = useCallback(
    (note: PickedNote) => {
      const run = request?.pick;
      request = null;
      close();
      // After the dialog has given the focus back, so the editor keeps it.
      setTimeout(() => run?.(note), 0);
    },
    [close],
  );

  return { isOpen, kind: asked?.kind ?? "extract", search, close, pick };
}
