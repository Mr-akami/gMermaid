import { useEffect, useReducer, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { Align, TableModel } from "@gmermaid/markdown-doc";
import { tableHistory, tableHistoryReducer, toggleBold, type TableAction } from "./tableEdit";

// A GFM table of a Markdown document, edited as a grid. Click a cell to type
// in it; Tab / Shift+Tab / Enter move on, arrows move the selection, Ctrl+B
// makes the cell bold, a pasted block of spreadsheet cells fills (and grows)
// the table. Every committed change is one undo step, local to this table.

export interface TableBlockProps {
  readonly table: TableModel;
  /** The table after an edit, or null once it is back to what was loaded. */
  readonly onChange: (table: TableModel | null) => void;
}

interface Cell {
  readonly row: number;
  readonly col: number;
}

const ALIGN_LABEL: Record<"left" | "center" | "right" | "none", string> = { none: "–", left: "L", center: "C", right: "R" };
const alignName = (a: Align) => a ?? "none";

export function TableBlock({ table, onChange }: TableBlockProps) {
  const [initial] = useState(table);
  const [h, dispatch] = useReducer(tableHistoryReducer, initial, tableHistory);
  const [selected, setSel] = useState<Cell | undefined>(undefined);
  const [editing, setEditing] = useState<(Cell & { draft: string }) | undefined>(undefined);
  const root = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const sent = useRef(initial);
  /** Escape: the field is going away without its draft. */
  const cancelled = useRef(false);

  const t = h.present;
  const rowCount = t.rows.length + 1;
  const width = t.header.length;
  const cellAt = (c: Cell) => (c.row === 0 ? t.header[c.col] : t.rows[c.row - 1]?.[c.col]) ?? "";

  useEffect(() => {
    if (h.present === sent.current) return;
    sent.current = h.present;
    onChangeRef.current(h.present === initial ? null : h.present);
  }, [h.present, initial]);

  const edit = (action: TableAction) => dispatch({ type: "edit", action });
  const clamp = (c: Cell): Cell => ({ row: Math.min(Math.max(c.row, 0), rowCount - 1), col: Math.min(Math.max(c.col, 0), width - 1) });
  // a removed row or column can leave the selection past the edge
  const sel = selected === undefined ? undefined : clamp(selected);

  function commit(): Cell | undefined {
    if (editing === undefined) return undefined;
    edit({ type: "setCell", row: editing.row, col: editing.col, text: editing.draft });
    setEditing(undefined);
    return editing;
  }

  function startEdit(c: Cell, draft = cellAt(c)) {
    setSel(c);
    setEditing({ ...c, draft });
  }

  function stopEditing() {
    cancelled.current = true;
    setEditing(undefined);
    root.current?.focus();
  }

  /** The cell Tab (or Shift+Tab) goes to, row by row; undefined at the ends. */
  function step(c: Cell, back: boolean): Cell | undefined {
    const i = c.row * width + c.col + (back ? -1 : 1);
    return i < 0 || i >= rowCount * width ? undefined : { row: Math.floor(i / width), col: i % width };
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    const mod = e.ctrlKey || e.metaKey;
    if (editing === undefined) return;
    if (mod && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      setEditing({ ...editing, draft: toggleBold(editing.draft) });
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      stopEditing();
      return;
    }
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      const at = commit()!;
      const next = e.key === "Tab" ? step(at, e.shiftKey) : at.row + 1 < rowCount ? { row: at.row + 1, col: at.col } : undefined;
      if (next !== undefined) startEdit(next, cellAt(next));
      else root.current?.focus();
    }
    // keys inside the field are the field's own
    e.stopPropagation();
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    if (editing !== undefined) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === "z" || e.key === "Z")) {
      e.preventDefault();
      dispatch({ type: e.shiftKey ? "redo" : "undo" });
      return;
    }
    if (mod && (e.key === "y" || e.key === "Y")) {
      e.preventDefault();
      dispatch({ type: "redo" });
      return;
    }
    if (sel === undefined) return;
    if (mod && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      edit({ type: "toggleBold", ...sel });
      return;
    }
    if (mod || e.altKey) return;
    const moves: Record<string, Cell> = {
      ArrowUp: { row: sel.row - 1, col: sel.col },
      ArrowDown: { row: sel.row + 1, col: sel.col },
      ArrowLeft: { row: sel.row, col: sel.col - 1 },
      ArrowRight: { row: sel.row, col: sel.col + 1 },
    };
    const to = moves[e.key];
    if (to !== undefined) {
      e.preventDefault();
      setSel(clamp(to));
    } else if (e.key === "Tab") {
      const next = step(sel, e.shiftKey);
      if (next !== undefined) {
        e.preventDefault();
        setSel(next);
      }
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      startEdit(sel);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      edit({ type: "setCell", ...sel, text: "" });
    } else if (e.key.length === 1) {
      // typing over a selected cell replaces it, as in a spreadsheet
      e.preventDefault();
      startEdit(sel, e.key);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const text = e.clipboardData.getData("text/plain");
    const at = editing ?? sel;
    // one line of plain text pasted into a cell is the field's business
    if (at === undefined || (editing !== undefined && !/[\t\n]/.test(text.replace(/\r?\n$/, "")))) return;
    e.preventDefault();
    commit();
    edit({ type: "paste", row: at.row, col: at.col, text });
    root.current?.focus();
  }

  const at = sel ?? { row: Math.min(1, rowCount - 1), col: 0 };
  // each tool says where the selection goes, so a moved row stays selected
  const tools: { label: string; title: string; action: TableAction | "undo" | "redo"; selectAfter?: Cell; disabled?: boolean }[] = [
    { label: "+ Row", title: "Add a row below", action: { type: "insertRow", at: at.row + 1 }, selectAfter: { row: at.row + 1, col: at.col } },
    { label: "− Row", title: "Remove this row", action: { type: "removeRow", at: at.row }, disabled: at.row < 1 },
    { label: "↑", title: "Move row up", action: { type: "moveRow", from: at.row, to: at.row - 1 }, selectAfter: { row: at.row - 1, col: at.col }, disabled: at.row < 2 },
    { label: "↓", title: "Move row down", action: { type: "moveRow", from: at.row, to: at.row + 1 }, selectAfter: { row: at.row + 1, col: at.col }, disabled: at.row < 1 || at.row >= t.rows.length },
    { label: "+ Col", title: "Add a column to the right", action: { type: "insertColumn", at: at.col + 1 }, selectAfter: { row: at.row, col: at.col + 1 } },
    { label: "− Col", title: "Remove this column", action: { type: "removeColumn", at: at.col }, disabled: width < 2 },
    { label: "←", title: "Move column left", action: { type: "moveColumn", from: at.col, to: at.col - 1 }, selectAfter: { row: at.row, col: at.col - 1 }, disabled: at.col < 1 },
    { label: "→", title: "Move column right", action: { type: "moveColumn", from: at.col, to: at.col + 1 }, selectAfter: { row: at.row, col: at.col + 1 }, disabled: at.col >= width - 1 },
    { label: "Undo", title: "Undo (Ctrl+Z)", action: "undo", disabled: h.past.length === 0 },
    { label: "Redo", title: "Redo (Ctrl+Y)", action: "redo", disabled: h.future.length === 0 },
  ];

  function cell(c: Cell) {
    const isSel = sel?.row === c.row && sel.col === c.col;
    const align = t.align[c.col] ?? undefined;
    const text = cellAt(c);
    const bold = /^\*\*(.+)\*\*$/s.exec(text);
    const Tag = c.row === 0 ? "th" : "td";
    return (
      <Tag
        key={c.col}
        className={isSel ? "selected" : undefined}
        style={align === undefined ? undefined : { textAlign: align }}
        data-cell={`${c.row}:${c.col}`}
        onClick={() => {
          if (editing?.row === c.row && editing.col === c.col) return;
          commit();
          startEdit(c);
        }}
      >
        {editing?.row === c.row && editing.col === c.col ? (
          <input
            autoFocus
            aria-label={`Cell ${c.row}:${c.col}`}
            value={editing.draft}
            onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
            onKeyDown={onInputKey}
            onBlur={() => {
              if (cancelled.current) cancelled.current = false;
              else commit();
            }}
          />
        ) : bold !== null ? (
          <strong>{bold[1]}</strong>
        ) : (
          text
        )}
        {c.row === 0 && (
          <button
            type="button"
            className="align-toggle"
            title={`Alignment: ${alignName(t.align[c.col] ?? null)} (click to change)`}
            onClick={(e) => {
              e.stopPropagation();
              edit({ type: "cycleAlign", col: c.col });
            }}
          >
            {ALIGN_LABEL[alignName(t.align[c.col] ?? null)]}
          </button>
        )}
      </Tag>
    );
  }

  return (
    <div className="table-grid" ref={root} tabIndex={0} onKeyDown={onGridKey} onPaste={onPaste}>
      <div className="table-grid-tools" role="toolbar" aria-label="Table">
        {tools.map((tool) => (
          <button
            key={tool.title}
            type="button"
            className="btn"
            title={tool.title}
            disabled={tool.disabled}
            // keep the cell being typed in from losing focus first
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              commit();
              if (tool.action === "undo" || tool.action === "redo") dispatch({ type: tool.action });
              else edit(tool.action);
              if (tool.selectAfter !== undefined) setSel(tool.selectAfter);
            }}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <table>
        <thead>
          <tr>{t.header.map((_, col) => cell({ row: 0, col }))}</tr>
        </thead>
        <tbody>
          {t.rows.map((_, r) => (
            <tr key={r}>{t.header.map((__, col) => cell({ row: r + 1, col }))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
