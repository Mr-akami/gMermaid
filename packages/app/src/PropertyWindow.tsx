import {
  FLOWCHART_DIFF_EDGE_STYLES,
  FLOWCHART_DIFF_MARKS,
  FLOWCHART_SHAPES,
  type FlowchartDiffMark,
  type FlowchartDirection,
  type FlowchartClassDef,
  type FlowchartEdge,
  type FlowchartEdgeHead,
  type FlowchartLineStyle,
  type FlowchartNode,
  type FlowchartNodeShape,
  type FlowchartShapeInfo,
  type FlowchartSubgraph,
} from "@gmermaid/ir";
import { ConnectorEnds, distinctNames, type ConnectorEndpointOption } from "./ConnectorEnds";
import { ClassField, StyleField } from "./PaintControls";

/** Everything a flowchart edge may attach to: a node OR a subgraph (mermaid
 * spells both), named the way the canvas names them. */
function edgeEndpoints(
  nodes: readonly FlowchartNode[],
  subgraphs: readonly FlowchartSubgraph[],
): ConnectorEndpointOption[] {
  // grouping only earns its keep once there is a second collection to tell apart
  const grouped = subgraphs.length > 0;
  return distinctNames([
    ...nodes.map((n) => ({ id: n.id as string, name: n.label, ...(grouped ? { group: "Nodes" } : {}) })),
    ...subgraphs.map((s) => ({ id: s.id as string, name: s.label, ...(grouped ? { group: "Subgraphs" } : {}) })),
  ]);
}

const SHAPE_GROUPS: readonly [FlowchartShapeInfo["group"], FlowchartShapeInfo[]][] = (
  ["Basic", "Process", "Data", "Flow", "Misc"] as const
).map((g) => [g, FLOWCHART_SHAPES.filter((s) => s.group === g)]);

const HEADS: readonly [FlowchartEdgeHead, string][] = [
  ["none", "None"],
  ["arrow", "Arrow"],
  ["circle", "Circle"],
  ["cross", "Cross"],
];

// Callbacks carry user intent only (ADR 0001) — the property window never
// sees the IR or the dispatcher, just the resolved element it edits.
// onEditStart/onEditEnd bracket a text-editing transaction so one focus
// session undoes as a single step.
export interface PropertyWindowProps {
  readonly element: FlowchartNode | FlowchartEdge | FlowchartSubgraph;
  /** Candidates for an edge's two ends — mermaid lets an edge attach to a
   * subgraph, so both collections are offered. */
  readonly nodes: readonly FlowchartNode[];
  readonly subgraphs: readonly FlowchartSubgraph[];
  /** Re-point ONE end; the refusal (self-loop, unknown end) is the editor's
   * to show, the same way every other rejection there is. */
  readonly onRetargetEdge: (end: "from" | "to", id: string) => void;
  readonly onSwapEdgeEnds: () => void;
  /** Select an end on the canvas, so a dense diagram can be walked from here. */
  readonly onSelectElement: (id: string) => void;
  readonly onChangeNodeLabel: (label: string) => void;
  readonly onChangeNodeShape: (shape: FlowchartNodeShape) => void;
  readonly onChangeEdgeLabel: (label: string) => void;
  readonly onChangeEdgeLine: (line: FlowchartLineStyle) => void;
  readonly onChangeEdgeHead: (which: "headStart" | "headEnd", head: FlowchartEdgeHead) => void;
  readonly onChangeEdgeLength: (length: number) => void;
  readonly onChangeSubgraphLabel: (label: string) => void;
  readonly onChangeSubgraphDirection: (direction: FlowchartDirection | null) => void;
  /** The diagram's `classDef`s — what the Class field offers to apply. */
  readonly classDefs: readonly FlowchartClassDef[];
  /** Replace a node's / subgraph's classes (edges have none). */
  readonly onSetClasses: (classes: readonly string[]) => void;
  /** null = unmark. */
  readonly onSetMark: (mark: FlowchartDiffMark | null) => void;
  /** Raw mermaid `style` text (`fill:#f00,stroke:#333`); "" clears. */
  readonly onChangeStyle: (style: string) => void;
  /** Move a node's / subgraph's own style into a new classDef `name` and
   * apply that class instead. */
  readonly onSaveStyleAsClass: (name: string) => void;
  readonly onDelete: () => void;
  readonly onEditStart: () => void;
  readonly onEditEnd: () => void;
}

function isNode(el: PropertyWindowProps["element"]): el is FlowchartNode {
  return "shape" in el;
}

function isSubgraph(el: PropertyWindowProps["element"]): el is FlowchartSubgraph {
  return !("shape" in el) && !("line" in el);
}

const MARKS = Object.keys(FLOWCHART_DIFF_MARKS) as FlowchartDiffMark[];

function markOf(el: PropertyWindowProps["element"]): FlowchartDiffMark | "" {
  if ("line" in el) return MARKS.find((m) => el.style === FLOWCHART_DIFF_EDGE_STYLES[m]) ?? "";
  return MARKS.find((m) => el.classes?.includes(m)) ?? "";
}

/** Before/after paint: a diff mark, any classDef of the diagram, or any
 * mermaid style by hand. */
function PaintFields(props: PropertyWindowProps) {
  const { element } = props;
  return (
    <>
      <label>
        Mark
        <select
          aria-label="Mark"
          value={markOf(element)}
          onChange={(e) => props.onSetMark(e.target.value === "" ? null : (e.target.value as FlowchartDiffMark))}
        >
          <option value="">(none)</option>
          <option value="added">Added</option>
          <option value="removed">Removed</option>
          <option value="changed">Changed</option>
        </select>
      </label>
      {!("line" in element) && (
        <ClassField classes={element.classes ?? []} classDefs={props.classDefs} onChange={props.onSetClasses} />
      )}
      <StyleField
        style={element.style ?? ""}
        target={"line" in element ? "line" : "shape"}
        onChange={props.onChangeStyle}
        onEditStart={props.onEditStart}
        onEditEnd={props.onEditEnd}
        saveAsClass={
          "line" in element ? undefined : { taken: props.classDefs.map((d) => d.name), onSave: props.onSaveStyleAsClass }
        }
      />
    </>
  );
}

export function PropertyWindow(props: PropertyWindowProps) {
  const { element, onEditStart, onEditEnd, onDelete } = props;

  if (isSubgraph(element)) {
    return (
      <div className="property-window">
        <h3>Subgraph</h3>
        <label>
          Label
          <input
            value={element.label}
            onFocus={onEditStart}
            onBlur={onEditEnd}
            onChange={(e) => props.onChangeSubgraphLabel(e.target.value)}
          />
        </label>
        <label>
          Direction
          <select
            aria-label="Subgraph direction"
            value={element.direction ?? ""}
            onChange={(e) =>
              props.onChangeSubgraphDirection(e.target.value === "" ? null : (e.target.value as FlowchartDirection))
            }
          >
            <option value="">(inherit)</option>
            <option value="TB">Top→Bottom</option>
            <option value="LR">Left→Right</option>
            <option value="BT">Bottom→Top</option>
            <option value="RL">Right→Left</option>
          </select>
        </label>
        <PaintFields {...props} />
        <button className="danger" onClick={onDelete}>
          Dissolve subgraph
        </button>
        <div className="hint">中のノードは残ります(親へ昇格)</div>
      </div>
    );
  }

  return (
    <div className="property-window">
      {isNode(element) ? (
        <>
          <h3>Node</h3>
          <label>
            Label
            <input
              value={element.label}
              onFocus={onEditStart}
              onBlur={onEditEnd}
              onChange={(e) => props.onChangeNodeLabel(e.target.value)}
            />
          </label>
          <label>
            Shape
            <select
              value={element.shape}
              onChange={(e) => props.onChangeNodeShape(e.target.value as FlowchartNodeShape)}
            >
              {SHAPE_GROUPS.map(([group, shapes]) => (
                <optgroup key={group} label={group}>
                  {shapes.map((s) => (
                    <option key={s.shape} value={s.shape}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <PaintFields {...props} />
        </>
      ) : (
        <>
          <h3>Edge</h3>
          {/* which two elements it joins is the one thing that identifies an
              edge when several run between the same pair */}
          <ConnectorEnds
            from={element.from as string}
            to={element.to as string}
            options={edgeEndpoints(props.nodes, props.subgraphs)}
            onChangeFrom={(id) => props.onRetargetEdge("from", id)}
            onChangeTo={(id) => props.onRetargetEdge("to", id)}
            onSwap={props.onSwapEdgeEnds}
            onSelectEndpoint={props.onSelectElement}
          />
          <label>
            Label
            <input
              aria-label="Edge label"
              value={element.label ?? ""}
              disabled={element.line === "invisible"}
              onFocus={onEditStart}
              onBlur={onEditEnd}
              onChange={(e) => props.onChangeEdgeLabel(e.target.value)}
            />
          </label>
          <label>
            Line
            <select
              aria-label="Edge line"
              value={element.line}
              onChange={(e) => props.onChangeEdgeLine(e.target.value as FlowchartLineStyle)}
            >
              <option value="solid">Solid</option>
              <option value="dotted">Dotted</option>
              <option value="thick">Thick</option>
              <option value="invisible">Invisible (layout only)</option>
            </select>
          </label>
          <label>
            Start head
            <select
              aria-label="Edge start head"
              value={element.headStart}
              disabled={element.line === "invisible"}
              onChange={(e) => props.onChangeEdgeHead("headStart", e.target.value as FlowchartEdgeHead)}
            >
              {HEADS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            End head
            <select
              aria-label="Edge end head"
              value={element.headEnd}
              disabled={element.line === "invisible"}
              onChange={(e) => props.onChangeEdgeHead("headEnd", e.target.value as FlowchartEdgeHead)}
            >
              {HEADS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Length
            <input
              aria-label="Edge length"
              type="number"
              min={1}
              max={9}
              value={element.length ?? 1}
              onChange={(e) => props.onChangeEdgeLength(Number(e.target.value))}
            />
          </label>
          {/* label and the two head selects are coupled to the line style: the
              reducer keeps the edge to what mermaid can spell, so say which
              way the coupling will pull before it pulls */}
          <div className="hint">
            {element.line === "invisible"
              ? "非表示リンク(~~~)はラベルもマーカーも持てないため、ラベルは消え、両端とも None に固定されます"
              : element.headStart === "none"
                ? "始点マーカーを選ぶと、終点も同じ形に揃います(mermaid は <--> / o--o / x--x のみ)"
                : "両端は同じ形に揃います。片方を変えるともう一方も追従します"}
          </div>
          <PaintFields {...props} />
        </>
      )}
      <button className="danger" onClick={onDelete}>
        Delete {isNode(element) ? "node" : "edge"}
      </button>
    </div>
  );
}
