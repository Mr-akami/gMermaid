// A Markdown file as a sequence of blocks gMermaid can edit: ```mermaid
// fences, GFM pipe tables, and everything else as read-only prose. Every
// block keeps its exact source bytes, so writing back a document where one
// block changed leaves the rest of the file byte-for-byte as it was.
//
// This is a line segmenter, not a Markdown parser: it knows fenced code
// (so a fence or a table inside another code block stays prose) and the GFM
// table header + delimiter rows, and nothing else.

export type Eol = "\n" | "\r\n";
export type Align = "left" | "center" | "right" | null;

/** Cells are raw inline Markdown, trimmed, with escaped pipes (`\|`) kept as
 * written; tableToMarkdown escapes any pipe typed since. */
export interface TableModel {
  readonly header: readonly string[];
  readonly align: readonly Align[];
  readonly rows: readonly (readonly string[])[];
}

export type DocBlock =
  | { readonly kind: "prose"; readonly raw: string }
  /** raw === open + body + close; each part carries its own line endings. */
  | { readonly kind: "mermaid"; readonly raw: string; readonly open: string; readonly body: string; readonly close: string }
  | { readonly kind: "table"; readonly raw: string; readonly table: TableModel };

export interface MarkdownDoc {
  readonly blocks: readonly DocBlock[];
  /** The file's line ending (its first one), used for text written into it. */
  readonly eol: Eol;
}

interface Line {
  readonly text: string;
  readonly eol: "" | Eol;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let at = 0;
  while (at < text.length) {
    const nl = text.indexOf("\n", at);
    if (nl === -1) {
      lines.push({ text: text.slice(at), eol: "" });
      break;
    }
    const crlf = nl > at && text[nl - 1] === "\r";
    lines.push({ text: text.slice(at, crlf ? nl - 1 : nl), eol: crlf ? "\r\n" : "\n" });
    at = nl + 1;
  }
  return lines;
}

const raw = (lines: readonly Line[]) => lines.map((l) => l.text + l.eol).join("");

interface Fence {
  readonly char: "`" | "~";
  readonly length: number;
  readonly info: string;
}

function openingFence(text: string): Fence | undefined {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
  if (m === null) return undefined;
  const marks = m[1]!;
  const info = m[2]!;
  if (marks[0] === "`" && info.includes("`")) return undefined;
  return { char: marks[0] === "`" ? "`" : "~", length: marks.length, info: info.trim() };
}

function closes(fence: Fence, text: string): boolean {
  const m = /^ {0,3}(`+|~+)[ \t]*$/.exec(text);
  return m !== null && m[1]![0] === fence.char && m[1]!.length >= fence.length;
}

/** Cells of one table row, split on unescaped pipes, outer pipes dropped. */
export function splitRow(text: string): string[] {
  let t = text.trim();
  if (t.startsWith("|")) t = t.slice(1);
  const cells: string[] = [];
  let cell = "";
  let endedOnPipe = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    endedOnPipe = false;
    if (c === "\\" && i + 1 < t.length) {
      cell += c + t[i + 1];
      i++;
    } else if (c === "|") {
      cells.push(cell);
      cell = "";
      endedOnPipe = true;
    } else {
      cell += c;
    }
  }
  if (!endedOnPipe || cells.length === 0) cells.push(cell);
  return cells.map((s) => s.trim());
}

function delimiterAligns(text: string): Align[] | undefined {
  if (!/^ {0,3}\S/.test(text) || !text.includes("|")) return undefined;
  const cells = splitRow(text);
  const aligns: Align[] = [];
  for (const cell of cells) {
    const m = /^(:?)-+(:?)$/.exec(cell);
    if (m === null) return undefined;
    aligns.push(m[1] !== "" && m[2] !== "" ? "center" : m[1] !== "" ? "left" : m[2] !== "" ? "right" : null);
  }
  return aligns;
}

const isBlank = (text: string) => text.trim() === "";
/** A line that starts a block of its own and so ends a table. */
const startsBlock = (text: string) => /^ {0,3}(#{1,6}(\s|$)|>)/.test(text) || openingFence(text) !== undefined;

function tableAt(lines: readonly Line[], i: number): { end: number; table: TableModel } | undefined {
  const head = lines[i];
  const delimiter = lines[i + 1];
  if (head === undefined || delimiter === undefined) return undefined;
  if (isBlank(head.text) || !/^ {0,3}\S/.test(head.text) || startsBlock(head.text)) return undefined;
  const align = delimiterAligns(delimiter.text);
  if (align === undefined) return undefined;
  const header = splitRow(head.text);
  if (header.length !== align.length) return undefined;
  const rows: string[][] = [];
  let end = i + 2;
  while (end < lines.length && !isBlank(lines[end]!.text) && !startsBlock(lines[end]!.text)) {
    const cells = splitRow(lines[end]!.text).slice(0, header.length);
    while (cells.length < header.length) cells.push("");
    rows.push(cells);
    end++;
  }
  return { end, table: { header, align, rows } };
}

/** Split a Markdown text into blocks. serializeMarkdownDoc gives back exactly
 * the text passed in, whatever it is. */
export function parseMarkdownDoc(text: string): MarkdownDoc {
  const lines = splitLines(text);
  const blocks: DocBlock[] = [];
  let prose = "";
  const flush = () => {
    if (prose !== "") blocks.push({ kind: "prose", raw: prose });
    prose = "";
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = openingFence(line.text);
    if (fence !== undefined) {
      let close = i + 1;
      while (close < lines.length && !closes(fence, lines[close]!.text)) close++;
      if (close === lines.length || fence.info.split(/\s+/)[0] !== "mermaid") {
        // another language, or a fence never closed (code to the end of the
        // file): prose either way
        prose += raw(lines.slice(i, close + 1));
      } else {
        flush();
        const open = raw([line]);
        const body = raw(lines.slice(i + 1, close));
        const end = raw([lines[close]!]);
        blocks.push({ kind: "mermaid", raw: open + body + end, open, body, close: end });
      }
      i = close + 1;
      continue;
    }
    const table = tableAt(lines, i);
    if (table !== undefined) {
      flush();
      blocks.push({ kind: "table", raw: raw(lines.slice(i, table.end)), table: table.table });
      i = table.end;
      continue;
    }
    prose += raw([line]);
    i++;
  }
  flush();
  const eol = lines.find((l) => l.eol !== "")?.eol ?? "\n";
  return { blocks, eol: eol === "" ? "\n" : eol };
}

export function serializeMarkdownDoc(doc: MarkdownDoc): string {
  return doc.blocks.map((b) => b.raw).join("");
}

/** The document with block `index` replaced by `newRaw`, segmented afresh:
 * the new text decides what the block is. */
export function replaceBlock(doc: MarkdownDoc, index: number, newRaw: string): MarkdownDoc {
  if (doc.blocks[index] === undefined) throw new RangeError(`no block ${index}`);
  return parseMarkdownDoc(doc.blocks.map((b, i) => (i === index ? newRaw : b.raw)).join(""));
}

const toEol = (text: string, eol: Eol) => text.replace(/\r?\n/g, eol);

/** Replace a mermaid block's diagram, keeping its fence lines byte-exact. */
export function replaceMermaidBody(doc: MarkdownDoc, index: number, body: string): MarkdownDoc {
  const block = doc.blocks[index];
  if (block?.kind !== "mermaid") throw new RangeError(`block ${index} is not a mermaid block`);
  let next = toEol(body, doc.eol);
  if (next !== "" && !next.endsWith("\n")) next += doc.eol;
  return replaceBlock(doc, index, block.open + next + block.close);
}

/** Replace a table block with `table` written as canonical GFM. */
export function replaceTable(doc: MarkdownDoc, index: number, table: TableModel): MarkdownDoc {
  const block = doc.blocks[index];
  if (block?.kind !== "table") throw new RangeError(`block ${index} is not a table block`);
  const text = tableToMarkdown(table, doc.eol);
  return replaceBlock(doc, index, block.raw.endsWith("\n") ? text + doc.eol : text);
}

/** A cell as it can sit between pipes: one line, every pipe escaped. */
function cellText(cell: string): string {
  const flat = cell.replace(/\r?\n/g, " ").trim();
  let out = "";
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i]!;
    if (c === "\\" && i + 1 < flat.length) {
      out += c + flat[i + 1];
      i++;
    } else {
      out += c === "|" ? "\\|" : c;
    }
  }
  return out;
}

const DELIMITER: Record<"left" | "center" | "right" | "none", string> = { left: ":--", center: ":-:", right: "--:", none: "---" };

/** `table` as a GFM pipe table, lines joined with `eol`, no trailing line
 * ending. Rows are cut or padded to the header's width. */
export function tableToMarkdown(table: TableModel, eol: Eol): string {
  const width = Math.max(1, table.header.length);
  const row = (cells: readonly string[]) => {
    const fitted = Array.from({ length: width }, (_, i) => cellText(cells[i] ?? ""));
    return `| ${fitted.join(" | ")} |`;
  };
  const delimiter = `| ${Array.from({ length: width }, (_, i) => DELIMITER[table.align[i] ?? "none"]).join(" | ")} |`;
  return [row(table.header), delimiter, ...table.rows.map(row)].join(eol);
}

/** 1-based line on which each block starts. */
export function blockStartLines(doc: MarkdownDoc): number[] {
  let line = 1;
  return doc.blocks.map((b) => {
    const start = line;
    line += b.raw.split("\n").length - 1;
    return start;
  });
}
