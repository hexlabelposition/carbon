/*
 * The images of a note and their sizes: found in its tree, kept per host
 * so a note reopened is laid out at once, and measured ahead of drawing
 * so the text does not jump.
 */
import { syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import { StateEffect, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isWebImage, webImageAddress, webImageAllowed } from "./web-images";
import { ImageHost, ImageSizes, imageHost } from "./image-host";

/**
 * The shape of an image that is not there, as it is drawn: a wide box as
 * wide as the note.
 */
export const MISSING_IMAGE: SeenImage = { url: "", width: 560, height: 315 };

/**
 * An image may now be shown that could not, or the other way round: a web
 * image was allowed, or found once it was loaded. Draw
 * them again.
 */
export const imagesChanged = StateEffect.define<null>();

/** An image that was shown: where it loads from, and its real size. */
export interface SeenImage {
  url: string;
  width: number;
  height: number;
}

/**
 * The images each editor has shown, by their address in the note: an
 * image of the vault loads from a URL of its editor's host.
 */
export const seen = new WeakMap<ImageHost, Map<string, SeenImage>>();

function seenImages(view: EditorView): Map<string, SeenImage> | null {
  const host = view.state.facet(imageHost);
  if (host === null) return null;
  let images = seen.get(host);
  if (images === undefined) {
    images = new Map();
    seen.set(host, images);
  }
  return images;
}

export function seenImage(
  view: EditorView,
  target: string,
): SeenImage | undefined {
  return seenImages(view)?.get(target);
}

/**
 * The sizes of the images each editor has drawn, by their address in the
 * note, `null` for an address that showed none, for a host that keeps
 * none itself (`ImageHost.sizes`). Drawn again, an image takes its size
 * at once, and a missing one its box: the host takes a moment to answer,
 * and the line would shrink to a line of text meanwhile, then grow back.
 */
const ownSizes = new WeakMap<ImageHost, ImageSizes>();

export function imageSizes(view: EditorView): ImageSizes | null {
  const host = view.state.facet(imageHost);
  if (host === null) return null;
  if (host.sizes !== undefined) return host.sizes;
  let sizes = ownSizes.get(host);
  if (sizes === undefined) {
    sizes = new Map();
    ownSizes.set(host, sizes);
  }
  return sizes;
}

/** The addresses each host is finding the size of now. */
const measuring = new WeakMap<ImageHost, Set<string>>();

/**
 * Finds the size of every image of the note not known yet, those out of
 * sight too, which are drawn only once scrolled to: the editor then knows
 * the height of their lines from the start, and the note and its scroll
 * bar settle once, not again at each image that comes into sight.
 */
export function measureImages(view: EditorView): void {
  const host = view.state.facet(imageHost);
  const sizes = imageSizes(view);
  if (host === null || sizes === null) return;
  let pending = measuring.get(host);
  if (pending === undefined) {
    pending = new Set();
    measuring.set(host, pending);
  }
  const { state } = view;
  for (const node of imageNodes(state)) {
    if (node.url === null) continue;
    const target = state.sliceDoc(node.url.from, node.url.to);
    if (sizes.has(target) || pending.has(target)) continue;
    const web = isWebImage(target);
    // A web image is fetched only when the user allows it.
    if (web ? !webImageAllowed(target) : !isLocal(target)) continue;
    pending.add(target);
    void measureImage(host, target).then((found) => {
      pending.delete(target);
      if (found === null) sizes.set(target, null);
      else {
        sizes.set(target, { width: found.width, height: found.height });
        // The image is drawn at once from here, when it comes into sight.
        if (!web) seenImages(view)?.set(target, found);
      }
      redrawSoon(view);
    });
  }
}

/**
 * How much of a note `measureImagesOf` looks at: more than a screen of
 * text, so the images in sight as it opens are among them.
 */
const OPENING_CHARS = 20_000;

/** "![alt](address", for the address: a guess, before the note is parsed. */
const WRITTEN_IMAGE = /!\[[^\]\n]*\]\(\s*(<[^>\n]*>|[^\s)]+)/g;

/**
 * Finds the sizes of the images at the start of `text`, the note about
 * to open, into the host's `sizes`: shown once they are known, the images
 * in sight take their place at once, and nothing below moves as they
 * load. Images from the web are left out unless the user allows them.
 */
export async function measureImagesOf(
  host: Pick<ImageHost, "load" | "sizes">,
  text: string,
): Promise<void> {
  const sizes = host.sizes;
  if (sizes === undefined) return;
  const targets = new Set<string>();
  for (const [, target] of text
    .slice(0, OPENING_CHARS)
    .matchAll(WRITTEN_IMAGE)) {
    if (sizes.has(target)) continue;
    if (isWebImage(target) ? webImageAllowed(target) : isLocal(target)) {
      targets.add(target);
    }
  }
  await Promise.all(
    [...targets].map(async (target) => {
      const found = await measureImage(host, target);
      sizes.set(
        target,
        found === null ? null : { width: found.width, height: found.height },
      );
    }),
  );
}

/** Loads the image at `target` to learn its size; `null` if none. */
async function measureImage(
  host: Pick<ImageHost, "load">,
  target: string,
): Promise<SeenImage | null> {
  const url = isWebImage(target)
    ? webImageAddress(target)
    : await host.load(target).catch(() => null);
  if (url === null) return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.onload = () =>
      resolve(
        image.naturalWidth > 0 && image.naturalHeight > 0
          ? { url, width: image.naturalWidth, height: image.naturalHeight }
          : null,
      );
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** Editors waiting for a frame to draw their images with new sizes. */
const redrawing = new WeakSet<EditorView>();

/**
 * Draws the images of `view` again at the next frame, with the sizes
 * found by then: many found together are one change, not one each.
 */
function redrawSoon(view: EditorView): void {
  if (redrawing.has(view)) return;
  redrawing.add(view);
  requestAnimationFrame(() => {
    redrawing.delete(view);
    // The note may have been closed meanwhile.
    if (!view.dom.isConnected) return;
    view.dispatch({ effects: imagesChanged.of(null) });
  });
}

/** An image of a note, where it is written, and its address. */
interface ImageNode {
  from: number;
  to: number;
  /** The address, `null` for "![alt]()", which has none yet. */
  url: { from: number; to: number } | null;
}

/** The images of each syntax tree: worked out once, not at every move. */
const imagesOfTree = new WeakMap<Tree, ImageNode[]>();

/** Every image of the note that may be drawn, in the order written. */
export function imageNodes(state: EditorState): ImageNode[] {
  const tree = syntaxTree(state);
  let nodes = imagesOfTree.get(tree);
  if (nodes !== undefined) return nodes;
  const found: ImageNode[] = [];
  tree.iterate({
    enter({ name, node }) {
      if (name !== "Image") return;
      const url = node.getChild("URL");
      // "![alt]()" has no address yet; "![alt][ref]" is left as text.
      const written = state.sliceDoc(node.from, node.to);
      if (url === null && !/\]\(\s*\)$/.test(written)) return false;
      found.push({
        from: node.from,
        to: node.to,
        url: url === null ? null : { from: url.from, to: url.to },
      });
      return false;
    },
  });
  nodes = found;
  imagesOfTree.set(tree, nodes);
  return nodes;
}

/** Remembers a loaded image, for the line that stands in for it. */
export function rememberImage(
  view: EditorView,
  target: string,
  image: HTMLImageElement,
) {
  if (image.naturalWidth === 0 || image.naturalHeight === 0) return;
  imageSizes(view)?.set(target, {
    width: image.naturalWidth,
    height: image.naturalHeight,
  });
  seenImages(view)?.set(target, {
    url: image.src,
    width: image.naturalWidth,
    height: image.naturalHeight,
  });
}

/** False for addresses on the web: "https:", "data:", "//host". */
export function isLocal(target: string): boolean {
  return !/^<?([a-z][a-z0-9+.-]*:|\/\/)/i.test(target);
}
