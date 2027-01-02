import { useT } from "../i18n/i18n";
import { NoteListDialog } from "../switcher/NoteListDialog";
import type { NotePicker as Picker } from "./use-note-picker";

/**
 * The list to pick the note a selection goes to, or the one the note is
 * merged into, in the look of the quick switcher. Only a selection can go
 * to a new note.
 */
export function NotePicker({ picker }: { picker: Picker }) {
  const t = useT();
  const { kind, search, close, pick } = picker;
  const extract = kind === "extract";
  const label = t(extract ? "composer.extractTo" : "composer.mergeInto");
  return (
    <NoteListDialog
      search={extract ? search : { ...search, newNote: null }}
      label={label}
      placeholder={label}
      hint={t(extract ? "composer.extract.hint" : "composer.merge.hint")}
      onClose={close}
      onChoose={(hit) => pick({ path: hit.path, create: false })}
      onCreate={(path) => pick({ path, create: true })}
    />
  );
}
