import type { NotePath, Vault } from "@carbon/core";
import type { EditorView } from "@codemirror/view";
import { useCallback, useMemo, useState } from "react";
import { useCommands, type Command } from "../commands/commands";
import { sessionFor } from "../editor/note-session";
import { treeControls } from "../file-tree/tree-controls";
import { inScope } from "../file-tree/tree-rows";
import { errorText } from "../i18n/error-text";
import { useT } from "../i18n/i18n";
import { log } from "../log/log";
import { deleteToPreference } from "../trash/delete-to";
import { useWorkspace } from "../workspace/workspace";
import { selectedPart } from "./selected-part";
import { pickNote, type PickedNote } from "./use-note-picker";

export interface NoteComposer {
  /** Asks for a note and moves the selected text to it. */
  extract(): void;
  /** Asks for a note and merges this one into it. */
  merge(): void;
  /** Why the last try failed, for the user; `null` if it did not. */
  error: string | null;
  dismissError(): void;
}

/**
 * Taking the open note apart and putting it together with another, from
 * its menus and the command palette (`vault.composer`):
 *
 * - "Extract selection": the selected text goes to a new note or to the
 *   end of one that is there, and a link to it takes its place. Not in a
 *   note opened to read.
 * - "Merge with another note": the note goes to the end of the one picked,
 *   the links to it with it, and then to the trash; the other opens where
 *   its text starts.
 */
export function useNoteComposer(
  vault: Vault,
  path: NotePath,
  view: () => EditorView | null,
  active: boolean,
  readOnly: boolean,
): NoteComposer {
  const t = useT();
  const { flush, open, removed } = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  const dismissError = useCallback(() => setError(null), []);

  const extract = useCallback(() => {
    setError(null);
    const editor = view();
    const part = editor && selectedPart(editor.state);
    if (part === null) {
      setError(t("composer.nothingSelected"));
      return;
    }
    const run = async ({ path: target, create }: PickedNote) => {
      // The other note may be open with edits not written yet.
      await flush();
      const link = await vault.composer.extract(path, part.text, target, {
        create,
      });
      const now = view();
      // Changed meanwhile, as by another program: the text stays here too.
      if (now?.state.sliceDoc(part.from, part.to) !== part.text) return;
      now.dispatch({
        changes: { from: part.linkFrom, to: part.to, insert: link },
        selection: { anchor: part.linkFrom + link.length },
        scrollIntoView: true,
        userEvent: "input",
      });
      now.focus();
    };
    pickNote({
      kind: "extract",
      source: path,
      pick: (note) => {
        run(note).catch((reason: unknown) =>
          setError(t("composer.extractFailed", { reason: errorText(reason) })),
        );
      },
    });
  }, [vault, path, view, flush, t]);

  const merge = useCallback(() => {
    setError(null);
    const run = async (into: NotePath) => {
      await flush();
      const state = sessionFor(vault, path).getState();
      // In a conflict or not written: the edits would go with the note.
      if (state.status === "ready" && state.save.status !== "saved") {
        setError(t("composer.unsaved"));
        return;
      }
      const { at, links, trashId } = await vault.composer.merge(path, into, {
        permanent: false,
        system: deleteToPreference.get() === "system",
      });
      if (links.failed.length > 0) {
        log.warn(`Links not rewritten in ${links.failed.length} notes`);
      }
      open(into, { at });
      removed(path);
      if (trashId === null) return;
      treeControls
        .actions(inScope(path, "drafts") ? "drafts" : "vault")
        ?.remember({
          kind: "delete",
          path,
          id: trashId,
          folder: false,
          fromNote: true,
        });
    };
    pickNote({
      kind: "merge",
      source: path,
      pick: (note) => {
        run(note.path).catch((reason: unknown) =>
          setError(t("composer.mergeFailed", { reason: errorText(reason) })),
        );
      },
    });
  }, [vault, path, flush, open, removed, t]);

  useCommands(
    useMemo((): Command[] => {
      if (!active) return [];
      const mergeCommand = {
        id: "composer.merge",
        title: t("composer.merge"),
        run: merge,
      };
      return readOnly
        ? [mergeCommand]
        : [
            {
              id: "composer.extract",
              title: t("composer.extract"),
              run: extract,
            },
            mergeCommand,
          ];
    }, [active, readOnly, t, extract, merge]),
  );

  return { extract, merge, error, dismissError };
}
