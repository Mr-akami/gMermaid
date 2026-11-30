import { describe, expect, it } from "vitest";
import type { TableModel } from "@gmermaid/markdown-doc";
import { applyTableAction, tableHistory, tableHistoryReducer, toggleBold, type TableAction } from "./tableEdit";

const T: TableModel = { header: ["a", "b"], align: ["left", null], rows: [["1", "2"], ["3", "4"]] };
const run = (...actions: TableAction[]) => actions.reduce(applyTableAction, T);

describe("applyTableAction", () => {
  it("edits a header or body cell", () => {
    expect(run({ type: "setCell", row: 0, col: 1, text: "B" }).header).toEqual(["a", "B"]);
    expect(run({ type: "setCell", row: 2, col: 0, text: "x" }).rows).toEqual([["1", "2"], ["x", "4"]]);
  });

  it("returns the same table for an edit that changes nothing or is out of range", () => {
    expect(run({ type: "setCell", row: 1, col: 0, text: "1" })).toBe(T);
    expect(run({ type: "setCell", row: 9, col: 0, text: "x" })).toBe(T);
    expect(run({ type: "removeRow", at: 0 })).toBe(T);
    expect(run({ type: "moveRow", from: 1, to: 0 })).toBe(T);
  });

  it("inserts, removes and moves body rows", () => {
    expect(run({ type: "insertRow", at: 2 }).rows).toEqual([["1", "2"], ["", ""], ["3", "4"]]);
    expect(run({ type: "insertRow", at: 3 }).rows).toEqual([["1", "2"], ["3", "4"], ["", ""]]);
    expect(run({ type: "removeRow", at: 1 }).rows).toEqual([["3", "4"]]);
    expect(run({ type: "moveRow", from: 2, to: 1 }).rows).toEqual([["3", "4"], ["1", "2"]]);
  });

  it("inserts, removes and moves columns with their alignment", () => {
    expect(run({ type: "insertColumn", at: 1 })).toEqual({ header: ["a", "", "b"], align: ["left", null, null], rows: [["1", "", "2"], ["3", "", "4"]] });
    expect(run({ type: "removeColumn", at: 0 })).toEqual({ header: ["b"], align: [null], rows: [["2"], ["4"]] });
    expect(run({ type: "moveColumn", from: 0, to: 1 })).toEqual({ header: ["b", "a"], align: [null, "left"], rows: [["2", "1"], ["4", "3"]] });
  });

  it("keeps the last column", () => {
    const one = run({ type: "removeColumn", at: 0 });
    expect(applyTableAction(one, { type: "removeColumn", at: 0 })).toBe(one);
  });

  it("cycles a column's alignment none → left → center → right → none", () => {
    const seen = [T.align[1]];
    let t = T;
    for (let i = 0; i < 4; i++) {
      t = applyTableAction(t, { type: "cycleAlign", col: 1 });
      seen.push(t.align[1]);
    }
    expect(seen).toEqual([null, "left", "center", "right", null]);
  });

  it("pastes spreadsheet text, growing the table to fit", () => {
    expect(run({ type: "paste", row: 2, col: 1, text: "x\ty\r\nz\tw\r\n" })).toEqual({
      header: ["a", "b", ""],
      align: ["left", null, null],
      rows: [["1", "2", ""], ["3", "x", "y"], ["", "z", "w"]],
    });
  });

  it("toggles bold on a whole cell", () => {
    expect(run({ type: "toggleBold", row: 1, col: 0 }).rows[0]).toEqual(["**1**", "2"]);
    expect(run({ type: "toggleBold", row: 1, col: 0 }, { type: "toggleBold", row: 1, col: 0 })).toEqual(T);
    expect(toggleBold("")).toBe("");
  });
});

describe("tableHistoryReducer", () => {
  it("undoes and redoes one action at a time, skipping no-ops", () => {
    let h = tableHistory(T);
    h = tableHistoryReducer(h, { type: "edit", action: { type: "setCell", row: 1, col: 0, text: "1" } });
    expect(h.past).toHaveLength(0);
    h = tableHistoryReducer(h, { type: "edit", action: { type: "removeRow", at: 1 } });
    h = tableHistoryReducer(h, { type: "edit", action: { type: "cycleAlign", col: 0 } });
    h = tableHistoryReducer(h, { type: "undo" });
    expect(h.present.rows).toEqual([["3", "4"]]);
    expect(h.present.align).toEqual(["left", null]);
    h = tableHistoryReducer(h, { type: "undo" });
    expect(h.present).toBe(T);
    h = tableHistoryReducer(h, { type: "redo" });
    expect(h.present.rows).toEqual([["3", "4"]]);
  });
});
