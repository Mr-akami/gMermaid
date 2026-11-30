import type { DocBlock, MarkdownDoc } from "@gmermaid/markdown-doc";

// Which block on screen is which across re-reads of the file. A block keeps
// its key, and so its mounted editor, while its text is unchanged; a block the
// agent rewrote gets a new key and a fresh editor. Our own edits keep keys.

export interface DocView {
  readonly doc: MarkdownDoc;
  /** One per block, parallel to doc.blocks. */
  readonly keys: readonly string[];
}

let nextKey = 0;
const freshKey = () => `b${++nextKey}`;
const same = (a: DocBlock, b: DocBlock) => a.kind === b.kind && a.raw === b.raw;

/** `doc` as read from the file, keyed against what was on screen before. */
export function rekey(doc: MarkdownDoc, prev?: DocView): DocView {
  const used = new Set<number>();
  const keys = doc.blocks.map((block, i) => {
    const old = prev?.doc.blocks ?? [];
    // the same text at the same place first, then the nearest same text
    let match = old[i] !== undefined && !used.has(i) && same(old[i]!, block) ? i : -1;
    for (let d = 1; match === -1 && d < old.length + i + 1; d++) {
      for (const j of [i - d, i + d]) {
        if (match === -1 && old[j] !== undefined && !used.has(j) && same(old[j]!, block)) match = j;
      }
    }
    if (match === -1) return freshKey();
    used.add(match);
    return prev!.keys[match]!;
  });
  return { doc, keys };
}

/** The view after one of our own block edits produced `doc`. */
export function afterEdit(view: DocView, doc: MarkdownDoc): DocView {
  const sameShape = doc.blocks.length === view.doc.blocks.length && doc.blocks.every((b, i) => b.kind === view.doc.blocks[i]!.kind);
  return sameShape ? { doc, keys: view.keys } : rekey(doc, view);
}
