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
