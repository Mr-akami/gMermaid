import type { StateClassDef, StateDirection, StateNode, StateNote, StateNotePosition, StateTransition } from "@gmermaid/ir";
import { ConnectorEnds, distinctNames, type ConnectorEndpointOption } from "./ConnectorEnds";
import { ClassField, StyleField } from "./PaintControls";

/** What the canvas calls a state. `[*]` has no name in the text at all and a
 * `<<choice>>`/`<<fork>>`/`<<join>>` shows none, so those are named by role;
 * distinctNames then pins down which one when a diagram holds several. */
function stateEndName(s: StateNode): string {
  if (s.role === "start" || s.role === "end") return `[*] ${s.role}`;
  if (s.role !== "normal") return `<<${s.role}>>`;
  return s.label;
}

/** Every state is a legal transition end — including a composite and a `[*]`. */
function transitionEndpoints(states: readonly StateNode[]): ConnectorEndpointOption[] {
  return distinctNames(states.map((s) => ({ id: s.id as string, name: stateEndName(s) })));
}

export type StateSelection =
  | {
      kind: "state";
      state: StateNode;
      /** Concurrency regions the PARENT composite currently has (0 = the
       * state lives at the top level, where regions do not exist). */
      parentRegions: number;
      /** True when other states live inside this one — only then does a
       * per-block `direction` mean anything. */
      composite: boolean;
      /** Why this state takes no paint (`[*]`, pseudo-states, composites —
       * mermaid draws none on them), or undefined when it does. */
      styleRejection: string | undefined;
    }
  | { kind: "transition"; transition: StateTransition }
  | { kind: "note"; note: StateNote };

export interface StatePropertyWindowProps {
  readonly selection: StateSelection;
  /** Candidates for a transition's two ends: every state in the diagram. */
  readonly states: readonly StateNode[];
  /** Re-point ONE end; the refusal is the editor's to show, the same way
   * every other rejection there is. */
  readonly onRetargetTransition: (end: "from" | "to", id: string) => void;
  readonly onSwapTransitionEnds: () => void;
  /** Select an end on the canvas, so a dense diagram can be walked from here. */
  readonly onSelectElement: (id: string) => void;
  readonly onChangeStateLabel: (label: string) => void;
  /** `parentRegions` = a fresh region at the end. */
  readonly onChangeStateRegion: (region: number) => void;
  readonly onChangeStateDirection: (direction: StateDirection | null) => void;
  readonly onChangeTransitionLabel: (label: string) => void;
  readonly onChangeNoteText: (text: string) => void;
  readonly onChangeNotePosition: (position: StateNotePosition) => void;
  /** The diagram's `classDef`s — what the Class field offers to apply. */
  readonly classDefs: readonly StateClassDef[];
  readonly onSetStateClasses: (classes: readonly string[]) => void;
  /** Raw mermaid `style` text; "" clears. */
  readonly onChangeStateStyle: (style: string) => void;
  /** Move the state's own style into a new classDef `name` and apply it. */
  readonly onSaveStateStyleAsClass: (name: string) => void;
  readonly onDelete: () => void;
  readonly onEditStart: () => void;
  readonly onEditEnd: () => void;
}

const DIRECTIONS: readonly StateDirection[] = ["TB", "LR", "BT", "RL"];

export function StatePropertyWindow(props: StatePropertyWindowProps) {
  const { selection, onEditStart, onEditEnd } = props;
  return (
    <div className="property-window">
      {selection.kind === "state" ? (
        <>
          <h3>State</h3>
          {selection.state.role === "normal" ? (
            <label>
              Label
              <input
                value={selection.state.label}
                onFocus={onEditStart}
                onBlur={onEditEnd}
                onChange={(e) => props.onChangeStateLabel(e.target.value)}
              />
            </label>
          ) : (
            <div className="hint">{selection.state.role === "start" ? "start [*]" : "end [*]"}</div>
          )}
          {selection.parentRegions > 0 && (
            <label>
              Region
              <select
                aria-label="Region"
                value={selection.state.region ?? 0}
                onChange={(e) => props.onChangeStateRegion(Number(e.target.value))}
              >
                {Array.from({ length: selection.parentRegions }, (_, i) => (
                  <option key={i} value={i}>
                    Region {i + 1}
                  </option>
                ))}
                <option value={selection.parentRegions}>New region</option>
              </select>
            </label>
          )}
          {selection.composite && (
            <label>
              Block direction
              <select
                aria-label="Block direction"
                value={selection.state.direction ?? ""}
                onChange={(e) => props.onChangeStateDirection(e.target.value === "" ? null : (e.target.value as StateDirection))}
              >
                <option value="">Inherit</option>
                {DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selection.styleRejection === undefined ? (
            <>
              <ClassField
                classes={selection.state.classes ?? []}
                classDefs={props.classDefs}
                onChange={props.onSetStateClasses}
              />
              <StyleField
                style={selection.state.style ?? ""}
                onChange={props.onChangeStateStyle}
                onEditStart={onEditStart}
                onEditEnd={onEditEnd}
                saveAsClass={{ taken: props.classDefs.map((d) => d.name), onSave: props.onSaveStateStyleAsClass }}
              />
            </>
          ) : (
            selection.composite && <p className="hint">複合状態にはスタイルを付けられません(mermaid は枠に描画しません)</p>
          )}
        </>
      ) : selection.kind === "transition" ? (
        <>
          <h3>Transition</h3>
          {/* the two states it joins — the one thing that tells two
              transitions between the same pair apart */}
          <ConnectorEnds
            from={selection.transition.from as string}
            to={selection.transition.to as string}
            options={transitionEndpoints(props.states)}
            onChangeFrom={(id) => props.onRetargetTransition("from", id)}
            onChangeTo={(id) => props.onRetargetTransition("to", id)}
            onSwap={props.onSwapTransitionEnds}
            onSelectEndpoint={props.onSelectElement}
          />
          <label>
            Label
            <input
              value={selection.transition.label ?? ""}
              onFocus={onEditStart}
              onBlur={onEditEnd}
              onChange={(e) => props.onChangeTransitionLabel(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <h3>Note</h3>
          <label>
            Text
            {/* a textarea, because a note may span lines (`note … end note`) */}
            <textarea
              aria-label="Note text"
              rows={3}
              value={selection.note.text}
              onFocus={onEditStart}
              onBlur={onEditEnd}
              onChange={(e) => props.onChangeNoteText(e.target.value)}
            />
          </label>
          <label>
            Position
            <select value={selection.note.position} onChange={(e) => props.onChangeNotePosition(e.target.value as StateNotePosition)}>
              <option value="rightOf">Right of</option>
              <option value="leftOf">Left of</option>
            </select>
          </label>
        </>
      )}
      <button className="danger" onClick={props.onDelete}>
        Delete {selection.kind}
      </button>
    </div>
  );
}
