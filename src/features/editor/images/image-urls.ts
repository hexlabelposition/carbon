import type { NotePath, Vault } from "@carbon/core";
import { imageTypeOf } from "../../image/image-file";

/**
 * The images of a note as object URLs, one per file, loaded once. Shared
 * by whoever shows them: what prepares a note to be shown, then its
 * editor. They are given back to the browser once no one uses them.
 */
export class ImageUrls {
  private readonly urls = new Map<string, Promise<string | null>>();
  private users = 0;

  constructor(private readonly vault: Vault) {}

  /** The URL of the image `target` of the note at `path`, `null` if none. */
  async load(path: NotePath, target: string): Promise<string | null> {
    const file = await this.vault.attachments.find(path, target);
    if (file === null) return null;
    const type = imageTypeOf(file);
    if (type === null) return null;
    let url = this.urls.get(file);
    if (url === undefined) {
      url = this.vault.attachments.read(file).then(
        (bytes) => URL.createObjectURL(new Blob([bytes.slice()], { type })),
        () => null,
      );
      this.urls.set(file, url);
    }
    return url;
  }

  /** Starts using the URLs; returns how to stop. */
  use(): () => void {
    this.users++;
    let using = true;
    return () => {
      if (!using) return;
      using = false;
      this.users--;
      // A moment later: the next user may take them up as this one goes.
      setTimeout(() => {
        if (this.users > 0) return;
        for (const url of this.urls.values()) {
          void url.then(
            (value) => value !== null && URL.revokeObjectURL(value),
          );
        }
        this.urls.clear();
      });
    };
  }
}
