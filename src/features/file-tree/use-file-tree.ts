import { DRAFTS_FOLDER, type TreeNode, type Vault } from "@carbon/core";
import { useTreeListing } from "./use-tree-listing";
import { useTreeHistory, type Undoable } from "./tree-history";
import { useMemo, useState } from "react";
import { opensInTab } from "../media/media-file";
import { deleteToPreference } from "../trash/delete-to";
import {
  findNode,
  isWithin,
  joinPath,
  parentOf,
  rebase,
} from "../../lib/paths";
import { t } from "../i18n/i18n";
import { useWorkspace } from "../workspace/workspace";
import { errorText } from "../i18n/error-text";
import {
  TreeEdit,
  TreeRow,
  TreeScope,
  flatten,
  foldersOf,
  freeName,
  inScope,
  scopeRoot,
  withMd,
  withParents,
} from "./tree-rows";

export interface FileTree {
  /** True until the vault has been listed for the first time. */
  loading: boolean;
  rows: readonly TreeRow[];
  /** The row the keyboard and the toolbar act on. */
  selected: string | null;
  /** Position of the selected row in `rows`, or -1. */
  selectedIndex: number;
  /** The note that is open in the workspace. */
  activePath: string | null;
  edit: TreeEdit | null;
  /**
   * The rows picked together with Shift, the selected one among them, in
   * the order shown; empty when only the selected row is.
   */
  picked: ReadonlySet<string>;
  /** What the actions act on: the picked rows, or the selected one. */
  selection: readonly string[];
  /** Whether the entry is marked to be moved by "cut", then "paste". */
  isCut(path: string): boolean;
  /** Whether "paste" would do something in the folder of the selection. */
  canPaste: boolean;
  /** Whether the selection is in a folder and could go to the root. */
  canMoveToRoot: boolean;
  /** The root of the tree: "" for the vault, the drafts folder for drafts. */
  root: string;
  /** The last thing that went wrong, in words for the user. */
  error: string | null;
  /** Set when moving to the trash failed: the user may delete for good. */
  trashFailure: { path: string; message: string } | null;

  isExpanded(path: string): boolean;
  /** Whether the tree has a folder that could be opened. */
  hasFolders: boolean;
  /** Whether a folder of the tree is open. */
  anyExpanded: boolean;
  /** Opens every folder of the tree (`true`), or closes them all. */
  setAllExpanded(open: boolean): void;
  /** Selects `path`; `null` selects nothing, so new things go to the root. */
  select(path: string | null): void;
  /**
   * Shift+click: picks the rows shown from the last one selected without
   * Shift to `path`, and selects `path`.
   */
  selectTo(path: string): void;
  /**
   * A click or Enter: opens a note, opens or closes a folder. With
   * `newTab` the note gets a tab of its own.
   */
  activate(node: TreeNode, newTab?: boolean): void;
  /**
   * Opens a note or an image in a new tab, or in a new pane of the tab
   * shown, at the right or below, from the menu of the row.
   */
  openAt(node: TreeNode, target: "newTab" | "splitRight" | "splitDown"): void;
  /**
   * Moves the selection up (-1) or down (1) the visible rows; with
   * `extend`, as Shift and an arrow, picks the rows on the way.
   */
  step(delta: number, extend?: boolean): void;
  /** Arrow right: opens the folder, or goes to its first child. */
  expandOrEnter(): void;
  /** Arrow left: closes the folder, or goes to the parent folder. */
  collapseOrLeave(): void;

  /**
   * Starts typing a name for a new item next to the selection, or in
   * `parent` (relative to the vault root), which is made if it is not
   * there yet.
   */
  startNew(what: "note" | "folder", parent?: string): void;
  startRename(): void;
  commitEdit(text: string): void;
  cancelEdit(): void;

  /** Moves the selection to the trash the settings choose. */
  remove(): void;
  /** After a failed `remove`: deletes that entry for good. */
  removeForGood(): void;
  dismiss(): void;

  /**
   * Whether `paths` can be moved into `folder` ("" is the vault root):
   * one of them at least is somewhere else, and none holds it.
   */
  canMove(paths: readonly string[], folder: string): boolean;
  move(paths: readonly string[], folder: string): void;
  cutSelected(): void;
  /** Marks the selection to be copied by "paste". */
  copySelected(): void;
  /**
   * Moves the cut entry, or copies the copied one, into the folder of the
   * selection. A copy whose name is taken there gets a number: "Note 1".
   */
  paste(): void;
  /** Moves the selection to the root of the tree. */
  moveToRoot(): void;
  /**
   * Moves the selection to the other tree: a note of the vault to the
   * drafts, a draft to the vault root.
   */
  moveAcross(): void;
  /** Forgets what was cut or copied, and the rows picked with Shift. */
  cancelCut(): void;
  /** Whether there is a change for `undo` to take back. */
  canUndo: boolean;
  /**
   * Takes back the last move, rename, copy or deletion made in the tree:
   * moves the entry back, moves the copy to the trash, or restores what was
   * deleted from there. Not from the trash of the system, nor what was
   * deleted for good.
   */
  undo(): void;
  /**
   * `undo`, if it brings back a note deleted from its own menu. Otherwise
   * does nothing and gives `false`.
   */
  undoNoteDeletion(): boolean;
  /** Keeps a change made outside the tree, for `undo` to take back. */
  remember(change: Undoable): void;
  /** Whether there is a change taken back for `redo` to make again. */
  canRedo: boolean;
  /** Makes again the last change `undo` took back. */
  redo(): void;
}

/** Everything the file tree does; the component only shows it. */
export function useFileTree(
  vault: Vault,
  scope: TreeScope = "vault",
): FileTree {
  const active = useWorkspace();
  const root = scopeRoot(scope);
  const [error, setError] = useState<string | null>(null);
  /** The tree in the order picked, as it is shown; `null` until listed. */
  const tree = useTreeListing(vault, scope, setError);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(active.path);
  /** The rows picked with Shift (`picked` of `FileTree`). */
  const [picked, setPicked] = useState<readonly string[]>([]);
  /** Where a Shift+click picks from: the row selected without Shift. */
  const [anchor, setAnchor] = useState<string | null>(active.path);
  const [edit, setEdit] = useState<TreeEdit | null>(null);
  /** What "cut" or "copy" marked, for "paste". */
  const [clipboard, setClipboard] = useState<{
    paths: readonly string[];
    mode: "cut" | "copy";
  } | null>(null);
  const [trashFailure, setTrashFailure] =
    useState<FileTree["trashFailure"]>(null);
  const history = useTreeHistory();
  const { remember } = history;
  /** The node at `path`, which is relative to the vault root. */
  const find = (path: string): TreeNode | undefined =>
    tree === null || !isWithin(path, root) || path === root
      ? undefined
      : findNode(tree, root === "" ? path : path.slice(root.length + 1));

  /**
   * The open note as the tree shows it: once the listing has it. A note
   * renamed elsewhere, as from its title, is open under its new path a
   * moment before the tree is listed again; until then its old row stays
   * marked, so the mark does not blink off and on. Worked out while
   * rendering, from the last one (React's way to adjust state to props).
   */
  const [shownActive, setShownActive] = useState(active.path);
  const nextActive =
    active.path === null || !inScope(active.path, scope)
      ? null
      : tree === null || find(active.path) !== undefined
        ? active.path
        : shownActive;
  if (nextActive !== shownActive) setShownActive(nextActive);

  // Show the open note: its folders are opened and it becomes the selection.
  // Done when another note is shown, not when the user closes a folder.
  const [followed, setFollowed] = useState<string | null>(null);
  if (nextActive !== null && nextActive !== followed) {
    setFollowed(nextActive);
    setSelected(nextActive);
    setPicked([]);
    setAnchor(nextActive);
    setExpanded((current) => withParents(current, nextActive, root));
  }

  const rows = useMemo(
    () => flatten(tree ?? [], expanded, edit, scopeRoot(scope)),
    [tree, expanded, edit, scope],
  );
  /** Every folder of the tree, at any depth. */
  const folders = useMemo(() => foldersOf(tree ?? []), [tree]);
  const selectedIndex = rows.findIndex(
    (row) => row.kind === "node" && row.node.path === selected,
  );
  const selectedNode = selected === null ? undefined : find(selected);
  const selection: readonly string[] =
    picked.length > 0 ? picked : selected === null ? [] : [selected];

  /**
   * The nodes of `paths` that are not inside another of them: a folder
   * moved, copied or deleted takes what is in it along.
   */
  function topNodes(paths: readonly string[]): TreeNode[] {
    return paths
      .filter((path) => !paths.some((p) => p !== path && isWithin(path, p)))
      .flatMap((path) => find(path) ?? []);
  }

  /** Selects `path` alone, and picks from it with Shift from now on. */
  function selectOnly(path: string | null) {
    setSelected(path);
    setPicked([]);
    setAnchor(path);
  }

  /** Picks the rows shown from the anchor to `path`, and selects `path`. */
  function selectTo(path: string) {
    const shown = rows.flatMap((row) =>
      row.kind === "node" ? [row.node.path] : [],
    );
    const to = shown.indexOf(path);
    if (to === -1) return;
    let from = anchor === null ? -1 : shown.indexOf(anchor);
    if (from === -1) {
      // The anchor is hidden or gone: from the selected row, or this one.
      from = selected === null ? -1 : shown.indexOf(selected);
      if (from === -1) from = to;
      setAnchor(shown[from]);
    }
    const range = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
    setSelected(path);
    setPicked(range.length > 1 ? range : []);
  }

  /** The folder new and pasted things go to: where the selection is. */
  const targetFolder =
    selectedNode === undefined
      ? root
      : selectedNode.kind === "folder"
        ? selectedNode.path
        : parentOf(selectedNode.path);

  const expand = (path: string) =>
    setExpanded((current) => new Set(current).add(path));
  const collapse = (path: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      next.delete(path);
      return next;
    });

  /** Runs a change to the vault and reports a failure. */
  async function run(action: () => Promise<void>) {
    setError(null);
    setTrashFailure(null);
    try {
      // The open note may have edits that are not written yet; they must
      // reach its file before the file is moved, renamed or deleted.
      await active.flush();
      await action();
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  /** Keeps everything that points at `from` pointing at it after a move. */
  function follow(from: string, to: string) {
    const moved = (path: string) =>
      isWithin(path, from) ? rebase(path, from, to) : path;
    setExpanded((current) => new Set([...current].map(moved)));
    setSelected((current) => (current === null ? null : moved(current)));
    setPicked((current) => current.map(moved));
    setAnchor((current) => (current === null ? null : moved(current)));
    // A cut entry has been moved; a copied one is still to be copied.
    setClipboard((current) =>
      current === null
        ? null
        : current.mode === "cut"
          ? current.paths.some((path) => isWithin(path, from))
            ? null
            : current
          : { ...current, paths: current.paths.map(moved) },
    );
    active.moved(from, to);
  }

  function forget(path: string) {
    setExpanded(
      (current) => new Set([...current].filter((p) => !isWithin(p, path))),
    );
    setSelected((current) =>
      current !== null && isWithin(current, path) ? null : current,
    );
    setPicked((current) => current.filter((p) => !isWithin(p, path)));
    setClipboard((current) => {
      if (current === null) return null;
      const paths = current.paths.filter((p) => !isWithin(p, path));
      return paths.length === 0 ? null : { ...current, paths };
    });
    active.removed(path);
  }

  async function rename(node: TreeNode, to: string): Promise<void> {
    // The links the rename rewrote, or could not, are not shown yet.
    await (node.kind === "folder"
      ? vault.folders.rename(node.path, to)
      : vault.notes.rename(node.path, to));
  }

  function removeNode(
    node: TreeNode,
    permanent: boolean,
  ): Promise<string | null> {
    const options = { permanent, system: isSystem() };
    return node.kind === "folder"
      ? vault.folders.remove(node.path, options)
      : vault.notes.remove(node.path, options);
  }

  const canMoveOne = (path: string, folder: string) =>
    parentOf(path) !== folder && !isWithin(folder, path);

  const canMove = (paths: readonly string[], folder: string) =>
    paths.some((path) => parentOf(path) !== folder) &&
    paths.every((path) => !isWithin(folder, path));

  /** One change for "undo", or the ones made together as a batch. */
  function rememberAll(done: Undoable[]) {
    if (done.length > 0) {
      remember(done.length === 1 ? done[0] : { kind: "batch", changes: done });
    }
  }

  /**
   * Moves `paths` into `folder`, one by one: those in it already stay. A
   * failure stops the rest; the ones moved before it are taken back by
   * "undo" together.
   */
  function move(paths: readonly string[], folder: string) {
    if (!canMove(paths, folder)) return;
    const nodes = topNodes(paths).filter((node) =>
      canMoveOne(node.path, folder),
    );
    if (nodes.length === 0) return;
    void run(async () => {
      const done: Undoable[] = [];
      try {
        for (const node of nodes) {
          const to = joinPath(folder, node.name);
          await rename(node, to);
          follow(node.path, to);
          done.push({
            kind: "move",
            from: node.path,
            to,
            folder: node.kind === "folder",
          });
        }
      } finally {
        rememberAll(done);
      }
      if (folder !== root && inScope(folder, scope)) expand(folder);
    });
  }

  /** Copies `paths` into `folder`, each under a free name. */
  function copy(paths: readonly string[], folder: string) {
    if (tree === null) return;
    if (paths.some((path) => isWithin(folder, path))) {
      setError(t("tree.copyIntoItself"));
      return;
    }
    const nodes = topNodes(paths);
    if (nodes.length === 0) return;
    const parent = find(folder);
    const siblings: readonly TreeNode[] =
      folder === root ? tree : parent?.kind === "folder" ? parent.children : [];
    const taken = new Set(siblings.map((n) => n.name.toLowerCase()));
    void run(async () => {
      const done: Undoable[] = [];
      const made: string[] = [];
      try {
        for (const node of nodes) {
          const name = freeName(node, taken);
          taken.add(name.toLowerCase());
          const to = joinPath(folder, name);
          await (node.kind === "folder"
            ? vault.folders.copy(node.path, to)
            : vault.notes.copy(node.path, to));
          done.push({
            kind: "copy",
            source: node.path,
            path: to,
            folder: node.kind === "folder",
          });
          made.push(to);
        }
      } finally {
        rememberAll(done);
        if (made.length > 0) {
          setSelected(made.at(-1)!);
          setPicked(made.length > 1 ? made : []);
          setAnchor(made[0]);
        }
      }
      if (folder !== root) expand(folder);
    });
  }

  const canPaste =
    clipboard !== null &&
    (clipboard.mode === "cut"
      ? canMove(clipboard.paths, targetFolder)
      : !clipboard.paths.some((path) => isWithin(targetFolder, path)));

  function commitEdit(text: string) {
    const current = edit;
    const name = text.trim();
    setEdit(null);
    if (current === null || name === "") return;
    if (/[\\/]/.test(name)) {
      setError(t("tree.badName"));
      return;
    }

    if (current.kind === "new") {
      const isNote = current.what === "note";
      const path = joinPath(current.parent, isNote ? withMd(name) : name);
      void run(async () => {
        const at = isNote ? await vault.notes.create(path) : undefined;
        if (!isNote) await vault.folders.create(path);
        selectOnly(path);
        if (isNote) active.open(path, { at });
      });
      return;
    }

    const node = find(current.path);
    if (node === undefined) return;
    const to = joinPath(
      parentOf(node.path),
      node.kind === "note" ? withMd(name) : name,
    );
    if (to === node.path) return;
    void run(async () => {
      await rename(node, to);
      follow(node.path, to);
      remember({
        kind: "move",
        from: node.path,
        to,
        folder: node.kind === "folder",
      });
    });
  }

  /**
   * Does `change` again (`forward`) or takes it back. Resolves with the
   * change to reverse next: what is deleted again has another id in the
   * trash. `null` if it cannot be reversed.
   */
  async function apply(
    change: Undoable,
    forward: boolean,
  ): Promise<Undoable | null> {
    if (change.kind === "batch") {
      // Taken back in the other order: the last made, the first undone.
      const changes = forward ? change.changes : [...change.changes].reverse();
      const done: Undoable[] = [];
      for (const each of changes) {
        const made = await apply(each, forward);
        if (made !== null) done.push(made);
      }
      if (!forward) done.reverse();
      return done.length === 0 ? null : { kind: "batch", changes: done };
    } else if (change.kind === "delete") {
      if (!forward) {
        // Its place may be taken by now: then it has another name.
        const path = await vault.trash.restore(change.id);
        selectOnly(path);
        setExpanded((current) => withParents(current, path, root));
        // It was open as it was deleted. In a tab of its own, so it takes
        // the place of no other note.
        if (change.fromNote) active.open(path, { target: "newTab" });
        return { ...change, path };
      }
      const options = { system: isSystem() };
      const id = await (change.folder
        ? vault.folders.remove(change.path, options)
        : vault.notes.remove(change.path, options));
      forget(change.path);
      return id === null ? null : { ...change, id };
    } else if (change.kind === "move") {
      const [from, to] = forward
        ? [change.from, change.to]
        : [change.to, change.from];
      await (change.folder
        ? vault.folders.rename(from, to)
        : vault.notes.rename(from, to));
      follow(from, to);
      if (parentOf(to) !== "") expand(parentOf(to));
    } else if (forward) {
      await (change.folder
        ? vault.folders.copy(change.source, change.path)
        : vault.notes.copy(change.source, change.path));
      selectOnly(change.path);
      if (parentOf(change.path) !== "") expand(parentOf(change.path));
    } else {
      // To the trash, not for good: the copy can still be got back.
      const options = { system: isSystem() };
      await (change.folder
        ? vault.folders.remove(change.path, options)
        : vault.notes.remove(change.path, options));
      forget(change.path);
    }
    return change;
  }

  /** Takes back the last change ("undo"), or does again the last taken back. */
  function step(direction: "undo" | "redo") {
    const change = history.take(direction);
    if (change === null) return;
    // Taken off first (`takeLast`); the failure is told as any other.
    void run(async () => {
      const made = await apply(change, direction === "redo");
      if (made !== null) history.done(direction, made);
    });
  }

  return {
    loading: tree === null,
    rows,
    selected,
    selectedIndex,
    activePath: shownActive,
    edit,
    picked: new Set(picked),
    selection,
    isCut: (path) =>
      clipboard?.mode === "cut" && clipboard.paths.includes(path),
    canPaste,
    canMoveToRoot: selection.some((path) => parentOf(path) !== root),
    root,
    error,
    trashFailure,

    isExpanded: (path) => expanded.has(path),
    hasFolders: folders.length > 0,
    // Not `expanded.size`: it may still hold a folder that is gone.
    anyExpanded: folders.some((path) => expanded.has(path)),
    setAllExpanded(open) {
      setExpanded(open ? new Set(folders) : new Set());
    },
    select: selectOnly,
    selectTo,
    activate(node, newTab = false) {
      selectOnly(node.path);
      // A note opens in the editor, a file the app shows in a view of its
      // own.
      if (node.kind === "note" || opensInTab(node.path)) {
        active.open(node.path, { target: newTab ? "newTab" : "here" });
      } else if (node.kind === "folder") {
        if (expanded.has(node.path)) collapse(node.path);
        else expand(node.path);
      }
    },
    openAt(node, target) {
      selectOnly(node.path);
      active.open(node.path, { target });
    },
    step(delta, extend = false) {
      const nodes = rows.filter((row) => row.kind === "node");
      if (nodes.length === 0) return;
      const index = nodes.findIndex((row) => row.node.path === selected);
      const next =
        index === -1
          ? delta > 0
            ? 0
            : nodes.length - 1
          : Math.min(nodes.length - 1, Math.max(0, index + delta));
      if (extend) selectTo(nodes[next].node.path);
      else selectOnly(nodes[next].node.path);
    },
    expandOrEnter() {
      if (selectedNode?.kind !== "folder") return;
      if (!expanded.has(selectedNode.path)) expand(selectedNode.path);
      else if (selectedNode.children.length > 0) {
        selectOnly(selectedNode.children[0].path);
      }
    },
    collapseOrLeave() {
      if (selectedNode === undefined) return;
      if (selectedNode.kind === "folder" && expanded.has(selectedNode.path)) {
        collapse(selectedNode.path);
      } else if (parentOf(selectedNode.path) !== root) {
        selectOnly(parentOf(selectedNode.path));
      }
    },

    startNew(what, parent) {
      if (parent === undefined || parent === targetFolder) {
        if (targetFolder !== root) expand(targetFolder);
        setEdit({ kind: "new", what, parent: targetFolder });
        return;
      }
      // Open down to it, so the field shows in its place.
      setExpanded((current) => {
        const next = new Set(current);
        for (let at = parent; at !== root && at !== ""; at = parentOf(at)) {
          next.add(at);
        }
        return next;
      });
      const begin = () => setEdit({ kind: "new", what, parent });
      if (parent === root || find(parent) !== undefined) {
        begin();
        return;
      }
      vault.folders
        .create(parent)
        .then(begin, (reason: unknown) => setError(errorText(reason)));
    },
    startRename() {
      // Several rows picked: which one to rename is not clear.
      if (picked.length > 0) return;
      if (selectedNode) setEdit({ kind: "rename", path: selectedNode.path });
    },
    commitEdit,
    cancelEdit: () => setEdit(null),

    remove() {
      const nodes = topNodes(selection);
      if (nodes.length === 0) return;
      void run(async () => {
        // One by one; the first that cannot go to the trash stops the
        // rest, and may be deleted for good instead.
        const done: Undoable[] = [];
        for (const node of nodes) {
          let id: string | null;
          try {
            id = await removeNode(node, false);
          } catch (reason) {
            setTrashFailure({ path: node.path, message: errorText(reason) });
            break;
          }
          forget(node.path);
          if (id === null) continue;
          done.push({
            kind: "delete",
            path: node.path,
            id,
            folder: node.kind === "folder",
          });
        }
        rememberAll(done);
      });
    },
    removeForGood() {
      const node = trashFailure === null ? undefined : find(trashFailure.path);
      if (node === undefined) {
        setTrashFailure(null);
        return;
      }
      void run(async () => {
        await removeNode(node, true);
        forget(node.path);
      });
    },
    dismiss() {
      setError(null);
      setTrashFailure(null);
    },

    canMove,
    move,
    cutSelected() {
      if (selection.length > 0) setClipboard({ paths: selection, mode: "cut" });
    },
    copySelected() {
      if (selection.length > 0) {
        setClipboard({ paths: selection, mode: "copy" });
      }
    },
    paste() {
      if (clipboard === null || !canPaste) return;
      if (clipboard.mode === "cut") move(clipboard.paths, targetFolder);
      else copy(clipboard.paths, targetFolder);
    },
    moveToRoot() {
      move(selection, root);
    },
    moveAcross() {
      move(selection, scope === "drafts" ? "" : DRAFTS_FOLDER);
    },
    cancelCut() {
      setClipboard(null);
      setPicked([]);
    },
    canUndo: history.canUndo,
    undo: () => step("undo"),
    undoNoteDeletion() {
      if (!history.undoesNoteDeletion()) return false;
      step("undo");
      return true;
    },
    remember,
    canRedo: history.canRedo,
    redo: () => step("redo"),
  };
}

/** Whether deleting goes to the system trash, as the settings say. */
function isSystem(): boolean {
  return deleteToPreference.get() === "system";
}
