import { describe, expect, test } from "bun:test";
import { matchesSearch, searchWords } from "./settings-search";

const finds = (query: string, ...texts: string[]) =>
  matchesSearch(searchWords(query), texts);

describe("the search of the settings", () => {
  test("has no words for an empty query", () => {
    expect(searchWords("")).toEqual([]);
    expect(searchWords("  ")).toEqual([]);
  });

  test("finds a part of a word, in any case", () => {
    expect(finds("HEIGHT", "Line height")).toBe(true);
    expect(finds("шриф", "Размер шрифта")).toBe(true);
    expect(finds("zoom", "Line height")).toBe(false);
  });

  test("looks for every word, in any order and any of the texts", () => {
    expect(finds("size fonts", "Fonts", "Font size")).toBe(true);
    expect(finds("size zoom", "Fonts", "Font size")).toBe(false);
  });

  test("does not join the end of a text with the start of the next", () => {
    expect(finds("texttab", "Text", "Tab")).toBe(false);
  });

  test("takes ё and е as one letter", () => {
    expect(finds("удаленные", "Удалённые файлы")).toBe(true);
    expect(finds("удалённые", "Удаленные файлы")).toBe(true);
  });
});
