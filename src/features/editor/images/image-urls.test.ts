import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Vault } from "@carbon/core";
import { ImageUrls } from "./image-urls";

const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("ImageUrls", () => {
  let reads = 0;
  const vault = {
    attachments: {
      find: async (_note: string, target: string) =>
        target === "none.png" ? null : target,
      read: async () => {
        reads++;
        return new Uint8Array([1]);
      },
    },
  } as unknown as Vault;
  let revoke: ReturnType<typeof spyOn<typeof URL, "revokeObjectURL">>;
  beforeEach(() => {
    reads = 0;
    revoke = spyOn(URL, "revokeObjectURL");
  });
  afterEach(() => revoke.mockRestore());

  test("reads a file once, and only images that are there", async () => {
    const urls = new ImageUrls(vault);
    const url = await urls.load("a.md", "x.png");
    expect(url).toStartWith("blob:");
    expect(await urls.load("a.md", "x.png")).toBe(url);
    expect(reads).toBe(1);
    expect(await urls.load("a.md", "none.png")).toBeNull();
    expect(await urls.load("a.md", "x.txt")).toBeNull();
  });

  test("kept while passed from one user to the next, then let go", async () => {
    const urls = new ImageUrls(vault);
    const first = urls.use();
    await urls.load("a.md", "x.png");
    first();
    const second = urls.use();
    await later();
    expect(revoke).not.toHaveBeenCalled();
    second();
    second();
    await later();
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});
