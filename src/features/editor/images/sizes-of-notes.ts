import type { NotePath, Vault } from "@carbon/core";
import type { ImageSizes } from "./image-host";

/**
 * The sizes of the images of each note, kept while the vault is open: a
 * note opened again draws its images at their size at once, and the
 * editor knows the height of those out of sight, so the scroll bar does
 * not grow as they load.
 */
const sizesByVault = new WeakMap<Vault, Map<NotePath, ImageSizes>>();

/** The sizes of the images of the note at `path`. */
export function sizesOf(vault: Vault, path: NotePath): ImageSizes {
  let notes = sizesByVault.get(vault);
  if (notes === undefined) {
    notes = new Map();
    sizesByVault.set(vault, notes);
  }
  let sizes = notes.get(path);
  if (sizes === undefined) {
    sizes = new Map();
    notes.set(path, sizes);
  }
  return sizes;
}

/** Keeps the sizes of the images of a note renamed from `from` to `to`. */
export function moveImageSizes(
  vault: Vault,
  from: NotePath,
  to: NotePath,
): void {
  const sizes = sizesOf(vault, from);
  sizesByVault.get(vault)?.delete(from);
  sizesByVault.get(vault)?.set(to, sizes);
}
