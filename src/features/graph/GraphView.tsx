import type { NotePath, Vault } from "@carbon/core";
import { useCallback } from "react";
import { useT } from "../i18n/i18n";
import { GraphFilterBar } from "./GraphFilterBar";
import { useGraphData } from "./use-graph-data";
import { useGraphFilters } from "./use-graph-filters";
import { GraphCanvas } from "./GraphCanvas";

interface GraphViewProps {
  vault: Vault;
  /** The note of the active pane, drawn apart from the others. */
  current: NotePath | null;
  /**
   * Opens a note: in a new tab with Ctrl or Cmd held, at the offset `at`
   * of its text when given.
   */
  onOpen(path: NotePath, newTab: boolean, at?: number): void;
  onClose(): void;
}

/**
 * The graph of the vault (C-503): every note and the links between them.
 * Escape closes it.
 */
export function GraphView({ vault, current, onOpen, onClose }: GraphViewProps) {
  const t = useT();
  const { filters, change } = useGraphFilters();
  const data = useGraphData(vault, true, filters);
  const filtered =
    filters.tag.trim() !== "" || !filters.orphans || filters.missing;
  // A note that links miss is made when it is clicked, as by a link.
  const open = useCallback(
    (path: NotePath, newTab: boolean) => {
      const node =
        data.status === "ready"
          ? data.graph.nodes.find((n) => n.path === path)
          : undefined;
      if (node?.missing !== true) {
        onOpen(path, newTab);
        return;
      }
      // Where new notes go, as a link to it would make it.
      void vault.notes
        .newNotePath(path, current)
        .catch(() => path)
        .then((placed) =>
          vault.notes.create(placed).then(
            (at) => onOpen(placed, newTab, at),
            // Made meanwhile, by another program or a link: open it all
            // the same.
            () => onOpen(placed, newTab),
          ),
        );
    },
    [data, vault, current, onOpen],
  );
  return (
    <GraphCanvas
      data={data}
      layoutKey={vault.root}
      current={current}
      onOpen={open}
      onClose={onClose}
      label={t("graph.label")}
      emptyText={t(filtered ? "graph.noMatch" : "graph.empty")}
      display={filters}
    >
      <GraphFilterBar vault={vault} filters={filters} onChange={change} />
    </GraphCanvas>
  );
}
