import type { NotePath, Vault } from "@carbon/core";
import { measureImagesOf } from "./images/image-sizes";
import { ImageUrls } from "./images/image-urls";
import { sizesOf } from "./images/sizes-of-notes";
import { sessionFor, type SessionHost } from "./note-session";

/** How long a note waits for the sizes of its images to open, at most. */
export const IMAGES_WAIT = 200;
/** How long it waits for anything, as on a slow drive, at most. */
const LONGEST_WAIT = 1000;

interface Preparing {
  urls: ImageUrls;
  /** The editor of the note can be drawn whole at once. */
  ready: boolean;
  users: number;
}

const byVault = new WeakMap<Vault, Map<NotePath, Preparing>>();

/** Whether the note at `path` is prepared now: see `prepareNote`. */
export function isPrepared(vault: Vault, path: NotePath): boolean {
  return byVault.get(vault)?.get(path)?.ready ?? false;
}

/** The images loaded for the note at `path` while it was prepared. */
export function preparedImages(vault: Vault, path: NotePath): ImageUrls | null {
  return byVault.get(vault)?.get(path)?.urls ?? null;
}

/**
 * Gets the note at `path` ready before its editor is there: its text read,
 * the images at its start loaded and measured. An editor mounted then
 * draws the note whole in its first frame. `onReady` is called once that
 * is so, or it took too long; the note stays prepared until the function
 * returned is called.
 */
export function prepareNote(
  vault: Vault,
  path: NotePath,
  host: SessionHost,
  onReady: () => void,
): () => void {
  let notes = byVault.get(vault);
  if (notes === undefined) {
    notes = new Map();
    byVault.set(vault, notes);
  }
  const open = notes;
  const note = open.get(path) ?? {
    urls: new ImageUrls(vault),
    ready: false,
    users: 0,
  };
  open.set(path, note);
  note.users++;

  let over = false;
  const done = () => {
    if (over || waited.done) return;
    waited.done = true;
    note.ready = true;
    onReady();
  };
  const waited = { done: false };
  const session = sessionFor(vault, path);
  const endSession = session.use(Symbol("prepare"), host);
  const endUrls = note.urls.use();
  const timers = [setTimeout(done, LONGEST_WAIT)];

  let measured = false;
  const check = () => {
    const state = session.getState();
    if (over || measured || state.status === "loading") return;
    measured = true;
    if (state.status === "error") return done();
    timers.push(setTimeout(done, IMAGES_WAIT));
    void measureImagesOf(
      {
        load: (target) => note.urls.load(path, target),
        sizes: sizesOf(vault, path),
      },
      session.text,
    ).then(done);
  };
  const unsubscribe = session.subscribe(check);
  check();

  return () => {
    if (over) return;
    over = true;
    for (const timer of timers) clearTimeout(timer);
    unsubscribe();
    endSession();
    endUrls();
    note.users--;
    if (note.users === 0 && open.get(path) === note) open.delete(path);
  };
}
