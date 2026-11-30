import { useState } from "react";
import { parseFlowchartStyle } from "@gmermaid/ir";

/** A `classDef` as any styled diagram kind holds it. */
export interface PaintClassDef {
  readonly name: string;
  readonly style: string;
}

export interface ClassFieldProps {
  /** The element's classes, in the order mermaid applies them. */
  readonly classes: readonly string[];
  /** Every `classDef` in the diagram — the only names offered to add. */
  readonly classDefs: readonly PaintClassDef[];
  readonly onChange: (classes: readonly string[]) => void;
}

/** The element's classes as removable chips, plus a select offering every
 * classDef the diagram already defines. Writes plain `class id name`. */
export function ClassField({ classes, classDefs, onChange }: ClassFieldProps) {
  const styleOf = new Map(classDefs.map((d) => [d.name, d.style]));
  const addable = classDefs.filter((d) => !classes.includes(d.name));
  return (
    <div className="class-field" role="group" aria-label="Classes">
      <div className="field-label">Class</div>
      {classes.length > 0 && (
        <ul className="class-chips">
          {classes.map((name) => {
            const paint = parseFlowchartStyle(styleOf.get(name) ?? "");
            return (
              <li key={name} className="class-chip" title={styleOf.get(name) ?? "classDef がありません"}>
                <span
                  className="class-swatch"
                  aria-hidden
                  style={{ background: paint.fill ?? "transparent", borderColor: paint.stroke ?? "var(--line)" }}
                />
                <span className="class-name">{name}</span>
                <button
                  type="button"
                  aria-label={`Remove class ${name}`}
                  onClick={() => onChange(classes.filter((c) => c !== name))}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {classDefs.length === 0 ? (
        <p className="hint">classDef がまだありません(コードで定義すると選べます)</p>
      ) : (
        <select
          aria-label="Add class"
          value=""
          disabled={addable.length === 0}
          onChange={(e) => e.target.value !== "" && onChange([...classes, e.target.value])}
        >
          <option value="">{addable.length === 0 ? "(all applied)" : "+ Add class…"}</option>
          {addable.map((d) => (
            <option key={d.name} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** One palette swatch: the three keys it writes. Diff-mark colours first,
 * so "red / green / yellow" read the same as Removed / Added / Changed. */
export interface PaletteColor {
  readonly name: string;
  readonly fill: string;
  readonly stroke: string;
  readonly color: string;
}

export const STYLE_PALETTE: readonly PaletteColor[] = [
  { name: "Red", fill: "#fee2e2", stroke: "#dc2626", color: "#7f1d1d" },
  { name: "Green", fill: "#dcfce7", stroke: "#16a34a", color: "#14532d" },
  { name: "Yellow", fill: "#fef9c3", stroke: "#ca8a04", color: "#713f12" },
  { name: "Blue", fill: "#dbeafe", stroke: "#2563eb", color: "#1e3a8a" },
  { name: "Orange", fill: "#ffedd5", stroke: "#ea580c", color: "#7c2d12" },
  { name: "Purple", fill: "#f3e8ff", stroke: "#9333ea", color: "#581c87" },
  { name: "Gray", fill: "#f3f4f6", stroke: "#6b7280", color: "#111827" },
];

/** Write a swatch into a mermaid style list: its keys replace any of the
 * same name, every other key (`stroke-width`, …) is kept in place. A line
 * (`target: "line"`) only takes the stroke — a fill would flood the path. */
export function applyPaletteColor(style: string, swatch: PaletteColor, target: "shape" | "line" = "shape"): string {
  const set: [string, string][] = target === "line" ? [["stroke", swatch.stroke]] : [["fill", swatch.fill], ["stroke", swatch.stroke], ["color", swatch.color]];
  const keys = new Set(set.map(([k]) => k));
  const kept = style
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "" && !keys.has(p.slice(0, Math.max(0, p.indexOf(":"))).trim()));
  return [...set.map(([k, v]) => `${k}:${v}`), ...kept].join(",");
}

/** classDef names mermaid accepts and our parsers read back. */
const CLASS_NAME_RE = /^[A-Za-z_][\w-]*$/;

export interface StyleFieldProps {
  /** The element's own `style` text (after the id). */
  readonly style: string;
  readonly target?: "shape" | "line";
  readonly onChange: (style: string) => void;
  readonly onEditStart?: () => void;
  readonly onEditEnd?: () => void;
  /** Present when the element can take classes: turn the current style into
   * a named classDef applied to it. `taken` are names already defined. */
  readonly saveAsClass?: undefined | { readonly taken: readonly string[]; readonly onSave: (name: string) => void };
}

/** Raw mermaid `style` text plus a palette that writes standard
 * `fill:…,stroke:…,color:…` into it. */
export function StyleField({ style, target = "shape", onChange, onEditStart, onEditEnd, saveAsClass }: StyleFieldProps) {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const nameProblem =
    trimmed === ""
      ? undefined
      : !CLASS_NAME_RE.test(trimmed)
        ? "英字で始まる英数字・_・- のみ"
        : saveAsClass?.taken.includes(trimmed)
          ? "同名の classDef があります"
          : undefined;
  return (
    <div className="style-field">
      <label>
        Style
        <input
          aria-label="Style"
          placeholder={target === "line" ? "stroke:#f00,stroke-width:2px" : "fill:#eef,stroke:#33f"}
          value={style}
          onFocus={onEditStart}
          onBlur={onEditEnd}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <div className="palette" role="group" aria-label="Palette">
        {STYLE_PALETTE.map((c) => (
          <button
            key={c.name}
            type="button"
            className="swatch"
            aria-label={c.name}
            title={c.name}
            style={{ background: target === "line" ? c.stroke : c.fill, borderColor: c.stroke }}
            onClick={() => {
              onChange(applyPaletteColor(style, c, target));
              onEditEnd?.(); // each swatch is its own undo step
            }}
          />
        ))}
      </div>
      {saveAsClass !== undefined && style.trim() !== "" && (
        <form
          className="save-class"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed === "" || nameProblem !== undefined) return;
            saveAsClass.onSave(trimmed);
            setName("");
          }}
        >
          <input aria-label="New class name" placeholder="class name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn" disabled={trimmed === "" || nameProblem !== undefined}>
            Save as class
          </button>
          {nameProblem !== undefined && <p className="hint">{nameProblem}</p>}
        </form>
      )}
    </div>
  );
}
