import { describe, expect, it } from "vitest";
import { parseMarkdownDoc, replaceTable } from "@gmermaid/markdown-doc";
import { afterEdit, rekey } from "./docBlocks";

const TEXT = "# A\n\n```mermaid\nflowchart LR\n```\n\n| a |\n|---|\n| 1 |\n\nend\n";

describe("rekey", () => {
  it("keeps the keys of unchanged blocks when the agent rewrites one", () => {
    const before = rekey(parseMarkdownDoc(TEXT));
    const after = rekey(parseMarkdownDoc(TEXT.replace("flowchart LR", "flowchart TB")), before);
    expect(after.keys[0]).toBe(before.keys[0]);
    expect(after.keys[1]).not.toBe(before.keys[1]);
    expect(after.keys.slice(2)).toEqual(before.keys.slice(2));
  });

  it("follows blocks that moved when the agent inserted text above them", () => {
    const before = rekey(parseMarkdownDoc(TEXT));
    const after = rekey(parseMarkdownDoc(`| new |\n|---|\n\n${TEXT}`), before);
    expect(after.keys).toContain(before.keys[1]);
    expect(after.keys).toContain(before.keys[3]);
    expect(new Set(after.keys).size).toBe(after.keys.length);
  });

  it("keeps every key through our own edit of a table", () => {
    const view = rekey(parseMarkdownDoc(TEXT));
    const doc = replaceTable(view.doc, 3, { header: ["a"], align: [null], rows: [["2"]] });
    expect(afterEdit(view, doc).keys).toEqual(view.keys);
  });
});
