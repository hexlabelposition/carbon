import { describe, expect, test } from "bun:test";
import {
  DEFAULT_TEMPLATE_SETTINGS,
  fillFields,
  formatDate,
  takeCursor,
  Vault,
} from "../src/index";
import { createMemoryPlatform } from "./fakes";

async function openVault(config?: unknown) {
  const platform = createMemoryPlatform({
    "/v/Inbox.md": "",
    ...(config === undefined
      ? {}
      : { "/v/.carbon/config.json": JSON.stringify(config) }),
  });
  return Vault.open("/v", platform);
}

describe("vault.templates", () => {
  test("the root until set", async () => {
    const vault = await openVault();
    expect(await vault.templates.folder()).toBe("");
    vault.close();
  });

  test("keeps the folder, written as a path of the vault", async () => {
    const vault = await openVault();
    await vault.templates.setFolder("/Meta/Templates/");
    expect(await vault.templates.folder()).toBe("Meta/Templates");
    vault.close();
  });

  test("a folder out of the vault or of the wrong type is the root", async () => {
    for (const folder of ["../x", 7]) {
      const vault = await openVault({ templates: { folder } });
      expect(await vault.templates.folder()).toBe("");
      vault.close();
    }
  });

  test("the formats of the date and time by default", async () => {
    const vault = await openVault();
    expect(await vault.templates.settings()).toEqual(DEFAULT_TEMPLATE_SETTINGS);
    vault.close();
  });

  test("an empty format or one of the wrong type is the default", async () => {
    const vault = await openVault({
      templates: { dateFormat: " ", timeFormat: 5 },
    });
    expect(await vault.templates.settings()).toEqual(DEFAULT_TEMPLATE_SETTINGS);
    vault.close();
  });

  test("setting the folder keeps the formats", async () => {
    const vault = await openVault();
    await vault.templates.setSettings({
      folder: "",
      dateFormat: "DD.MM.YYYY",
      timeFormat: "h:mm A",
      newNote: "T/New",
    });
    await vault.templates.setFolder("Templates");
    expect(await vault.templates.settings()).toEqual({
      folder: "Templates",
      dateFormat: "DD.MM.YYYY",
      timeFormat: "h:mm A",
      newNote: "T/New",
    });
    vault.close();
  });

  test("renders a template for a note, its fields filled in", async () => {
    const platform = createMemoryPlatform({
      "/v/Templates/Meeting.md": "# {{title}}\n{{date}} {{time}}\n",
    });
    const vault = await Vault.open("/v", platform);
    const at = new Date(2026, 11, 3, 9, 5);
    expect(
      await vault.templates.render("Templates/Meeting", "Notes/Plan.md", at),
    ).toBe("# Plan\n2026-12-03 09:05\n");
    expect(
      await vault.templates.render("Templates/Meeting.md", "Plan.md", at),
    ).toBe("# Plan\n2026-12-03 09:05\n");
    await expect(
      vault.templates.render("Missing", "Plan.md", at),
    ).rejects.toThrow();
    vault.close();
  });
});

describe("vault.templates.createNote", () => {
  const AT = new Date(2026, 11, 3, 9, 5);

  test("named as asked, then numbered, the cursor at {{cursor}}", async () => {
    const platform = createMemoryPlatform({
      "/v/T/Task.md": "# {{title}}\n{{cursor}}\n",
      "/v/Inbox/Untitled.md": "",
    });
    const vault = await Vault.open("/v", platform);
    expect(
      await vault.templates.createNote("T/Task", "Inbox", "Untitled", AT),
    ).toEqual({ path: "Inbox/Untitled 1.md", cursor: 13 });
    expect(await vault.notes.read("Inbox/Untitled 1.md")).toBe(
      "# Untitled 1\n\n",
    );
    vault.close();
  });

  test("at the root, no cursor without {{cursor}}", async () => {
    const platform = createMemoryPlatform({ "/v/T/Task.md": "{{date}}" });
    const vault = await Vault.open("/v", platform);
    expect(
      await vault.templates.createNote("T/Task", "", "Untitled", AT),
    ).toEqual({ path: "Untitled.md", cursor: null });
    expect(await vault.notes.read("Untitled.md")).toBe("2026-12-03");
    vault.close();
  });
});

describe("the template of new notes", () => {
  async function open(newNote: string, folder = "T") {
    const platform = createMemoryPlatform({
      "/v/T/New.md": "---\ntags: [new]\n---\n\n{{title}}: {{cursor}}!\n",
      "/v/.carbon/config.json": JSON.stringify({
        templates: { folder, newNote },
      }),
    });
    const vault = await Vault.open("/v", platform);
    vault.notes.setNewNoteText(() => "start");
    return vault;
  }
  const filled = (title: string) => `---\ntags: [new]\n---\n\n${title}: !\n`;

  test("a new note starts from it, the cursor at {{cursor}}", async () => {
    const vault = await open("T/New");
    const cursor = await vault.notes.create("a/Plan.md");
    const text = await vault.notes.read("a/Plan.md");
    expect(text).toBe(filled("Plan"));
    expect(cursor).toBe(text.indexOf("!"));
    vault.close();
  });

  test("a note a link makes starts from it too", async () => {
    const vault = await open("T/New.md");
    const followed = await vault.links.follow("T/New.md", {
      kind: "wiki",
      target: "Idea",
    });
    const text = await vault.notes.read("Idea.md");
    expect(text).toBe(filled("Idea"));
    expect(followed?.cursor).toBe(text.indexOf("!"));
    vault.close();
  });

  test("not a note made with a text, even an empty one", async () => {
    const vault = await open("T/New");
    await vault.notes.create("A.md", "");
    expect(await vault.notes.read("A.md")).toBe("");
    vault.close();
  });

  test("not a new template, unless the root is their folder", async () => {
    const vault = await open("T/New");
    await vault.notes.create("T/Other.md");
    expect(await vault.notes.read("T/Other.md")).toBe("start");
    vault.close();
    const root = await open("T/New", "");
    await root.notes.create("Other.md");
    expect(await root.notes.read("Other.md")).toBe(filled("Other"));
    root.close();
  });

  test("none, one that is not there or the module off: as without it", async () => {
    for (const newNote of ["", "T/Missing"]) {
      const vault = await open(newNote);
      expect(await vault.notes.create("A.md")).toBeUndefined();
      expect(await vault.notes.read("A.md")).toBe("start");
      vault.close();
    }
    const vault = await open("T/New");
    vault.templates.setForNewNotes(() => false);
    await vault.notes.create("A.md");
    expect(await vault.notes.read("A.md")).toBe("start");
    vault.close();
  });
});

describe("takeCursor", () => {
  test("every {{cursor}} out, the place of the first", () => {
    expect(takeCursor("a{{cursor}}b{{cursor}}")).toEqual({
      text: "ab",
      cursor: 1,
    });
    expect(takeCursor("ab")).toEqual({ text: "ab", cursor: null });
  });
});

describe("fillFields", () => {
  const settings = { dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm" };
  const at = new Date(2026, 11, 3, 9, 5);

  test("fills in the fields of a note, the cursor at the first {{cursor}}", () => {
    const text = "{{title}}: {{date}} {{time}} {{cursor}}!{{cursor}} {{other}}";
    const { changes, cursor } = fillFields(text, "A/Plan.md", at, settings);
    let result = text;
    for (const change of [...changes].reverse()) {
      result =
        result.slice(0, change.from) + change.insert + result.slice(change.to);
    }
    expect(result).toBe("Plan: 03.12.2026 09:05 ! {{other}}");
    expect(cursor).toBe(23);
  });

  test("nothing to fill in, no changes", () => {
    expect(fillFields("plain", "A.md", at, settings)).toEqual({
      changes: [],
      cursor: null,
    });
  });
});

describe("formatDate", () => {
  const MORNING = new Date(2026, 11, 3, 9, 5, 7);
  const EVENING = new Date(2026, 11, 3, 0, 30);
  test.each([
    ["HH:mm", MORNING, "09:05"],
    ["H:m:s", MORNING, "9:5:7"],
    ["HH:mm:ss", MORNING, "09:05:07"],
    ["h:mm A", EVENING, "12:30 AM"],
    ["hh:mm a", new Date(2026, 11, 3, 13, 0), "01:00 pm"],
    ["YYYY-MM-DD HH:mm", MORNING, "2026-12-03 09:05"],
    ["[at] HH", MORNING, "at 09"],
  ])("%p is %p", (format, date, expected) => {
    expect(formatDate(format, date)).toBe(expected);
  });
});
