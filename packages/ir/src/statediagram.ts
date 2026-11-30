import type { NoteId, StateId, TransitionId } from "./ids";
import { parseFlowchartStyle, type FlowchartClassDef, type FlowchartPaint } from "./flowchart";
import type { StateMachineXState, StateNodeXState, StateTransitionXState } from "./xstateMeta";

// State diagrams (stateDiagram-v2): simple states, [*] start/end
// pseudo-states, <<choice>>/<<fork>>/<<join>>, composite states (a state is
// composite when other states name it as parent), concurrency regions (`--`
// inside a composite), per-block `direction`, notes and self-transitions.
// Paint (`classDef`, `class`, `:::`, `style`) is held for simple states only
// — mermaid draws none of it on [*] or a composite frame. `%%` comments are skipped on import —
// mermaid's own parser discards them too, so they cannot survive an IR round
// trip by design.

/** [*] is positional in mermaid text; in the IR it is a state with a role.
 * choice/fork/join arrive as `state id <<choice>>` etc. */
export type StateRole = "normal" | "start" | "end" | "choice" | "fork" | "join";

export type StateDirection = "TB" | "LR" | "BT" | "RL";

export interface StateNode {
  /** Mermaid identifies states by this id in the text — exchange identity,
   * so it must be mermaid-safe (see STATE_NAME_RE). */
  readonly id: StateId;
  /** Display text; codegen emits `state "label" as id` when it differs.
   * Only meaningful for role "normal" (incl. composites). */
  readonly label: string;
  readonly role: StateRole;
  /** Composite membership: the state whose block this one lives in. */
  readonly parent?: StateId;
  /** Concurrency region inside `parent` (0-based; absent = 0). Regions are
   * defined by their members: mermaid emits nothing for an empty region, so
   * an empty region cannot round-trip and the IR has no way to express one.
   * Indices are kept contiguous by the reducer. */
  readonly region?: number;
  /** `direction X` inside this state's block. Only emitted while the state
   * is composite. */
  readonly direction?: StateDirection;
  /** `class A cls` / `A:::cls`, in the order applied. Simple states only
   * (see stateStyleRejection). */
  readonly classes?: readonly string[];
  /** `style A fill:#f00,stroke:#333`, the text after the id. */
  readonly style?: string;
  /** XState-only detail (entry/exit actions, invoke, final/history/parallel
   * types …). Mermaid cannot spell any of it; see ADR 0002. */
  readonly xstate?: StateNodeXState;
}

export interface StateTransition {
  readonly id: TransitionId;
  readonly from: StateId;
  readonly to: StateId;
  readonly label?: string;
  /** XState-only detail of this transition (internal / reenter). The event,
   * guard and actions live in `label` as `EVENT [guard] / actions`. */
  readonly xstate?: StateTransitionXState;
}

export type StateNotePosition = "leftOf" | "rightOf";

export interface StateNote {
  readonly id: NoteId;
  readonly target: StateId;
  readonly position: StateNotePosition;
  /** `\n` separates lines; codegen switches to the `note … end note` block
   * form. Blank lines and per-line indentation do not survive a round trip
   * (mermaid statements are trimmed). */
  readonly text: string;
}

export interface StateIR {
  readonly kind: "state";
  /** absent = mermaid default (TB) */
  readonly direction?: StateDirection;
  readonly states: readonly StateNode[];
  readonly transitions: readonly StateTransition[];
  readonly notes: readonly StateNote[];
  /** `classDef name fill:…`. Absent = none. Always emitted at the top level:
   * mermaid ignores a classDef written inside a composite block. */
  readonly classDefs?: readonly StateClassDef[];
  /** Machine-level XState detail: the machine id, `context`, the verbatim
   * `setup({ … })` argument, and the root node's own actions. */
  readonly xstate?: StateMachineXState;
}

/** `classDef name fill:#f00,stroke:#333` — same shape as a flowchart's. */
export type StateClassDef = FlowchartClassDef;

export function emptyStateDiagram(): StateIR {
  return { kind: "state", states: [], transitions: [], notes: [] };
}

/** True when other states live inside this one. */
export function isCompositeState(ir: StateIR, id: StateId): boolean {
  return ir.states.some((s) => s.parent === id);
}

/** Number of concurrency regions a composite currently has (0 for a leaf). */
export function stateRegionCount(ir: StateIR, id: StateId): number {
  let max = -1;
  for (const s of ir.states) if (s.parent === id) max = Math.max(max, s.region ?? 0);
  return max + 1;
}

/** Why `id` cannot carry paint, or undefined when it can. Mermaid paints
 * only a simple state: `[*]` has no name to hang a class on, and a composite
 * frame takes the class but draws none of it. Pseudo-states (choice / fork /
 * join) are kept unstyled with them. */
export function stateStyleRejection(ir: StateIR, id: StateId): string | undefined {
  const s = ir.states.find((x) => x.id === id);
  if (s === undefined) return "unknown state";
  if (s.role === "start" || s.role === "end") return "[*] cannot be styled";
  if (s.role !== "normal") return `a ${s.role} state cannot be styled`;
  if (isCompositeState(ir, id)) return "a composite state cannot be styled (mermaid draws no paint on its frame)";
  return undefined;
}

/** A state's resolved paint: each class in order, then its own `style` —
 * the cascade mermaid applies. Undefined when nothing applies or the state
 * cannot be styled. */
export function statePaint(ir: StateIR, s: Pick<StateNode, "id" | "classes" | "style">): FlowchartPaint | undefined {
  if (s.classes === undefined && s.style === undefined) return undefined;
  if (stateStyleRejection(ir, s.id) !== undefined) return undefined;
  const defs = new Map((ir.classDefs ?? []).map((d) => [d.name, d.style]));
  const styles = [...(s.classes ?? []).map((n) => defs.get(n)), s.style].filter((x): x is string => x !== undefined);
  if (styles.length === 0) return undefined;
  return Object.assign({}, ...styles.map(parseFlowchartStyle)) as FlowchartPaint;
}
