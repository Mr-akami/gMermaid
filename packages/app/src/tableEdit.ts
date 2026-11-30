import type { Align, TableModel } from "@gmermaid/markdown-doc";

// Every edit the table grid can make, as data. Cells are addressed on the
// grid as drawn: row 0 is the header, rows 1.. are the body.

export type TableAction =
  | { readonly type: "setCell"; readonly row: number; readonly col: number; readonly text: string }
  | { readonly type: "toggleBold"; readonly row: number; readonly col: number }
  /** Insert an empty body row so it becomes grid row `at` (>= 1). */
  | { readonly type: "insertRow"; readonly at: number }
  | { readonly type: "removeRow"; readonly at: number }
  | { readonly type: "moveRow"; readonly from: number; readonly to: number }
  | { readonly type: "insertColumn"; readonly at: number }
  | { readonly type: "removeColumn"; readonly at: number }
  | { readonly type: "moveColumn"; readonly from: number; readonly to: number }
  | { readonly type: "cycleAlign"; readonly col: number }
  /** Tab-separated lines written from (row, col) on, growing the table to fit. */
  | { readonly type: "paste"; readonly row: number; readonly col: number; readonly text: string };

const ALIGN_CYCLE: readonly Align[] = [null, "left", "center", "right"];

function grid(t: TableModel): string[][] {
  return [[...t.header], ...t.rows.map((r) => [...r])];
}

function fromGrid(cells: readonly (readonly string[])[], align: readonly Align[]): TableModel {
  const [header = [""], ...rows] = cells;
  return { header, align, rows };
}

function move<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as T);
  return out;
}

const inRange = (i: number, n: number) => Number.isInteger(i) && i >= 0 && i < n;

/** `**text**` on, or off when the whole cell already is bold. */
export function toggleBold(text: string): string {
  const m = /^\*\*(.*)\*\*$/s.exec(text);
  if (m !== null) return m[1]!;
  return text === "" ? text : `**${text}**`;
}

/** The rows and cells of pasted spreadsheet text. */
export function parseTsv(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  return lines.map((l) => l.split("\t"));
}

/** `table` after `action`; the same object when the action does not apply. */
export function applyTableAction(table: TableModel, action: TableAction): TableModel {
  const cells = grid(table);
  const width = table.header.length;
  switch (action.type) {
    case "setCell":
    case "toggleBold": {
      const row = cells[action.row];
      if (row === undefined || !inRange(action.col, width)) return table;
      const next = action.type === "setCell" ? action.text : toggleBold(row[action.col]!);
      if (next === row[action.col]) return table;
      row[action.col] = next;
      return fromGrid(cells, table.align);
    }
    case "insertRow": {
      if (action.at < 1 || action.at > cells.length) return table;
      cells.splice(action.at, 0, Array.from({ length: width }, () => ""));
      return fromGrid(cells, table.align);
    }
    case "removeRow": {
      if (action.at < 1 || action.at >= cells.length) return table;
      cells.splice(action.at, 1);
      return fromGrid(cells, table.align);
    }
    case "moveRow": {
      // the header stays the header
      if (!inRange(action.from - 1, table.rows.length) || !inRange(action.to - 1, table.rows.length) || action.from === action.to) return table;
      return { ...table, rows: move(table.rows, action.from - 1, action.to - 1) };
    }
    case "insertColumn": {
      if (action.at < 0 || action.at > width) return table;
      for (const row of cells) row.splice(action.at, 0, "");
      return fromGrid(cells, [...table.align.slice(0, action.at), null, ...table.align.slice(action.at)]);
    }
    case "removeColumn": {
      if (!inRange(action.at, width) || width === 1) return table;
      for (const row of cells) row.splice(action.at, 1);
      return fromGrid(cells, table.align.filter((_, i) => i !== action.at));
    }
    case "moveColumn": {
      if (!inRange(action.from, width) || !inRange(action.to, width) || action.from === action.to) return table;
      return fromGrid(
        cells.map((row) => move(row, action.from, action.to)),
        move(table.align, action.from, action.to),
      );
    }
    case "cycleAlign": {
      if (!inRange(action.col, width)) return table;
      const next = ALIGN_CYCLE[(ALIGN_CYCLE.indexOf(table.align[action.col] ?? null) + 1) % ALIGN_CYCLE.length]!;
      return { ...table, align: table.align.map((a, i) => (i === action.col ? next : a)) };
    }
    case "paste": {
      const block = parseTsv(action.text);
      if (!inRange(action.row, cells.length) || !inRange(action.col, width)) return table;
      const needCols = action.col + Math.max(...block.map((r) => r.length));
      const align = [...table.align];
      while (align.length < needCols) align.push(null);
      for (const row of cells) while (row.length < needCols) row.push("");
      while (cells.length < action.row + block.length) cells.push(Array.from({ length: align.length }, () => ""));
      block.forEach((line, r) => line.forEach((text, c) => (cells[action.row + r]![action.col + c] = text.trim())));
      return fromGrid(cells, align);
    }
  }
}

/** A table with its own undo history: one step per applied action. */
export interface TableHistory {
  readonly past: readonly TableModel[];
  readonly present: TableModel;
  readonly future: readonly TableModel[];
}

export type HistoryAction = { readonly type: "edit"; readonly action: TableAction } | { readonly type: "undo" } | { readonly type: "redo" };

const HISTORY_LIMIT = 100;

export function tableHistory(present: TableModel): TableHistory {
  return { past: [], present, future: [] };
}

export function tableHistoryReducer(h: TableHistory, a: HistoryAction): TableHistory {
  switch (a.type) {
    case "edit": {
      const next = applyTableAction(h.present, a.action);
      if (next === h.present) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
    }
    case "undo": {
      const prev = h.past.at(-1);
      return prev === undefined ? h : { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
    }
    case "redo": {
      const [next, ...rest] = h.future;
      return next === undefined ? h : { past: [...h.past, h.present], present: next, future: rest };
    }
  }
}
