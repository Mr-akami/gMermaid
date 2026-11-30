import { describe, expect, it } from "vitest";
import {
  blockStartLines,
  parseMarkdownDoc,
  replaceMermaidBody,
  replaceTable,
  serializeMarkdownDoc,
  tableToMarkdown,
  type DocBlock,
  type TableModel,
} from "./index";

const kinds = (text: string) => parseMarkdownDoc(text).blocks.map((b) => b.kind);
const roundTrips = (text: string) => expect(serializeMarkdownDoc(parseMarkdownDoc(text))).toBe(text);
const tableOf = (text: string): TableModel => {
  const block = parseMarkdownDoc(text).blocks.find((b): b is Extract<DocBlock, { kind: "table" }> => b.kind === "table");
  if (block === undefined) throw new Error("no table");
  return block.table;
};

/** Deterministic PRNG so a failing case can be replayed from its seed. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const PIECES = [
  "", " ", "# Title", "text with | a pipe", "```mermaid", "```", "````", "~~~", "~~~mermaid", "   ```mermaid", "    ```mermaid",
  "```js", "````mermaid", "``` mermaid extra", "| a | b |", "|---|:-:|", "a | b", "--- | ---", "| x \\| y | z |", "| 1 | 2 |",
  "flowchart LR", "  A --> B", "> quote | x", "- item", "|", "| --- |", "\\", "\r", "日本語 | セル",
];

describe("parseMarkdownDoc round trip", () => {
  it("gives back every generated text byte-for-byte", () => {
    for (let seed = 0; seed < 3000; seed++) {
      const r = rng(seed);
      const n = Math.floor(r() * 14);
      let text = "";
      for (let i = 0; i < n; i++) {
        text += PIECES[Math.floor(r() * PIECES.length)]!;
        const end = r();
        if (i < n - 1 || end < 0.6) text += end < 0.3 ? "\r\n" : "\n";
      }
      const doc = parseMarkdownDoc(text);
      expect(serializeMarkdownDoc(doc), `seed ${seed}`).toBe(text);
      for (const b of doc.blocks) if (b.kind === "mermaid") expect(b.open + b.body + b.close).toBe(b.raw);
    }
  });

  it.each([
    ["empty", ""],
    ["no trailing newline", "# a\n\n```mermaid\nflowchart LR\n  A --> B\n```"],
    ["CRLF", "# a\r\n\r\n| a | b |\r\n|---|---|\r\n| 1 | 2 |\r\n"],
    ["mixed endings", "a\r\nb\n```mermaid\r\nflowchart LR\n```\r\n"],
  ])("%s", (_name, text) => roundTrips(text));
});

describe("parseMarkdownDoc segments", () => {
  it("finds prose, mermaid and table blocks in order", () => {
    const text = "# Doc\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nend\n";
    const doc = parseMarkdownDoc(text);
    expect(doc.blocks.map((b) => b.kind)).toEqual(["prose", "mermaid", "prose", "table", "prose"]);
    expect(doc.blocks[1]).toMatchObject({ open: "```mermaid\n", body: "flowchart LR\n  A --> B\n", close: "```\n" });
    expect(blockStartLines(doc)).toEqual([1, 3, 7, 8, 11]);
  });

  it("closes a fence only with the same character, at least as long", () => {
    expect(kinds("````mermaid\nflowchart LR\n```\n````\n")).toEqual(["mermaid"]);
    expect(kinds("~~~mermaid\nflowchart LR\n```\n~~~\n")).toEqual(["mermaid"]);
  });

  it("keeps fences and tables inside another code block as prose", () => {
    expect(kinds("````md\n```mermaid\nflowchart LR\n```\n| a | b |\n|---|---|\n````\n")).toEqual(["prose"]);
  });

  it("takes an unclosed fence as code to the end of the file", () => {
    expect(kinds("```mermaid\nflowchart LR\n\n| a | b |\n|---|---|\n")).toEqual(["prose"]);
  });

  it("accepts fences indented up to three spaces, not four", () => {
    expect(kinds("   ```mermaid\nflowchart LR\n   ```\n")).toEqual(["mermaid"]);
    expect(kinds("    ```mermaid\nflowchart LR\n    ```\n")).toEqual(["prose"]);
  });

  it("does not take another fence language for mermaid", () => {
    expect(kinds("```mermaidx\nflowchart LR\n```\n")).toEqual(["prose"]);
    expect(kinds("``` mermaid {title}\nflowchart LR\n```\n")).toEqual(["mermaid"]);
  });

  it("reads a table without outer pipes, with alignment and escaped pipes", () => {
    expect(tableOf("a | b | c\n:-- | :-: | --:\nx \\| y | 2\n")).toEqual({
      header: ["a", "b", "c"],
      align: ["left", "center", "right"],
      rows: [["x \\| y", "2", ""]],
    });
  });

  it("needs a delimiter row as wide as the header", () => {
    expect(kinds("| a | b |\n| --- |\n")).toEqual(["prose"]);
    expect(kinds("a\n---\n")).toEqual(["prose"]);
  });

  it("ends a table at a blank line or a heading", () => {
    expect(kinds("| a |\n| - |\n| 1 |\n# h\n")).toEqual(["table", "prose"]);
    expect(parseMarkdownDoc("| a |\n| - |\n| 1 |\n\n| 2 |\n").blocks[0]!.raw).toBe("| a |\n| - |\n| 1 |\n");
  });
});

describe("edits", () => {
  const text = "intro\r\n\r\n```mermaid\r\nflowchart LR\r\n```\r\n\r\n| a | b |\r\n|:-|-|\r\n| 1 | 2 |\r\n\r\ntail";

  it("replaces a mermaid body, keeping fence lines and the file's line ending", () => {
    const next = serializeMarkdownDoc(replaceMermaidBody(parseMarkdownDoc(text), 1, "flowchart TB\n  A --> B\n"));
    expect(next).toBe(text.replace("flowchart LR\r\n", "flowchart TB\r\n  A --> B\r\n"));
  });

  it("rewrites only the edited table", () => {
    const doc = parseMarkdownDoc(text);
    const table = { ...tableOf(text), rows: [["1", "a|b"]] };
    const next = serializeMarkdownDoc(replaceTable(doc, 3, table));
    expect(next).toBe(text.replace("| a | b |\r\n|:-|-|\r\n| 1 | 2 |\r\n", "| a | b |\r\n| :-- | --- |\r\n| 1 | a\\|b |\r\n"));
  });

  it("keeps a table at the end of a file without a final newline", () => {
    const doc = parseMarkdownDoc("| a |\n|---|\n| 1 |");
    expect(serializeMarkdownDoc(replaceTable(doc, 0, { ...tableOf("| a |\n|---|\n"), rows: [["2"]] }))).toBe("| a |\n| --- |\n| 2 |");
  });
});

describe("tableToMarkdown", () => {
  it("writes canonical GFM that reads back as the same table", () => {
    const table: TableModel = { header: ["a", "b"], align: ["right", null], rows: [["**x**", "p|q"], ["1"]] };
    const md = tableToMarkdown(table, "\n");
    expect(md).toBe("| a | b |\n| --: | --- |\n| **x** | p\\|q |\n| 1 |  |");
    expect(tableOf(md)).toEqual({ ...table, rows: [["**x**", "p\\|q"], ["1", ""]] });
  });

  it("keeps a trailing backslash from escaping the closing pipe", () => {
    expect(tableOf(tableToMarkdown({ header: ["a\\"], align: [null], rows: [] }, "\n")).header).toEqual(["a\\"]);
  });
});
