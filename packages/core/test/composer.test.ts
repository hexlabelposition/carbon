import { describe, expect, test } from "bun:test";
import { Vault } from "../src/index";
import { createMemoryPlatform } from "./fakes";

async function openVault(files: Record<string, string>) {
  const platform = createMemoryPlatform(
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [`/v/${path}`, text]),
    ),
  );
  await platform.fs.mkdir("/v");
  const vault = await Vault.open("/v", platform, { changeDelayMs: 5 });
  await vault.indexed();
  const read = (path: string) => vault.notes.read(path);
  return { vault, read };
}

describe("composer.extract", () => {
  test("to a new note, with nothing but the text", async () => {
    const { vault, read } = await openVault({ "A.md": "" });
    vault.notes.setNewNoteText(() => "start");
    const link = await vault.composer.extract(
      "A.md",
      "\n\n## Part\n\ntext\n\n",
      "b/New.md",
      { create: true },
    );
    expect(link).toBe("[[New]]");
    expect(await read("b/New.md")).toBe("## Part\n\ntext\n");
    vault.close();
  });

  test("the link has the path where the name finds another note", async () => {
    const { vault } = await openVault({ "A.md": "", "New.md": "" });
    expect(
      await vault.composer.extract("A.md", "x", "b/New.md", { create: true }),
    ).toBe("[[b/New]]");
    vault.close();
  });

  test("a taken path rejects, the note there as it was", async () => {
    const { vault, read } = await openVault({ "A.md": "", "B.md": "old" });
    await expect(
      vault.composer.extract("A.md", "x", "B.md", { create: true }),
    ).rejects.toThrow();
    expect(await read("B.md")).toBe("old");
    vault.close();
  });

  test("to the end of a note, telling its editor", async () => {
    const { vault, read } = await openVault({
      "A.md": "",
      "B.md": "old\n\n\n",
    });
    const rewritten: string[] = [];
    vault.on("rewritten", ({ path }) => rewritten.push(path));
    await vault.composer.extract("A.md", "x\ny", "B.md", { create: false });
    expect(await read("B.md")).toBe("old\n\nx\ny\n");
    expect(rewritten).toEqual(["B.md"]);
    vault.close();
  });

  test("the indent its lines share goes, the rest stays", async () => {
    const { vault, read } = await openVault({ "A.md": "" });
    await vault.composer.extract("A.md", "\n  - a\n\n    - b\n", "N.md", {
      create: true,
    });
    expect(await read("N.md")).toBe("- a\n\n  - b\n");
    vault.close();
  });

  test("lines between two rules do not become properties", async () => {
    const { vault, read } = await openVault({ "A.md": "" });
    await vault.composer.extract("A.md", "---\na: b\n---", "N.md", {
      create: true,
    });
    expect(await read("N.md")).toBe("\n---\na: b\n---\n");
    vault.close();
  });

  test("Markdown links are relative to the new folder", async () => {
    const { vault, read } = await openVault({ "a/A.md": "", "a/B.md": "" });
    await vault.composer.extract("a/A.md", "[x](B.md#H) [[B]]", "c/N.md", {
      create: true,
    });
    expect(await read("c/N.md")).toBe("[x](../a/B.md#H) [[B]]\n");
    vault.close();
  });
});

describe("composer.merge", () => {
  test("the text at the end, the links moved, the note in the trash", async () => {
    const { vault, read } = await openVault({
      "a/From.md": "# From\n\n[x](Near.md) [[From#H]] [[Into]]\n",
      "a/Near.md": "",
      "Into.md": "# Into\n\n[[From]]\n",
      "src.md": "[[From|text]] [y](a/From.md#H) [[Into]]",
    });
    const done = await vault.composer.merge("a/From.md", "Into.md");
    const text = await read("Into.md");
    expect(text).toBe(
      "# Into\n\n[[Into]]\n\n# From\n\n[x](a/Near.md) [[Into#H]] [[Into]]\n",
    );
    expect(text.slice(done.at)).toStartWith("# From");
    expect(await read("src.md")).toBe("[[Into|text]] [y](Into.md#H) [[Into]]");
    expect(done.links).toEqual({ updated: ["src.md"], failed: [] });
    await expect(read("a/From.md")).rejects.toThrow();
    expect((await vault.trash.list()).map((item) => item.id)).toEqual([
      done.trashId!,
    ]);
    vault.close();
  });

  test("properties are merged, those of the other kept", async () => {
    const { vault, read } = await openVault({
      "From.md": "---\ntags: [b, c]\nstate: new\nby: me\n---\nfrom\n",
      "Into.md": "---\ntags: [a, b]\nstate: old\n---\ninto\n",
    });
    const { at } = await vault.composer.merge("From.md", "Into.md");
    const text = await read("Into.md");
    expect(text).toContain("state: old");
    expect(text).toContain("by: me");
    expect(text).not.toContain("state: new");
    expect(text.replace(/\s+/g, " ")).toMatch(/a\b.*b\b.*c\b/);
    expect(text).toEndWith("---\ninto\n\nfrom\n");
    expect(text.slice(at)).toBe("from\n");
    vault.close();
  });

  test("into an empty note, the whole of it with its properties", async () => {
    const { vault, read } = await openVault({
      "From.md": "---\na: 1\n---\nfrom\n",
      "Into.md": "",
    });
    await vault.composer.merge("From.md", "Into.md");
    expect(await read("Into.md")).toBe("---\na: 1\n---\nfrom\n");
    vault.close();
  });

  test("a {{cursor}} written in a note stays", async () => {
    const { vault, read } = await openVault({
      "From.md": "a {{cursor}}",
      "Into.md": "b",
    });
    await vault.composer.merge("From.md", "Into.md");
    expect(await read("Into.md")).toBe("b\n\na {{cursor}}\n");
    vault.close();
  });

  test("into itself or a missing note: nothing changes", async () => {
    const { vault, read } = await openVault({ "From.md": "from" });
    await expect(vault.composer.merge("From.md", "From.md")).rejects.toThrow();
    await expect(vault.composer.merge("From.md", "No.md")).rejects.toThrow();
    expect(await read("From.md")).toBe("from");
    vault.close();
  });
});
