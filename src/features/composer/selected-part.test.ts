import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { selectedPart } from "./selected-part";

function partOf(doc: string, from: number, to = doc.length) {
  return selectedPart(
    EditorState.create({ doc, selection: { anchor: from, head: to } }),
  );
}

describe("selectedPart", () => {
  test("nothing for no selection or only blanks", () => {
    expect(partOf("text", 2, 2)).toBeNull();
    expect(partOf("a\n\n  \n", 1)).toBeNull();
  });

  test("without the blanks at the end, the link after the indent", () => {
    expect(partOf("a\n  - b\n    - c\n\n", 2)).toEqual({
      from: 2,
      to: 15,
      text: "  - b\n    - c",
      linkFrom: 4,
    });
  });

  test("without the properties of the note", () => {
    const doc = "---\na: 1\n---\n\ntext";
    expect(partOf(doc, 0)?.text).toBe("text");
    expect(partOf(doc, 0, 8)).toBeNull();
  });
});
