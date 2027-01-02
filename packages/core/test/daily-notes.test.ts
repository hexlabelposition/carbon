import { describe, expect, test } from "bun:test";
import { contentHash, dailyNotePath, formatDay, Vault } from "../src/index";
import { createMemoryPlatform } from "./fakes";

const DAY = new Date(2026, 11, 3, 15, 30);

async function openVault(files: Record<string, string> = {}) {
  const platform = createMemoryPlatform({
    "/v/Inbox.md": "",
    ...Object.fromEntries(
      Object.entries(files).map(([path, text]) => [`/v/${path}`, text]),
    ),
  });
  const vault = await Vault.open("/v", platform);
  return { vault, fs: platform.fs };
}

describe("formatDay", () => {
  test.each([
    ["YYYY-MM-DD", "2026-12-03"],
    ["DD.MM.YY", "03.12.26"],
    ["D.M.YYYY", "3.12.2026"],
    ["YYYY/MM/YYYY-MM-DD", "2026/12/2026-12-03"],
    ["[Day] YYYY-MM-DD", "Day 2026-12-03"],
    ["[YYYY] DD", "YYYY 03"],
  ])("%p is %p", (format, expected) => {
    expect(formatDay(format, DAY)).toBe(expected);
  });
});

describe("dailyNotePath", () => {
  test("in the folder, named by the format", () => {
    expect(
      dailyNotePath(
        { folder: "Daily/", format: "YYYY-MM-DD", template: "" },
        DAY,
      ),
    ).toBe("Daily/2026-12-03.md");
    expect(
      dailyNotePath({ folder: "/", format: "YYYY-MM-DD", template: "" }, DAY),
    ).toBe("2026-12-03.md");
  });

  test("a format that climbs out of the vault is the default one", () => {
    expect(
      dailyNotePath({ folder: "", format: "../../x", template: "" }, DAY),
    ).toBe("2026-12-03.md");
  });
});

describe("vault.dailyNotes", () => {
  test("the root and YYYY-MM-DD until set", async () => {
    const { vault } = await openVault();
    expect(await vault.dailyNotes.settings()).toEqual({
      folder: "",
      format: "YYYY-MM-DD",
      template: "",
    });
    expect(await vault.dailyNotes.pathFor(DAY)).toBe("2026-12-03.md");
    vault.close();
  });

  test("makes the note of the day once, then opens it", async () => {
    const { vault } = await openVault();
    await vault.dailyNotes.setSettings({
      folder: "Daily",
      format: "YYYY-MM-DD",
      template: "",
    });
    expect(await vault.dailyNotes.open(DAY)).toEqual({
      path: "Daily/2026-12-03.md",
      created: true,
    });
    await vault.notes.write(
      "Daily/2026-12-03.md",
      "written",
      contentHash(await vault.notes.read("Daily/2026-12-03.md")),
    );
    expect(await vault.dailyNotes.open(DAY)).toEqual({
      path: "Daily/2026-12-03.md",
      created: false,
    });
    expect(await vault.notes.read("Daily/2026-12-03.md")).toBe("written");
    vault.close();
  });

  test("tells which days have a note, by the settings", async () => {
    const next = new Date(2026, 11, 4);
    const { vault } = await openVault({
      "2026-12-04.md": "",
      "Daily/03.12.2026.md": "",
    });
    expect(await vault.dailyNotes.existing([DAY, next])).toEqual([next]);
    await vault.dailyNotes.setSettings({
      folder: "Daily",
      format: "DD.MM.YYYY",
      template: "",
    });
    expect(await vault.dailyNotes.existing([DAY, next])).toEqual([DAY]);
    vault.close();
  });

  test("starts with the template, {{date}} and {{title}} filled in", async () => {
    const { vault } = await openVault({
      "Templates/Day.md": "# {{title}}\n\nOn {{date}}\n",
    });
    await vault.dailyNotes.setSettings({
      folder: "",
      format: "DD.MM.YYYY",
      template: "Templates/Day",
    });
    await vault.dailyNotes.open(DAY);
    expect(await vault.notes.read("03.12.2026.md")).toBe(
      "# 03.12.2026\n\nOn 2026-12-03\n",
    );
    vault.close();
  });

  test("{{date}} and {{time}} by the formats of the templates", async () => {
    const { vault } = await openVault({
      "Templates/Day.md": "{{date}} {{time}}\n",
    });
    await vault.templates.setSettings({
      folder: "Templates",
      dateFormat: "D.M.YYYY",
      timeFormat: "h:mm A",
      newNote: "",
    });
    await vault.dailyNotes.setSettings({
      folder: "",
      format: "YYYY-MM-DD",
      template: "Templates/Day",
    });
    await vault.dailyNotes.open(DAY);
    expect(await vault.notes.read("2026-12-03.md")).toBe("3.12.2026 3:30 PM\n");
    vault.close();
  });

  test("the {{cursor}} of the template is taken out, its place given", async () => {
    const { vault } = await openVault({ "T/Day.md": "# Day\n{{cursor}}\n" });
    await vault.dailyNotes.setSettings({
      folder: "",
      format: "YYYY-MM-DD",
      template: "T/Day",
    });
    expect(await vault.dailyNotes.open(DAY)).toEqual({
      path: "2026-12-03.md",
      created: true,
      cursor: 6,
    });
    expect(await vault.notes.read("2026-12-03.md")).toBe("# Day\n\n");
    vault.close();
  });

  test("without its own, from the template of new notes, of its day", async () => {
    const { vault } = await openVault({ "T/New.md": "{{date}} {{cursor}}" });
    await vault.templates.setSettings({
      ...(await vault.templates.settings()),
      newNote: "T/New",
    });
    expect(await vault.dailyNotes.open(DAY)).toEqual({
      path: "2026-12-03.md",
      created: true,
      cursor: 11,
    });
    expect(await vault.notes.read("2026-12-03.md")).toBe("2026-12-03 ");
    vault.close();
  });

  test("the template left out when asked", async () => {
    const { vault } = await openVault({ "Templates/Day.md": "# {{title}}\n" });
    vault.notes.setNewNoteText(() => "new");
    await vault.dailyNotes.setSettings({
      folder: "",
      format: "YYYY-MM-DD",
      template: "Templates/Day",
    });
    await vault.dailyNotes.open(DAY, { template: false });
    expect(await vault.notes.read("2026-12-03.md")).toBe("new");
    vault.close();
  });

  test("a template that is not there is left out", async () => {
    const { vault } = await openVault();
    vault.notes.setNewNoteText(() => "new");
    await vault.dailyNotes.setSettings({
      folder: "",
      format: "YYYY-MM-DD",
      template: "Missing",
    });
    await vault.dailyNotes.open(DAY);
    expect(await vault.notes.read("2026-12-03.md")).toBe("new");
    vault.close();
  });
});
