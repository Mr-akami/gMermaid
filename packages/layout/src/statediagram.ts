import dagre from "@dagrejs/dagre";
import { statePaint, type FlowchartPaint, type NoteId, type StateDirection, type StateIR, type StateId, type StateNode, type StateRole, type TransitionId } from "@gmermaid/ir";
import { edgeLabelSize } from "./measurer";
import type { TextMeasurer } from "./measurer";
import type { Point, Rect } from "./result";
import { bboxOf, placeNote, placeSelfLoopLabel, selfLoopPoints } from "./compound";
import { collisionIndex, inflate, labelAnchor, labelRect, pathHitsRect, rectsOverlap } from "./collision";

const LABEL_STYLE = { fontSize: 14, fontFamily: "sans-serif" } as const;
const NOTE_STYLE = { fontSize: 12, fontFamily: "sans-serif" } as const;
/** A composite's title, as the renderer draws it: 12px bold, inset 10px. */
const TITLE_STYLE = { fontSize: 12, fontFamily: "sans-serif", bold: true } as const;
const TITLE_INSET = 10;
/** Clear space kept around an edge label, so two labels never touch. */
const LABEL_GAP = 3;
const PAD_X = 16;
const PAD_Y = 10;
const MIN_W = 60;
/** [*] start/end pseudo-states render as fixed-size circles. */
const PSEUDO_SIZE = 16;
const CHOICE_SIZE = 28;
/** fork/join bars: long side across the flow direction. */
const BAR_LONG = 56;
const BAR_SHORT = 8;
const NOTE_PAD = 8;
const NOTE_GAP = 14;
const NODE_SEP = 40;
const RANK_SEP = 50;
// visual breathing room around a composite; the extra top holds the title
const COMP_PAD = 8;
/** Height of the title band itself — where the separator line is drawn. */
export const COMPOSITE_TITLE_BAND = 24;
/** What the frame reserves above its members: the band plus the same
 * breathing room the other three sides get, so a child never sits against
 * the title. */
const COMP_TITLE_H = COMPOSITE_TITLE_BAND + COMP_PAD;
/** breathing room around a concurrency region band inside its composite */
const REGION_PAD = 6;
/** gap between two stacked concurrency regions */
const REGION_GAP = 18;

const regionOf = (s: { region?: number }): number => s.region ?? 0;
/** Synthetic cluster id for a region — layout-only, in a namespace the IR
 * cannot collide with (state ids reject `-`). */
const regionClusterId = (parent: StateId, index: number): string => `region-${parent}-${index}`;
/** Map key for "no parent" — state ids are never empty. */
const ROOT = "";

export interface StateBox {
  readonly id: StateId;
  readonly label: string;
  readonly role: StateRole;
  readonly rect: Rect;
  /** True when the box is a composite frame (drawn behind its children). */
  readonly composite: boolean;
  /** Nesting depth (0 = top level) — outer frames draw first. */
  readonly depth: number;
  /** Resolved classDef / style paint; simple states only. */
  readonly paint?: FlowchartPaint;
}

/** One concurrency region of a composite. Regions are layout-only: the IR
 * stores a region INDEX per member, never a container object. */
export interface StateRegionBand {
  readonly parent: StateId;
  readonly index: number;
  readonly rect: Rect;
}

/** Dashed `--` divider drawn between two adjacent regions. */
export interface RegionSeparator {
  readonly parent: StateId;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface TransitionPath {
  readonly id: TransitionId;
  readonly points: readonly Point[];
  readonly label?: string;
  readonly labelPos?: Point;
}

export interface StateNoteBox {
  readonly id: NoteId;
  readonly rect: Rect;
  readonly text: string;
  readonly anchor: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };
}

export interface StateLayout {
  readonly kind: "state";
  readonly size: { readonly w: number; readonly h: number };
  readonly states: readonly StateBox[];
  readonly transitions: readonly TransitionPath[];
  readonly notes: readonly StateNoteBox[];
  readonly regions: readonly StateRegionBand[];
  readonly regionSeparators: readonly RegionSeparator[];
}

/** A routed path in the coordinates of the container that produced it. */
interface RoutedEdge {
  points: Point[];
  labelPos?: Point;
}

/**
 * One container laid out on its own — the root diagram, or the inside of one
 * composite. Coordinates are local: the container's frame sits at (0,0).
 */
interface SubLayout {
  readonly w: number;
  readonly h: number;
  /** every descendant, not the container itself */
  readonly rects: Map<StateId, Rect>;
  readonly paths: Map<TransitionId, RoutedEdge>;
  readonly regions: StateRegionBand[];
  readonly separators: RegionSeparator[];
}

/** Sideways steps a nested connector may try before giving up on a clear lane. */
const LANE_STEP = 16;
const LANE_TRIES = 10;
/** Keep a lane off the frame's own border, so the line does not run along it. */
const LANE_INSET = 6;

/**
 * The connector for a transition between a composite and a state inside it.
 *
 * There is no container where those two are siblings, so dagre never routes
 * this edge and the layout draws it by hand. It used to be a straight drop
 * down the inner box's centre line from the frame's outer border — which runs
 * through everything stacked above that box, and, on the way in, straight
 * across the frame's own title. That is the arrow drawn over a state's label.
 *
 * Two changes fix it. The line leaves (or reaches) the frame at the INNER edge
 * of the title band, which is a border the frame already draws, so the title
 * is never on the route. And the lane is chosen rather than assumed: the
 * inner box's centre first, then stepping sideways, and the first lane that
 * clears every obstacle wins. A lane that misses the inner box elbows into its
 * side instead of its top. If nothing is clear the centre lane is kept — a
 * connector has to exist, and the old behaviour is the better fallback.
 */
function nestedConnector(frame: Rect, inner: Rect, outward: boolean, obstacles: readonly Rect[]): Point[] {
  const frameY = outward ? frame.y + COMPOSITE_TITLE_BAND : frame.y + frame.h;
  const innerY = outward ? inner.y : inner.y + inner.h;
  const innerMidY = inner.y + inner.h / 2;
  const centre = inner.x + inner.w / 2;
  const minX = frame.x + LANE_INSET;
  const maxX = frame.x + frame.w - LANE_INSET;
  // anything but the two boxes this connector joins
  const blocks = obstacles.filter((r) => r !== inner && r !== frame);
  const clear = (pts: readonly Point[]): boolean => !blocks.some((r) => pathHitsRect(pts, r));

  const straight = [
    { x: centre, y: frameY },
    { x: centre, y: innerY },
  ];
  // the frame's two gutters come last: they always exist, and a frame whose
  // members fill it end to end has no lane anywhere else
  const lanes: number[][] = [[centre]];
  for (let k = 1; k <= LANE_TRIES; k++) lanes.push([centre + k * LANE_STEP, centre - k * LANE_STEP]);
  lanes.push([minX, maxX]);
  for (const ring of lanes) {
    for (const lane of ring) {
      if (lane < minX || lane > maxX) continue;
      const onBox = lane > inner.x && lane < inner.x + inner.w;
      const side = lane <= inner.x ? inner.x : inner.x + inner.w;
      const pts = onBox
        ? [
            { x: lane, y: frameY },
            { x: lane, y: innerY },
          ]
        : [
            { x: lane, y: frameY },
            { x: lane, y: innerMidY },
            { x: side, y: innerMidY },
          ];
      if (clear(pts)) return outward ? pts : pts.toReversed();
    }
  }
  return outward ? straight : straight.toReversed();
}

/**
 * Points along the curve the renderer draws for `points` (the same d3-style
 * uniform B-spline as `edgePath`), in order from start to end.
 */
function splineSamples(points: readonly Point[], perSegment = 8): Point[] {
  const p = points;
  if (p.length < 3) {
    if (p.length < 2) return [...p];
    const out: Point[] = [];
    for (let i = 0; i <= perSegment; i++) {
      const t = i / perSegment;
      out.push({ x: p[0]!.x + (p[1]!.x - p[0]!.x) * t, y: p[0]!.y + (p[1]!.y - p[0]!.y) * t });
    }
    return out;
  }
  const lerp = (u: Point, v: Point, t: number): Point => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t });
  const cubic = (s0: Point, c1: Point, c2: Point, e: Point, t: number): Point => {
    const m = 1 - t;
    return {
      x: m * m * m * s0.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * e.x,
      y: m * m * m * s0.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * e.y,
    };
  };
  const out: Point[] = [p[0]!];
  let cur: Point = { x: (5 * p[0]!.x + p[1]!.x) / 6, y: (5 * p[0]!.y + p[1]!.y) / 6 };
  for (let i = 1; i < perSegment; i++) out.push(lerp(p[0]!, cur, i / perSegment));
  const beziers: [Point, Point, Point][] = [];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1]!;
    const b = p[i]!;
    const c = p[i + 1]!;
    beziers.push([
      { x: (2 * a.x + b.x) / 3, y: (2 * a.y + b.y) / 3 },
      { x: (a.x + 2 * b.x) / 3, y: (a.y + 2 * b.y) / 3 },
      { x: (a.x + 4 * b.x + c.x) / 6, y: (a.y + 4 * b.y + c.y) / 6 },
    ]);
  }
  const prev = p[p.length - 2]!;
  const last = p[p.length - 1]!;
  beziers.push([
    { x: (2 * prev.x + last.x) / 3, y: (2 * prev.y + last.y) / 3 },
    { x: (prev.x + 2 * last.x) / 3, y: (prev.y + 2 * last.y) / 3 },
    last,
  ]);
  for (const [c1, c2, e] of beziers) {
    for (let i = 0; i < perSegment; i++) out.push(cubic(cur, c1, c2, e, i / perSegment));
    cur = e;
  }
  out.push(last);
  return out;
}

/**
 * Where an edge label goes: on the curve the renderer actually draws, and
 * clear of every box and every other label.
 *
 * Dagre reserves the label's slot on a dummy point of the polyline, but the
 * renderer draws the polyline as a B-spline, which only reaches 2/3 of the
 * way toward an interior point: on a sharp detour the label is left hanging
 * far off the line it names (and reads as another edge's). So the label
 * starts at the spline's point nearest that slot and, when it would cover a
 * box or another label there, slides along its own curve to the nearest free
 * spot; `undefined` when the whole curve is taken. The route itself is never
 * bent toward the label — that makes the spline overshoot and hook back.
 */
function placeEdgeLabel(samples: readonly Point[], slot: Point, size: { w: number; h: number }, blocked: (r: Rect) => boolean): Point | undefined {
  if (samples.length === 0) return undefined;
  let k = 0;
  for (let i = 1; i < samples.length; i++) {
    if (Math.hypot(samples[i]!.x - slot.x, samples[i]!.y - slot.y) < Math.hypot(samples[k]!.x - slot.x, samples[k]!.y - slot.y)) k = i;
  }
  // nearest first, alternating either way along the curve; the two ends sit
  // on the boxes the edge joins, so they are skipped
  for (let d = 0; d < samples.length; d++) {
    for (const i of d === 0 ? [k] : [k - d, k + d]) {
      if (i <= 0 || i >= samples.length - 1) continue;
      if (!blocked(labelRect(samples[i]!, size))) return samples[i]!;
    }
  }
  return undefined;
}

export function layoutStateDiagram(ir: StateIR, measure: TextMeasurer): StateLayout {
  const byId = new Map<StateId, StateNode>(ir.states.map((s) => [s.id, s]));
  const childrenOf = new Map<string, StateNode[]>();
  for (const s of ir.states) {
    const key = s.parent ?? ROOT;
    childrenOf.set(key, [...(childrenOf.get(key) ?? []), s]);
  }
  const isComposite = (id: StateId): boolean => (childrenOf.get(id)?.length ?? 0) > 0;

  const depth = (s: StateNode): number => {
    let d = 0;
    let cur = s.parent;
    while (cur !== undefined) {
      d += 1;
      cur = byId.get(cur)?.parent;
    }
    return d;
  };

  for (const t of ir.transitions) {
    if (!byId.has(t.from) || !byId.has(t.to)) {
      throw new Error(`layoutStateDiagram: transition ${t.id} references a missing state`);
    }
  }

  // Which container a transition belongs to: the deepest composite (or the
  // root) that holds both ends. Inside it the edge runs between the two DIRECT
  // children that contain the ends, so an edge reaching into a composite ends
  // on that composite's box — dagre does the clipping by itself, because the
  // box is a real node here rather than a cluster.
  const containersOf = (id: StateId): (StateId | undefined)[] => {
    const chain: (StateId | undefined)[] = [];
    let cur = byId.get(id)?.parent;
    while (cur !== undefined) {
      chain.push(cur);
      cur = byId.get(cur)?.parent;
    }
    chain.push(undefined);
    return chain;
  };
  const liftTo = (id: StateId, container: StateId | undefined): StateId => {
    let cur = id;
    while (byId.get(cur)?.parent !== container) cur = byId.get(cur)!.parent!;
    return cur;
  };

  interface PlacedEdge {
    readonly id: TransitionId;
    readonly label?: string;
    readonly from: StateId;
    readonly to: StateId;
  }
  const edgesIn = new Map<string, PlacedEdge[]>();
  /** Transitions between a composite and something inside it: there is no
   * container where the two are siblings, so they are drawn by hand.
   * `outward` = the edge leaves the enclosing frame for a box inside it. */
  const nested = new Map<TransitionId, boolean>();
  for (const t of ir.transitions) {
    if (t.from === t.to) continue; // self-transition: a detour drawn afterwards
    const outer = containersOf(t.to);
    const container = containersOf(t.from).find((c) => outer.includes(c));
    const from = liftTo(t.from, container);
    const to = liftTo(t.to, container);
    if (from === to) {
      nested.set(t.id, containersOf(t.to).includes(t.from));
      continue;
    }
    const key = container ?? ROOT;
    edgesIn.set(key, [...(edgesIn.get(key) ?? []), { id: t.id, from, to, ...(t.label !== undefined ? { label: t.label } : {}) }]);
  }

  const leafSize = (s: StateNode, horizontal: boolean): { width: number; height: number } => {
    if (s.role === "start" || s.role === "end") return { width: PSEUDO_SIZE, height: PSEUDO_SIZE };
    if (s.role === "choice") return { width: CHOICE_SIZE, height: CHOICE_SIZE };
    if (s.role === "fork" || s.role === "join") {
      return { width: horizontal ? BAR_SHORT : BAR_LONG, height: horizontal ? BAR_LONG : BAR_SHORT };
    }
    const m = measure.measure(s.label, LABEL_STYLE);
    return { width: Math.max(MIN_W, m.w + PAD_X * 2), height: m.h + PAD_Y * 2 };
  };

  /**
   * Lay out everything directly inside `container` (undefined = the diagram)
   * in a dagre graph of its own, innermost first. A composite child enters as
   * a single node the size of its finished contents, so dagre never sees a
   * cluster more than one level deep and the rank separation stops growing
   * with nesting depth. The private graph is also what lets a composite honour
   * its own `direction`.
   */
  const layoutContainer = (container: StateId | undefined, dir: StateDirection): SubLayout => {
    const kids = childrenOf.get(container ?? ROOT) ?? [];
    const horizontal = dir === "LR" || dir === "RL";
    const g = new dagre.graphlib.Graph({ multigraph: true, compound: true });
    g.setGraph({ rankdir: dir, nodesep: NODE_SEP, ranksep: RANK_SEP });
    g.setDefaultEdgeLabel(() => ({}));

    const subs = new Map<StateId, SubLayout>();
    for (const k of kids) {
      if (isComposite(k.id)) {
        const sub = layoutContainer(k.id, k.direction ?? dir);
        subs.set(k.id, sub);
        g.setNode(k.id, { width: sub.w, height: sub.h });
      } else {
        g.setNode(k.id, leafSize(k, horizontal));
      }
    }

    // A concurrency region becomes a synthetic dagre cluster. It is the only
    // cluster this graph ever has: composites are plain nodes here.
    const regionIndices = [...new Set(kids.map(regionOf))].toSorted((a, b) => a - b);
    const banded = container !== undefined && regionIndices.length > 1;
    if (banded) {
      for (const index of regionIndices) {
        g.setNode(regionClusterId(container, index), {});
      }
      for (const k of kids) g.setParent(k.id, regionClusterId(container, regionOf(k)));
    }

    const edges = edgesIn.get(container ?? ROOT) ?? [];
    for (const e of edges) g.setEdge(e.from, e.to, edgeLabelSize(e.label, measure, LABEL_STYLE), e.id);

    // Regions stack along the flow axis: an invisible, zero-weight edge between
    // consecutive region members is the only lever dagre offers for ordering
    // sibling clusters.
    if (banded) {
      for (let i = 1; i < regionIndices.length; i++) {
        const a = kids.find((k) => regionOf(k) === regionIndices[i - 1]);
        const b = kids.find((k) => regionOf(k) === regionIndices[i]);
        if (a && b) g.setEdge(a.id, b.id, { weight: 0 }, `region-order-${container}-${i}`);
      }
    }

    dagre.layout(g);

    const local = new Map<StateId, Rect>();
    for (const k of kids) {
      const p = g.node(k.id);
      local.set(k.id, { x: p.x - p.width / 2, y: p.y - p.height / 2, w: p.width, h: p.height });
    }

    // Dagre ranks sibling clusters freely, so two regions of one composite can
    // land side by side and overlap. Push them apart along the flow axis and
    // remember the delta, which the edge paths need too.
    const moved = new Map<StateId, Point>();
    if (banded) {
      const membersOf = (index: number) => kids.filter((k) => regionOf(k) === index).map((k) => k.id);
      for (let i = 1; i < regionIndices.length; i++) {
        const prev = bboxOf(membersOf(regionIndices[i - 1]!).map((id) => local.get(id)!));
        const cur = bboxOf(membersOf(regionIndices[i]!).map((id) => local.get(id)!));
        const delta = horizontal ? prev.x + prev.w + REGION_GAP - cur.x : prev.y + prev.h + REGION_GAP - cur.y;
        if (delta <= 0) continue;
        for (const id of membersOf(regionIndices[i]!)) {
          const r = local.get(id)!;
          const d = horizontal ? { x: delta, y: 0 } : { x: 0, y: delta };
          local.set(id, { ...r, x: r.x + d.x, y: r.y + d.y });
          moved.set(id, d);
        }
      }
    }

    const paths = new Map<TransitionId, RoutedEdge>();
    for (const e of edges) {
      const dagreEdge = g.edge(e.from, e.to, e.id);
      let points: Point[] = dagreEdge.points.map((p: { x: number; y: number }) => ({ x: p.x, y: p.y }));
      // a region shift moved the endpoints out from under dagre's route: carry
      // the whole path when both ends moved together, otherwise just re-attach
      // the moved end (the elbow in between stays where dagre put it)
      const fromShift = moved.get(e.from);
      const toShift = moved.get(e.to);
      const same = fromShift !== undefined && toShift !== undefined && fromShift.x === toShift.x && fromShift.y === toShift.y;
      if (same) points = points.map((p) => ({ x: p.x + fromShift.x, y: p.y + fromShift.y }));
      else {
        if (fromShift) points[0] = { x: points[0]!.x + fromShift.x, y: points[0]!.y + fromShift.y };
        if (toShift) points[points.length - 1] = { x: points.at(-1)!.x + toShift.x, y: points.at(-1)!.y + toShift.y };
      }
      const mid = points[Math.floor(points.length / 2)]!;
      const labelPos =
        typeof dagreEdge.x === "number" && typeof dagreEdge.y === "number"
          ? { x: dagreEdge.x + (same && fromShift ? fromShift.x : 0), y: dagreEdge.y + (same && fromShift ? fromShift.y : 0) }
          : { x: mid.x, y: mid.y - 6 };
      paths.set(e.id, { points, ...(e.label !== undefined ? { labelPos } : {}) });
    }

    // Labels onto their drawn curves (see `placeEdgeLabel`). Every dagre slot
    // not yet given up stays reserved, so falling back to it is always free.
    const labelled = edges.filter((e) => e.label !== undefined && paths.get(e.id)?.labelPos !== undefined);
    const sizeOf = new Map(labelled.map((e) => [e.id, measure.measure(e.label!, NOTE_STYLE)]));
    const nodeRects = kids.map((k) => local.get(k.id)!);
    const curves = new Map(edges.map((e) => [e.id, splineSamples(paths.get(e.id)!.points)]));
    const taken = new Map(labelled.map((e) => [e.id, inflate(labelRect(paths.get(e.id)!.labelPos!, sizeOf.get(e.id)!), LABEL_GAP)]));
    const blockedFor = (id: TransitionId) => (r: Rect): boolean => {
      const pad = inflate(r, LABEL_GAP);
      if (nodeRects.some((n) => rectsOverlap(pad, n))) return true;
      for (const [other, l] of taken) if (other !== id && rectsOverlap(pad, l)) return true;
      return false;
    };
    // every OTHER edge's drawn curve: a label on a crossing reads as
    // belonging to whichever line runs through it
    const crossesEdge = (id: TransitionId, r: Rect): boolean => {
      for (const [other, curve] of curves) if (other !== id && pathHitsRect(curve, r)) return true;
      return false;
    };
    const settle = (e: (typeof labelled)[number], at: Point): void => {
      const p = paths.get(e.id)!;
      taken.set(e.id, inflate(labelRect(at, sizeOf.get(e.id)!), LABEL_GAP));
      paths.set(e.id, { ...p, labelPos: at });
    };
    // pass 1: the nearest free spot on the label's own curve
    for (const e of labelled) {
      const p = paths.get(e.id)!;
      const at = placeEdgeLabel(curves.get(e.id)!, p.labelPos!, sizeOf.get(e.id)!, blockedFor(e.id));
      if (at !== undefined) settle(e, at);
    }
    // pass 2: a label that landed on another edge moves along its curve to a
    // spot that is ALSO off every other edge, if there is one. Done after
    // everyone has a place, so a label wandering off to dodge a line can
    // never take the spot another label needed.
    for (const e of labelled) {
      const p = paths.get(e.id)!;
      const size = sizeOf.get(e.id)!;
      if (!crossesEdge(e.id, labelRect(p.labelPos!, size))) continue;
      const blocked = blockedFor(e.id);
      const at = placeEdgeLabel(curves.get(e.id)!, p.labelPos!, size, (r) => blocked(r) || crossesEdge(e.id, r));
      if (at !== undefined) settle(e, at);
    }

    // The frame wraps its DIRECT children — a composite child by its finished
    // box, not by the leaves inside it — so every level insets by its own
    // padding and its title band stays clear.
    // Its routes and their labels too: dagre bends an edge wide around the
    // members (and a label hangs off it), and a frame that ignored them let
    // an inner transition run outside the box it belongs to.
    const graph = g.graph();
    const boxes = kids.map((k) => local.get(k.id)!);
    for (const e of edges) {
      const p = paths.get(e.id)!;
      for (const q of p.points) boxes.push({ x: q.x, y: q.y, w: 0, h: 0 });
      if (e.label !== undefined && p.labelPos !== undefined) boxes.push(labelRect(p.labelPos, measure.measure(e.label, NOTE_STYLE)));
    }
    const fitted = boxes.length > 0 ? bboxOf(boxes) : { x: 0, y: 0, w: 0, h: 0 };
    const framed = container !== undefined;
    // ...and its own title, which is drawn on the frame's top border
    const titleW = framed ? measure.measure(byId.get(container)!.label, TITLE_STYLE).w + TITLE_INSET * 2 - COMP_PAD * 2 : 0;
    const inner = fitted.w >= titleW ? fitted : { ...fitted, x: fitted.x - (titleW - fitted.w) / 2, w: titleW };
    const offX = framed ? COMP_PAD - inner.x : 0;
    const offY = framed ? COMP_TITLE_H - inner.y : 0;
    const w = framed
      ? inner.w + COMP_PAD * 2
      : graph.width !== undefined && Number.isFinite(graph.width)
        ? graph.width
        : 200;
    const h = framed
      ? inner.h + COMP_TITLE_H + COMP_PAD
      : graph.height !== undefined && Number.isFinite(graph.height)
        ? graph.height
        : 100;

    const rects = new Map<StateId, Rect>();
    const regions: StateRegionBand[] = [];
    const separators: RegionSeparator[] = [];
    const placed = new Map<StateId, Rect>();
    for (const k of kids) {
      const r = local.get(k.id)!;
      placed.set(k.id, { ...r, x: r.x + offX, y: r.y + offY });
    }

    if (banded) {
      const bands = regionIndices.map((index) => {
        const box = bboxOf(kids.filter((k) => regionOf(k) === index).map((k) => placed.get(k.id)!));
        // the band spans the frame across the flow axis, so the `--` divider
        // reaches both borders the way mermaid draws it
        const rect = horizontal
          ? { x: box.x - REGION_PAD, y: COMPOSITE_TITLE_BAND, w: box.w + REGION_PAD * 2, h: h - COMPOSITE_TITLE_BAND }
          : { x: 0, y: box.y - REGION_PAD, w, h: box.h + REGION_PAD * 2 };
        return { parent: container!, index, rect };
      });
      regions.push(...bands);
      for (let i = 1; i < bands.length; i++) {
        const prev = bands[i - 1]!.rect;
        const next = bands[i]!.rect;
        if (horizontal) {
          const x = (prev.x + prev.w + next.x) / 2;
          separators.push({ parent: container!, x1: x, y1: COMPOSITE_TITLE_BAND, x2: x, y2: h });
        } else {
          const y = (prev.y + prev.h + next.y) / 2;
          separators.push({ parent: container!, x1: 0, y1: y, x2: w, y2: y });
        }
      }
    }

    for (const [id, p] of paths) {
      paths.set(id, {
        points: p.points.map((q) => ({ x: q.x + offX, y: q.y + offY })),
        ...(p.labelPos ? { labelPos: { x: p.labelPos.x + offX, y: p.labelPos.y + offY } } : {}),
      });
    }

    // paste each composite child's own layout in behind its box
    for (const k of kids) {
      const box = placed.get(k.id)!;
      rects.set(k.id, box);
      const sub = subs.get(k.id);
      if (!sub) continue;
      for (const [id, r] of sub.rects) rects.set(id, { ...r, x: r.x + box.x, y: r.y + box.y });
      for (const [id, p] of sub.paths) {
        paths.set(id, {
          points: p.points.map((q) => ({ x: q.x + box.x, y: q.y + box.y })),
          ...(p.labelPos ? { labelPos: { x: p.labelPos.x + box.x, y: p.labelPos.y + box.y } } : {}),
        });
      }
      for (const b of sub.regions) regions.push({ ...b, rect: { ...b.rect, x: b.rect.x + box.x, y: b.rect.y + box.y } });
      for (const s of sub.separators) {
        separators.push({ ...s, x1: s.x1 + box.x, y1: s.y1 + box.y, x2: s.x2 + box.x, y2: s.y2 + box.y });
      }
    }

    return { w, h, rects, paths, regions, separators };
  };

  const root = layoutContainer(undefined, ir.direction ?? "TB");
  const rectOf = root.rects;

  const states: StateBox[] = ir.states.map((s) => {
    const paint = statePaint(ir, s);
    return {
      id: s.id,
      label: s.label,
      role: s.role,
      rect: rectOf.get(s.id)!,
      composite: isComposite(s.id),
      depth: depth(s),
      ...(paint !== undefined ? { paint } : {}),
    };
  });

  const leafRects = states.filter((s) => !s.composite).map((s) => s.rect);
  /** A composite's title band — the strip its label is drawn in. The rest of
   * a frame's interior is fair game (a note on an inner state belongs inside
   * the frame), but nothing may land on the title. */
  const titleBands: Rect[] = states
    .filter((s) => s.composite)
    .map((s) => ({ x: s.rect.x, y: s.rect.y, w: s.rect.w, h: COMPOSITE_TITLE_BAND }));

  // Everything drawn so far, boxes and routes alike: dagre kept its own edge
  // labels clear, but every box placed from here on — a note, a self-loop
  // label — has to keep clear of the routes too, or it lands on an arrow.
  const taken = collisionIndex([...leafRects, ...titleBands]);
  for (const t of ir.transitions) {
    const routed = root.paths.get(t.id);
    if (routed === undefined) continue;
    taken.addPath(routed.points);
    if (t.label !== undefined && routed.labelPos !== undefined) {
      taken.add(labelRect(routed.labelPos, measure.measure(t.label, LABEL_STYLE)));
    }
  }

  // Hand-drawn geometry dagre never saw, routed before the notes so a note
  // cannot land on it. Self-loop LABELS still wait until the notes are down —
  // a label has more freedom to move than a note does.
  const selfCount = new Map<StateId, number>();
  const handDrawn = new Map<TransitionId, Point[]>();
  for (const t of ir.transitions) {
    if (t.from === t.to) {
      const k = selfCount.get(t.from) ?? 0;
      selfCount.set(t.from, k + 1);
      handDrawn.set(t.id, selfLoopPoints(rectOf.get(t.from)!, k));
    } else if (nested.has(t.id)) {
      // `outward` = the frame is the FROM end; inward, the frame is the TO end
      const outward = nested.get(t.id)!;
      const from = rectOf.get(t.from)!;
      const to = rectOf.get(t.to)!;
      handDrawn.set(
        t.id,
        nestedConnector(outward ? from : to, outward ? to : from, outward, [...leafRects, ...titleBands]),
      );
    }
  }
  for (const points of handDrawn.values()) taken.addPath(points);

  // Notes sit beside their target, outside the dagre graph — but only if
  // "beside" is free; `placeNote` wanders when it is not (see its comment for
  // how far, and why that is the right trade).
  const notes: StateNoteBox[] = [];
  for (const n of ir.notes) {
    const target = rectOf.get(n.target);
    if (!target) continue;
    // multi-line note text: widest line decides the width, the line count
    // the height (the renderer draws one tspan per line)
    const textLines = n.text.split("\n");
    const measured = textLines.map((l) => measure.measure(l, NOTE_STYLE));
    const w = Math.max(...measured.map((m) => m.w)) + NOTE_PAD * 2;
    const lineH = measured[0]!.h;
    const h = Math.max(26, lineH * textLines.length + NOTE_PAD * 2);
    const spot = placeNote(taken, target, { w, h }, n.position === "rightOf" ? "right" : "left", NOTE_GAP);
    notes.push({ id: n.id, rect: spot.rect, text: n.text, anchor: spot.anchor });
  }

  let selfMaxRight = 0;
  const transitions: TransitionPath[] = ir.transitions.map((t) => {
    // self-loops and nested connectors were routed above; everything else is
    // the route dagre laid down
    const hand = handDrawn.get(t.id);
    if (t.from === t.to) {
      const points = hand!;
      const rect = rectOf.get(t.from)!;
      const reach = points[1]!.x;
      const cy = points[1]!.y + (points[2]!.y - points[1]!.y) / 2;
      if (t.label === undefined) {
        selfMaxRight = Math.max(selfMaxRight, reach);
        return { id: t.id, points };
      }
      const spot = placeSelfLoopLabel(taken, rect, reach, cy, measure.measure(t.label, NOTE_STYLE));
      selfMaxRight = Math.max(selfMaxRight, spot.right + 6);
      return { id: t.id, points, label: t.label, labelPos: spot.labelPos };
    }
    if (hand !== undefined) {
      const points = hand;
      // nested connector: its label hangs off the lane it ended up running in,
      // on whichever side of the lane is free — the run goes past the frame's
      // other members, so the obvious spot is often one of them
      if (t.label === undefined) return { id: t.id, points };
      const lane = points[0]!;
      const last = points.at(-1)!;
      const m = measure.measure(t.label, NOTE_STYLE);
      const midY = (lane.y + last.y) / 2;
      const candidates: Rect[] = [];
      for (const step of [0, -1, 1, -2, 2]) {
        const y = midY + step * (m.h + 6);
        for (const cx of [lane.x + 6 + m.w / 2, lane.x - 6 - m.w / 2]) {
          candidates.push(labelRect({ x: cx, y }, m));
        }
      }
      return { id: t.id, points, label: t.label, labelPos: labelAnchor(taken.place(candidates).rect) };
    }
    const routed = root.paths.get(t.id)!;
    return {
      id: t.id,
      points: routed.points,
      ...(t.label !== undefined ? { label: t.label, labelPos: routed.labelPos! } : {}),
    };
  });

  // self-loop detours (and their labels) stick out past dagre's extent
  let w = Math.max(root.w, selfMaxRight);
  let h = root.h;
  for (const s of states) {
    w = Math.max(w, s.rect.x + s.rect.w);
    h = Math.max(h, s.rect.y + s.rect.h);
  }
  for (const n of notes) {
    w = Math.max(w, n.rect.x + n.rect.w);
    h = Math.max(h, n.rect.y + n.rect.h);
  }
  return { kind: "state", size: { w, h }, states, transitions, notes, regions: root.regions, regionSeparators: root.separators };
}
