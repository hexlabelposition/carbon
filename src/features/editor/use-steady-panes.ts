import type { Vault } from "@carbon/core";
import { useEffect, useReducer, useState } from "react";
import { fileTypeOf } from "../media/media-file";
import { useWorkspace, type PaneInfo } from "../workspace/workspace";
import { noteKey } from "./note-key";
import { isPrepared, prepareNote } from "./prepare-note";

/**
 * The panes to draw for `next`, those of the workspace now: the ones drawn
 * before, until every note that comes is prepared (`prepareNote`), then
 * `next`. So a note takes the place of another, in its pane or as another
 * tab is shown, in one frame, with no empty pane between. With nothing
 * drawn before (`null`), and for files that are no notes, there is no wait.
 * `next` must stay the same object while nothing in it changes.
 */
export function useSteadyPanes<T extends { panes: readonly PaneInfo[] }>(
  vault: Vault,
  next: T | null,
): T | null {
  const { onFlush, removed } = useWorkspace();
  const [drawn, setDrawn] = useState(next);
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  const waiting =
    next === null || drawn === null
      ? []
      : next.panes.filter(
          (pane) =>
            fileTypeOf(pane.path) === null &&
            // Drawn already, also under the name it had before.
            !drawn.panes.some(
              (old) =>
                old.id === pane.id && noteKey(old.path) === noteKey(pane.path),
            ) &&
            !isPrepared(vault, pane.path),
        );
  const steady = waiting.length === 0;
  if (steady && drawn !== next) setDrawn(next);

  // Every note that comes, also those ready already: they stay prepared
  // until the editors are there. Those are mounted as this is cleaned up.
  useEffect(() => {
    if (steady || next === null) return;
    const paths = new Set(next.panes.map((pane) => pane.path));
    const ends = [...paths]
      .filter((path) => fileTypeOf(path) === null)
      .map((path) =>
        prepareNote(
          vault,
          path,
          { close: () => removed(path), onFlush },
          redraw,
        ),
      );
    return () => {
      for (const end of ends) end();
    };
  }, [vault, next, steady, onFlush, removed]);

  return steady ? next : drawn;
}
