import type { EditorState } from "@codemirror/state";
import {
  frontmatterEnd,
  textStart,
} from "../editor/live-preview/frontmatter-range";

/** The selected part of a note, to move to another. */
export interface SelectedPart {
  from: number;
  to: number;
  /** The text from `from` to `to`, with the indent of its first line. */
  text: string;
  /** Where the link goes in its place, up to `to`: after that indent. */
  linkFrom: number;
}

/**
 * The selection of the editor without the blanks at its end and what of it
 * is in the properties, which stay with their note. `null` if nothing is
 * left of it.
 */
export function selectedPart(state: EditorState): SelectedPart | null {
  const { main } = state.selection;
  const end = frontmatterEnd(state);
  const from = Math.max(main.from, end === null ? 0 : textStart(state, end));
  if (from >= main.to) return null;
  const text = state.sliceDoc(from, main.to).trimEnd();
  if (text === "") return null;
  return {
    from,
    to: from + text.length,
    text,
    linkFrom: from + text.length - text.trimStart().length,
  };
}
