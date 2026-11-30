// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import type {
  ActivationId,
  BoxId,
  BranchId,
  ClassIR,
  ClassId,
  EdgeId,
  FlowchartEdge,
  FlowchartIR,
  FragmentId,
  GanttIR,
  JourneyIR,
  LifecycleId,
  LifelineId,
  MessageId,
  MindmapIR,
  MindmapNodeId,
  NamespaceId,
  NodeId,
  NoteId,
  QuadrantIR,
  QuadrantPointId,
  RelationId,
  SectionId,
  RequirementIR,
  ErIR,
  SequenceIR,
  StateIR,
  TaskId,
  TimelineIR,
  TransitionId,
  UsecaseIR,
  ArchitectureIR,
} from "@gmermaid/ir";
import { FLOWCHART_SHAPES } from "@gmermaid/ir";
import mermaid from "mermaid";
import { flowchartToMermaid } from "./flowchart";
import { classToMermaid } from "./classdiagram";
import { ganttToMermaid } from "./gantt";
import { journeyToMermaid } from "./journey";
import { mindmapToMermaid } from "./mindmap";
import { erToMermaid } from "./er";
import { quadrantToMermaid } from "./quadrant";
import { requirementToMermaid } from "./requirement";
import { sequenceToMermaid } from "./sequence";
import { stateToMermaid } from "./statediagram";
import { timelineToMermaid } from "./timeline";
import { usecaseToMermaid } from "./usecase";
import { architectureToMermaid } from "./architecture";

// C4: our codegen output must be accepted by the REAL mermaid.js parser —
// the in-repo parser round trips prove self-consistency, not dialect
// compatibility. Runs under jsdom because mermaid touches the DOM on init.

beforeAll(() => {
  mermaid.initialize({ startOnLoad: false });
});

async function expectMermaidAccepts(code: string): Promise<void> {
  await expect(mermaid.parse(code), code).resolves.toBeTruthy();
}

const N = (s: string) => s as NodeId;
const L = (s: string) => s as LifelineId;
const S = (s: string) => s as import("@gmermaid/ir").StateId;
const Q = (s: string) => s as import("@gmermaid/ir").RequirementId;
const EL = (s: string) => s as import("@gmermaid/ir").ElementId;
const G = (s: string) => s as import("@gmermaid/ir").SubgraphId;
const TS = (s: string) => s as SectionId;
const TP = (s: string) => s as import("@gmermaid/ir").PeriodId;
const TE = (s: string) => s as import("@gmermaid/ir").EventId;
const MM = (s: string) => s as MindmapNodeId;

describe("mermaid.js accepts generated flowcharts", () => {
  const base: FlowchartIR = {
    kind: "flowchart",
  subgraphs: [],
    direction: "TB",
    nodes: [
      { id: N("a"), label: "Start", shape: "rounded" },
      { id: N("b"), label: "Really? \"quoted\" & <b>html</b> #hash", shape: "diamond" },
      { id: N("c"), label: "multi\nline", shape: "stadium" },
    ],
    edges: [
      { id: "e1" as EdgeId, from: N("a"), to: N("b"), line: "solid", headStart: "none", headEnd: "arrow", label: "plain" },
      // the |"…"| form must survive labels containing the delimiter itself
      { id: "e2" as EdgeId, from: N("b"), to: N("c"), line: "dotted", headStart: "none", headEnd: "arrow", label: "a|b | c" },
      { id: "e3" as EdgeId, from: N("c"), to: N("a"), line: "thick", headStart: "none", headEnd: "arrow", label: 'quote " and #' },
    ],
  };

  it("parses shapes, escaped labels and every arrow type", async () => {
    await expectMermaidAccepts(flowchartToMermaid(base));
  });

  it("parses every extended node shape and the invisible link", async () => {
    const shapes = [
      "subroutine",
      "cylinder",
      "hexagon",
      "asymmetric",
      "doubleCircle",
      "parallelogram",
      "parallelogramAlt",
      "trapezoid",
      "trapezoidAlt",
    ] as const;
    const ir: FlowchartIR = {
      kind: "flowchart",
  subgraphs: [],
      direction: "TB",
      nodes: shapes.map((shape, i) => ({ id: N(`n${i}`), label: `shape ${shape}`, shape })),
      edges: [
        { id: "e1" as EdgeId, from: N("n0"), to: N("n1"), line: "invisible", headStart: "none", headEnd: "none" },
        { id: "e2" as EdgeId, from: N("n1"), to: N("n2"), line: "solid", headStart: "none", headEnd: "none", label: "still visible" },
      ],
    };
    await expectMermaidAccepts(flowchartToMermaid(ir));
  });

  it("parses nested subgraphs, per-subgraph direction and edges to a subgraph", async () => {
    const ir: FlowchartIR = {
      kind: "flowchart",
      direction: "TB",
      nodes: [
        { id: N("a"), label: "A & <b> #1", shape: "rect", parent: G("s1") },
        { id: N("b"), label: "B", shape: "rounded", parent: G("s2") },
        { id: N("c"), label: "C", shape: "rect" },
      ],
      edges: [
        { id: "e1" as EdgeId, from: N("c"), to: G("s1"), line: "solid", headStart: "none", headEnd: "arrow", label: "into the group" },
        { id: "e2" as EdgeId, from: N("a"), to: N("b"), line: "dotted", headStart: "none", headEnd: "arrow" },
      ],
      subgraphs: [
        { id: G("s1"), label: "Group \"one\"", direction: "LR" },
        { id: G("s2"), label: "Inner", parent: G("s1") },
      ],
    };
    await expectMermaidAccepts(flowchartToMermaid(ir));
  });

  it("parses edge labels containing pipes inside the |\"…\"| form", async () => {
    // isolate the pipe case so a failure names the actual suspect
    const ir: FlowchartIR = {
      ...base,
      nodes: base.nodes.slice(0, 2),
      edges: [{ id: "e2" as EdgeId, from: N("a"), to: N("b"), line: "solid", headStart: "none", headEnd: "arrow", label: "min|max" }],
    };
    const code = flowchartToMermaid(ir);
    // a literal `|` would close the label slot, so it travels as an entity
    expect(code).toContain('|"min#124;max"|');
    await expectMermaidAccepts(code);
  });

  it("parses every `@{ shape: … }` name we emit", async () => {
    // one diagram per shape: a bad name must point at the shape that broke
    for (const info of FLOWCHART_SHAPES) {
      const ir: FlowchartIR = {
        kind: "flowchart",
        subgraphs: [],
        direction: "TB",
        nodes: [
          { id: N("a"), label: `shape ${info.shape}`, shape: info.shape },
          { id: N("b"), label: "other", shape: "rect" },
        ],
        edges: [{ id: "e1" as EdgeId, from: N("a"), to: N("b"), line: "solid", headStart: "none", headEnd: "arrow" }],
      };
      await expectMermaidAccepts(flowchartToMermaid(ir));
    }
  });

  it("parses every line style × head pair and the extra-length links", async () => {
    const lines = ["solid", "dotted", "thick", "invisible"] as const;
    const heads = ["none", "arrow", "circle", "cross"] as const;
    const edges: FlowchartEdge[] = [];
    let i = 0;
    for (const line of lines) {
      for (const headEnd of heads) {
        for (const headStart of heads) {
          for (const length of [1, 2, 3]) {
            i += 1;
            edges.push({
              id: `e${i}` as EdgeId,
              from: N("a"),
              to: N("b"),
              line,
              headStart,
              headEnd,
              ...(length > 1 ? { length } : {}),
            });
          }
        }
      }
    }
    const ir: FlowchartIR = {
      kind: "flowchart",
      subgraphs: [],
      direction: "TB",
      nodes: [
        { id: N("a"), label: "A", shape: "rect" },
        { id: N("b"), label: "B", shape: "rect" },
      ],
      edges,
    };
    await expectMermaidAccepts(flowchartToMermaid(ir));
  });
});

const CL = (s: string) => s as ClassId;
const REL = (s: string) => s as RelationId;

describe("mermaid.js accepts generated class diagrams", () => {
  it("parses classes, members, annotations and every relation shape", async () => {
    const ir: ClassIR = {
      kind: "class",
      classes: [
        {
          id: CL("Animal"),
          name: "Animal",
          stereotypes: ["abstract", "living"],
          attributes: [
            { name: "name", type: "String", visibility: "protected" },
            { name: "count", type: "int", visibility: "private", static: true },
          ],
          methods: [
            { name: "speak", params: "loud: bool", type: "String", visibility: "public" },
            { name: "breathe", params: "", visibility: "public", abstract: true },
            { name: "make", params: "", type: "Animal", visibility: "public", static: true },
          ],
        },
        { id: CL("Dog"), name: "Dog", stereotypes: [], attributes: [], methods: [] },
      ],
      relations: [
        // forward, reversed and two-way spellings of every head
        { id: REL("r1"), from: CL("Dog"), to: CL("Animal"), line: "solid", headFrom: "none", headTo: "inheritance" },
        { id: REL("r2"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "inheritance", headTo: "none" },
        { id: REL("r3"), from: CL("Dog"), to: CL("Dog"), line: "solid", headFrom: "none", headTo: "arrow", label: "parent", fromCardinality: "1", toCardinality: "0..1" },
        { id: REL("r4"), from: CL("Animal"), to: CL("Dog"), line: "dashed", headFrom: "none", headTo: "arrow" },
        { id: REL("r5"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "composition", headTo: "composition" },
        { id: REL("r6"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "aggregation", headTo: "none" },
        { id: REL("r7"), from: CL("Animal"), to: CL("Dog"), line: "dashed", headFrom: "inheritance", headTo: "inheritance" },
        { id: REL("r8"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "none", headTo: "none" },
        { id: REL("r9"), from: CL("Animal"), to: CL("Dog"), line: "dashed", headFrom: "arrow", headTo: "arrow" },
        { id: REL("r10"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "none", headTo: "lollipop" },
        { id: REL("r11"), from: CL("Animal"), to: CL("Dog"), line: "solid", headFrom: "lollipop", headTo: "none" },
      ],
      notes: [],
      namespaces: [],
    };
    await expectMermaidAccepts(classToMermaid(ir));
  });

  it("parses labels, backtick names, generics, notes and namespaces", async () => {
    const ir: ClassIR = {
      kind: "class",
      direction: "LR",
      classes: [
        { id: CL("Square"), name: "Square", generic: "Shape", label: 'A "square" <shape>', stereotypes: ["interface"], attributes: [], methods: [] },
        { id: CL("Animal Class!"), name: "Animal Class!", stereotypes: [], attributes: [{ name: "position", type: "List~int~", visibility: "public" }], methods: [] },
        { id: CL("my-class"), name: "my-class", namespace: "ns1" as NamespaceId, stereotypes: [], attributes: [], methods: [] },
      ],
      relations: [
        { id: REL("r1"), from: CL("Square"), to: CL("Animal Class!"), line: "solid", headFrom: "inheritance", headTo: "none", label: "is a" },
      ],
      notes: [
        { id: "n1" as NoteId, text: 'free "note"\nsecond line' },
        { id: "n2" as NoteId, text: "about the square", target: CL("Square") },
      ],
      namespaces: [{ id: "ns1" as NamespaceId, name: "Shapes" }],
    };
    await expectMermaidAccepts(classToMermaid(ir));
  });
});

describe("mermaid.js accepts generated sequence diagrams", () => {
  it("parses lifelines, arrows, notes and nested fragments with loop bounds", async () => {
    const ir: SequenceIR = {
      kind: "sequence",
      boxes: [],
      lifelines: [
        { id: L("a"), name: "Alice & <co> #1", kind: "actor" },
        { id: L("b"), name: "Bob", kind: "participant" },
      ],
      events: [
        { kind: "message", id: "m1" as MessageId, from: L("a"), to: L("b"), label: "hi > there", arrow: "solid" },
        {
          kind: "fragment",
          id: "f1" as FragmentId,
          fragmentKind: "loop",
          branches: [
            {
              id: "b1" as BranchId,
              condition: "until accepted",
              loopBounds: { min: "0", max: "3" },
              events: [{ kind: "message", id: "m2" as MessageId, from: L("b"), to: L("b"), label: "retry", arrow: "async" }],
            },
          ],
        },
        { kind: "note", id: "n1" as NoteId, position: "over", lifelines: [L("a"), L("b")], text: "done" },
      ],
    };
    await expectMermaidAccepts(sequenceToMermaid(ir));
  });

  it("parses autonumber, the extended arrows and break/critical fragments", async () => {
    const arrows = ["cross", "dottedCross", "dottedAsync", "bidirectional", "dottedBidirectional"] as const;
    const ir: SequenceIR = {
      kind: "sequence",
      boxes: [],
      autonumber: { start: 10, step: 2 },
      lifelines: [
        { id: L("a"), name: "a", kind: "participant" },
        { id: L("b"), name: "b", kind: "participant" },
      ],
      events: [
        ...arrows.map((arrow, i) => ({ kind: "message", id: `m${i}` as MessageId, from: L("a"), to: L("b"), label: arrow, arrow }) as const),
        {
          kind: "fragment",
          id: "f1" as FragmentId,
          fragmentKind: "break",
          branches: [
            { id: "b1" as BranchId, condition: "timeout", events: [{ kind: "message", id: "mb" as MessageId, from: L("a"), to: L("b"), label: "abort", arrow: "solid" }] },
          ],
        },
        {
          kind: "fragment",
          id: "f2" as FragmentId,
          fragmentKind: "critical",
          branches: [
            { id: "b2" as BranchId, condition: "lock", events: [{ kind: "message", id: "mc" as MessageId, from: L("a"), to: L("b"), label: "write", arrow: "solid" }] },
            { id: "b3" as BranchId, condition: "deadlock", events: [{ kind: "message", id: "md" as MessageId, from: L("a"), to: L("b"), label: "rollback", arrow: "solid" }] },
          ],
        },
      ],
    };
    await expectMermaidAccepts(sequenceToMermaid(ir));
  });

  it("parses activation, boxes, rect, create/destroy, participant types and multi-line text", async () => {
    const ir: SequenceIR = {
      kind: "sequence",
      lifelines: [
        { id: L("user"), name: "User", kind: "actor" },
        { id: L("api"), name: "API", kind: "control" },
        { id: L("db"), name: "Store", kind: "database" },
        { id: L("q"), name: "q", kind: "queue" },
        { id: L("w"), name: "Worker", kind: "participant" },
      ],
      boxes: [{ id: "box-1" as BoxId, name: "Back end", color: "rgb(200,220,255)", lifelines: [L("api"), L("db")] }],
      events: [
        { kind: "message", id: "m1" as MessageId, from: L("user"), to: L("api"), label: "login\nwith SSO", arrow: "solid", activate: "start" },
        {
          kind: "fragment",
          id: "r1" as FragmentId,
          fragmentKind: "rect",
          branches: [
            {
              id: "rb" as BranchId,
              condition: "rgba(0, 0, 255, .1)",
              events: [
                { kind: "message", id: "m2" as MessageId, from: L("api"), to: L("db"), label: "read", arrow: "solid" },
                { kind: "activation", id: "act-1" as ActivationId, lifeline: L("q"), on: true },
                { kind: "message", id: "m3" as MessageId, from: L("api"), to: L("q"), label: "enqueue", arrow: "async" },
                { kind: "activation", id: "act-2" as ActivationId, lifeline: L("q"), on: false },
              ],
            },
          ],
        },
        { kind: "create", id: "lc-1" as LifecycleId, lifeline: L("w") },
        { kind: "message", id: "m4" as MessageId, from: L("q"), to: L("w"), label: "work", arrow: "solid" },
        { kind: "destroy", id: "lc-2" as LifecycleId, lifeline: L("w") },
        { kind: "message", id: "m5" as MessageId, from: L("w"), to: L("api"), label: "done", arrow: "dotted" },
        { kind: "note", id: "n1" as NoteId, position: "over", lifelines: [L("user"), L("api")], text: "two\nlines" },
        { kind: "message", id: "m6" as MessageId, from: L("api"), to: L("user"), label: "token", arrow: "dotted", activate: "end" },
      ],
    };
    const code = sequenceToMermaid(ir);
    expect(code).toContain("user->>+api: login<br/>with SSO");
    expect(code).toContain("box rgb(200,220,255) Back end");
    expect(code).toContain('participant db@{ "type": "database" } as Store');
    expect(code).toContain("create participant w as Worker");
    expect(code).toContain("destroy w");
    await expectMermaidAccepts(code);
  });
});

describe("mermaid.js accepts generated state diagrams", () => {
  it("parses [*] start/end, aliased states, labeled transitions and direction", async () => {
    const ir: StateIR = {
      kind: "state",
  notes: [],
      direction: "LR",
      states: [
        { id: S("state_start"), label: "", role: "start" },
        { id: S("Still"), label: "Idle & <quiet> #1", role: "normal" },
        { id: S("Moving"), label: "Moving", role: "normal" },
        { id: S("Lonely"), label: "Lonely", role: "normal" }, // declared, never referenced
        { id: S("state_end"), label: "", role: "end" },
      ],
      transitions: [
        { id: "t1" as TransitionId, from: S("state_start"), to: S("Still") },
        { id: "t2" as TransitionId, from: S("Still"), to: S("Moving"), label: "push > hard" },
        { id: "t3" as TransitionId, from: S("Moving"), to: S("state_end") },
      ],
    };
    await expectMermaidAccepts(stateToMermaid(ir));
  });

  it("parses state paint: classDef, class and style at the top level, also for nested states", async () => {
    const ir: StateIR = {
      kind: "state",
      notes: [],
      states: [
        { id: S("state_start"), label: "", role: "start" },
        { id: S("Still"), label: "Still", role: "normal", classes: ["hot", "cool"], style: "stroke-width:3px" },
        { id: S("Box"), label: "Box", role: "normal" },
        { id: S("Inner"), label: "Inner", role: "normal", parent: S("Box"), style: "fill:#dbeafe,stroke:#2563eb,color:#1e3a8a" },
      ],
      transitions: [
        { id: "t1" as TransitionId, from: S("state_start"), to: S("Still") },
        { id: "t2" as TransitionId, from: S("Still"), to: S("Box") },
      ],
      classDefs: [
        { name: "hot", style: "fill:#fee2e2,stroke:#dc2626,color:#7f1d1d" },
        { name: "cool", style: "fill:#dcfce7" },
      ],
    };
    const text = stateToMermaid(ir);
    expect(text).toContain("  classDef hot fill:#fee2e2");
    expect(text).toContain("  class Still hot\n  class Still cool\n  style Still stroke-width:3px");
    expect(text).toContain("  style Inner fill:#dbeafe");
    await expectMermaidAccepts(text);
  });

  it("parses composites with scoped [*], choice/fork/join and notes", async () => {
    const ir: StateIR = {
      kind: "state",
      states: [
        { id: S("state_start"), label: "", role: "start" },
        { id: S("NS"), label: "Not shooting", role: "normal" },
        { id: S("Idle"), label: "Idle", role: "normal", parent: S("NS") },
        { id: S("state_start_NS"), label: "", role: "start", parent: S("NS") },
        { id: S("c1"), label: "", role: "choice" },
        { id: S("f1"), label: "", role: "fork" },
        { id: S("j1"), label: "", role: "join" },
      ],
      transitions: [
        { id: "t1" as TransitionId, from: S("state_start"), to: S("NS") },
        { id: "t2" as TransitionId, from: S("state_start_NS"), to: S("Idle") },
        { id: "t3" as TransitionId, from: S("NS"), to: S("c1") },
        { id: "t4" as TransitionId, from: S("c1"), to: S("f1"), label: "yes > no" },
        { id: "t5" as TransitionId, from: S("f1"), to: S("j1") },
      ],
      notes: [
        { id: "n1" as NoteId, target: S("NS"), position: "rightOf", text: "safety & <b> #1" },
        { id: "n2" as NoteId, target: S("c1"), position: "leftOf", text: "pick" },
      ],
    };
    await expectMermaidAccepts(stateToMermaid(ir));
  });

  it("parses a declared leaf followed by a nested composite", async () => {
    // mermaid.js's lexer runs a bare `state idle` into the next line when that
    // line opens a block — the shape an editor round trip of a nested machine produces
    const ir: StateIR = {
      kind: "state",
      states: [
        { id: S("root"), label: "root machine (one actor)", role: "normal" },
        { id: S("state_start_root"), label: "", role: "start", parent: S("root") },
        { id: S("idle"), label: "idle", role: "normal", parent: S("root") },
        { id: S("constructing"), label: "constructing", role: "normal", parent: S("root") },
        { id: S("preparing"), label: "preparing", role: "normal", parent: S("constructing") },
        { id: S("lone"), label: "lone", role: "normal" },
        { id: S("other"), label: "other", role: "normal" },
        { id: S("inner"), label: "inner", role: "normal", parent: S("other") },
      ],
      transitions: [
        { id: "t1" as TransitionId, from: S("state_start_root"), to: S("idle") },
        { id: "t2" as TransitionId, from: S("idle"), to: S("constructing"), label: "GO" },
      ],
      notes: [],
    };
    const code = stateToMermaid(ir);
    expect(code).toContain("    idle\n    state constructing {");
    await expectMermaidAccepts(code);
  });

  it("parses `--` regions with per-region [*], block direction, block notes and self-transitions", async () => {
    const ir: StateIR = {
      kind: "state",
      states: [
        { id: S("state_start"), label: "", role: "start" },
        { id: S("Active"), label: "Active", role: "normal", direction: "LR" },
        { id: S("state_start_Active"), label: "", role: "start", parent: S("Active") },
        { id: S("NumOff"), label: "NumOff", role: "normal", parent: S("Active") },
        { id: S("NumOn"), label: "Num & <on> #", role: "normal", parent: S("Active") },
        { id: S("state_start_Active_r1"), label: "", role: "start", parent: S("Active"), region: 1 },
        { id: S("CapsOff"), label: "CapsOff", role: "normal", parent: S("Active"), region: 1 },
        { id: S("state_end_Active_r1"), label: "", role: "end", parent: S("Active"), region: 1 },
        { id: S("Scroll"), label: "Scroll", role: "normal", parent: S("Active"), region: 2 },
      ],
      transitions: [
        { id: "t1" as TransitionId, from: S("state_start"), to: S("Active") },
        { id: "t2" as TransitionId, from: S("state_start_Active"), to: S("NumOff") },
        { id: "t3" as TransitionId, from: S("NumOff"), to: S("NumOn"), label: "press" },
        { id: "t4" as TransitionId, from: S("state_start_Active_r1"), to: S("CapsOff") },
        { id: "t5" as TransitionId, from: S("CapsOff"), to: S("state_end_Active_r1") },
        { id: "t6" as TransitionId, from: S("Scroll"), to: S("Scroll"), label: "tick" },
      ],
      notes: [{ id: "n1" as NoteId, target: S("Active"), position: "rightOf", text: 'line <1> #\nline "2"' }],
    };
    const code = stateToMermaid(ir);
    expect(code).toContain("    --\n");
    expect(code).toContain("  end note\n");
    await expectMermaidAccepts(code);
  });
});

describe("mermaid.js accepts generated user journeys", () => {
  it("parses title, sections, tasks with and without actors, and an implicit first section", async () => {
    const ir: JourneyIR = {
      kind: "journey",
      title: "My working day & more",
      sections: [
        { id: "s0" as SectionId, name: "", tasks: [{ id: "t0" as TaskId, name: "Wake up", score: 2, actors: [] }] },
        {
          id: "s1" as SectionId,
          name: "Go to work",
          tasks: [
            { id: "t1" as TaskId, name: "Make tea", score: 5, actors: ["Me"] },
            { id: "t2" as TaskId, name: "Do work (hard)", score: 1, actors: ["Me", "Cat"] },
          ],
        },
        { id: "s2" as SectionId, name: "日本語 section", tasks: [{ id: "t3" as TaskId, name: "帰る", score: 4, actors: ["私"] }] },
      ],
    };
    await expectMermaidAccepts(journeyToMermaid(ir));
  });
});

describe("mermaid.js accepts generated requirement diagrams", () => {
  it("parses every requirement type, risk, verify method and relation type", async () => {
    const ir: RequirementIR = {
      kind: "requirement",
      requirements: [
        { id: Q("test_req"), name: "test_req", type: "requirement", reqId: "1", text: "the test text.", risk: "High", verifyMethod: "Test" },
        { id: Q("r2"), name: "r2", type: "functionalRequirement", reqId: "1.1", risk: "Low", verifyMethod: "Inspection" },
        { id: Q("r3"), name: "r3", type: "performanceRequirement", risk: "Medium", verifyMethod: "Demonstration" },
        { id: Q("r4"), name: "r4", type: "interfaceRequirement", verifyMethod: "Analysis" },
        { id: Q("r5"), name: "r5", type: "physicalRequirement" },
        { id: Q("r6"), name: "r6", type: "designConstraint" },
      ],
      elements: [
        { id: EL("test_entity"), name: "test_entity", type: "simulation" },
        { id: EL("e2"), name: "e2", type: "word doc", docRef: "reqs/test_entity" },
      ],
      relations: [
        { id: "x1" as RelationId, from: EL("test_entity"), to: Q("r2"), type: "satisfies" },
        { id: "x2" as RelationId, from: Q("test_req"), to: Q("r2"), type: "traces" },
        { id: "x3" as RelationId, from: Q("test_req"), to: Q("r3"), type: "contains" },
        { id: "x4" as RelationId, from: Q("r3"), to: Q("r4"), type: "derives" },
        { id: "x5" as RelationId, from: Q("r4"), to: Q("r5"), type: "refines" },
        { id: "x6" as RelationId, from: EL("e2"), to: Q("r6"), type: "copies" },
        { id: "x7" as RelationId, from: EL("e2"), to: Q("r5"), type: "verifies" },
      ],
    };
    await expectMermaidAccepts(requirementToMermaid(ir));
  });

  it("parses direction plus names and free text that must be quoted", async () => {
    const ir: RequirementIR = {
      kind: "requirement",
      direction: "LR",
      requirements: [
        // a name with spaces, and text carrying every character codegen escapes
        { id: Q("my req"), name: "my req", type: "requirement", reqId: "1.2, a", text: 'a: "quoted" > text & #hash\nsecond line', risk: "Low" },
        // a name that collides with a mermaid keyword must be quoted too
        { id: Q("element"), name: "element", type: "designConstraint" },
      ],
      elements: [{ id: EL("an entity"), name: "an entity", type: "test suite", docRef: "github.com/all_the_tests" }],
      relations: [
        { id: "x1" as RelationId, from: EL("an entity"), to: Q("my req"), type: "satisfies" },
        { id: "x2" as RelationId, from: Q("element"), to: Q("element"), type: "traces" },
      ],
    };
    await expectMermaidAccepts(requirementToMermaid(ir));
  });
});

describe("mermaid.js accepts generated gantt charts", () => {
  it("parses every diagram setting, tag, id and start/end form", async () => {
    const ir: GanttIR = {
      kind: "gantt",
      title: "Adding GANTT diagram functionality to mermaid",
      dateFormat: "YYYY-MM-DD",
      axisFormat: "%d/%m",
      tickInterval: "1week",
      excludes: ["weekends", "2014-01-10"],
      weekend: "friday",
      todayMarker: "stroke-width:5px,stroke:#0f0,opacity:0.5",
      inclusiveEndDates: true,
      sections: [
        {
          id: "s1" as SectionId,
          name: "A section",
          tasks: [
            { id: "t1" as TaskId, name: "Completed task", taskId: "des1", tags: ["done"], start: { kind: "date", value: "2014-01-06" }, end: { kind: "date", value: "2014-01-08" } },
            { id: "t2" as TaskId, name: "Active task", taskId: "des2", tags: ["active"], start: { kind: "date", value: "2014-01-09" }, end: { kind: "duration", value: "3d" } },
            { id: "t3" as TaskId, name: "Critical path", tags: ["crit", "done"], start: { kind: "after", ids: ["des1", "des2"] }, end: { kind: "duration", value: "2d" } },
            { id: "t4" as TaskId, name: "Add to mermaid", tags: [], start: { kind: "prev" }, end: { kind: "until", ids: ["isadded"] } },
            { id: "t5" as TaskId, name: "Functionality added", taskId: "isadded", tags: ["milestone"], start: { kind: "date", value: "2014-01-25" }, end: { kind: "duration", value: "0d" } },
            { id: "t6" as TaskId, name: "Deadline", taskId: "v1", tags: ["vert"], start: { kind: "date", value: "2014-01-28" }, end: { kind: "duration", value: "0d" } },
          ],
        },
      ],
    };
    await expectMermaidAccepts(ganttToMermaid(ir));
  });

  it("parses a bare chart, a nameless leading section and `todayMarker off`", async () => {
    await expectMermaidAccepts(ganttToMermaid({ kind: "gantt", sections: [] }));
    const ir: GanttIR = {
      kind: "gantt",
      todayMarker: "off",
      sections: [
        {
          id: "s0" as SectionId,
          name: "",
          tasks: [
            { id: "t1" as TaskId, name: "apple", taskId: "a", tags: [], start: { kind: "date", value: "2017-07-20" }, end: { kind: "duration", value: "1w" } },
            { id: "t2" as TaskId, name: "kiwi", taskId: "d", tags: [], start: { kind: "date", value: "2017-07-20" }, end: { kind: "until", ids: ["a"] } },
          ],
        },
      ],
    };
    await expectMermaidAccepts(ganttToMermaid(ir));
  });
});

describe("mermaid.js accepts generated timelines", () => {
  it("parses a title, sections, multi-event periods and a period without events", async () => {
    const ir: TimelineIR = {
      kind: "timeline",
      title: "History of Social Media Platform",
      sections: [
        {
          id: TS("s1"),
          name: "",
          periods: [
            { id: TP("p1"), label: "2002", events: [{ id: TE("e1"), text: "LinkedIn" }] },
            { id: TP("p2"), label: "2004", events: [{ id: TE("e2"), text: "Facebook" }, { id: TE("e3"), text: "Google" }] },
          ],
        },
        {
          id: TS("s2"),
          name: "21st century",
          periods: [
            // timeline text is RAW in mermaid, so these characters must reach
            // it unescaped; a period without events must parse too
            { id: TP("p3"), label: "Industry 4.0", events: [{ id: TE("e4"), text: 'Internet, "IoT" & <b>3D</b> #print\nsecond line' }] },
            { id: TP("p4"), label: "Industry 5.0", events: [] },
          ],
        },
        { id: TS("s3"), name: "未来", periods: [{ id: TP("p5"), label: "令和", events: [{ id: TE("e5"), text: "出来事" }] }] },
      ],
    };
    await expectMermaidAccepts(timelineToMermaid(ir));
  });

  it("parses a bare timeline and a title-only timeline", async () => {
    await expectMermaidAccepts(timelineToMermaid({ kind: "timeline", sections: [] }));
    await expectMermaidAccepts(timelineToMermaid({ kind: "timeline", title: "Just a title", sections: [] }));
  });
});

describe("mermaid.js accepts generated mindmaps", () => {
  it("parses every shape, icons, classes and awkward label characters", async () => {
    const ir: MindmapIR = {
      kind: "mindmap",
      nodes: [
        { id: MM("root"), label: "mindmap", shape: "circle" },
        { id: MM("sq"), label: "f(x) [y] {z}", shape: "square", parent: MM("root"), icon: "fa fa-book" },
        { id: MM("ro"), label: 'say "hi" & <b>#1</b>', shape: "rounded", parent: MM("sq") },
        { id: MM("ci"), label: "multi\nline", shape: "circle", parent: MM("root") },
        { id: MM("ba"), label: "bang", shape: "bang", parent: MM("ci") },
        { id: MM("cl"), label: "cloud", shape: "cloud", parent: MM("root"), classes: ["urgent", "large"] },
        { id: MM("hx"), label: "hexagon", shape: "hexagon", parent: MM("cl") },
        // the default shape is bare text, where mermaid's lexer stops at any
        // bracket: those have to travel as numeric entities
        { id: MM("df"), label: "plain (paren) [text]", shape: "default", parent: MM("root") },
        { id: MM("uni"), label: "日本語", shape: "default", parent: MM("df") },
      ],
    };
    await expectMermaidAccepts(mindmapToMermaid(ir));
  });

  it("parses a root-only mindmap", async () => {
    await expectMermaidAccepts(
      mindmapToMermaid({ kind: "mindmap", nodes: [{ id: MM("only"), label: "only idea", shape: "default" }] }),
    );
  });
});

const QP = (s: string) => s as QuadrantPointId;

describe("mermaid.js accepts generated quadrant charts", () => {
  it("parses every field, awkward text and the extreme coordinates", async () => {
    const ir: QuadrantIR = {
      kind: "quadrant",
      title: 'Reach, engagement (2024) #1 : "quoted"',
      xAxis: { low: "Low --> not an arrow", high: "High: really" },
      yAxis: { low: "", high: "Only the top end" },
      quadrants: ["a: b", "Need to promote", "Re-evaluate (maybe)", "50% off & <b>bold</b>"],
      points: [
        { id: QP("p1"), label: "Campaign A", x: 0.3, y: 0.6 },
        { id: QP("p2"), label: "Corner: [0, 1]", x: 0, y: 1 },
        { id: QP("p3"), label: "日本語 & #hash", x: 1, y: 0 },
        { id: QP("p4"), label: "tiny", x: 0.00001, y: 0.1234 },
        { id: QP("p5"), label: "Campaign A", x: 0.3, y: 0.6 },
      ],
    };
    await expectMermaidAccepts(quadrantToMermaid(ir));
  });

  it("parses a bare chart, a title-only chart and a one-ended axis", async () => {
    const empty: QuadrantIR = { kind: "quadrant", xAxis: { low: "", high: "" }, yAxis: { low: "", high: "" }, quadrants: ["", "", "", ""], points: [] };
    await expectMermaidAccepts(quadrantToMermaid(empty));
    await expectMermaidAccepts(quadrantToMermaid({ ...empty, title: "Just a title" }));
    await expectMermaidAccepts(quadrantToMermaid({ ...empty, xAxis: { low: "", high: "High" } }));
    await expectMermaidAccepts(quadrantToMermaid({ ...empty, xAxis: { low: "Low", high: "" } }));
  });
});

// The parsers accept non-ASCII letters and `.` in ids (mermaid does too);
// codegen emits ids verbatim, so the widened charset must survive a real parse.
describe("mermaid.js accepts escaped percent pairs", () => {
  it("sequence, state and class labels carrying `%%`", async () => {
    await expectMermaidAccepts("sequenceDiagram\n  A->>B: 50#37;#37; off\n");
    await expectMermaidAccepts("stateDiagram-v2\n  A --> B : 50#37;#37; off\n");
    await expectMermaidAccepts("classDiagram\n  class A\n  class B\n  A --> B : 50#37;#37; off\n");
  });
});

describe("mermaid.js accepts generated diagrams with non-ASCII / dotted ids", () => {
  it("flowchart", async () => {
    const ir: FlowchartIR = {
      kind: "flowchart",
      direction: "LR",
      nodes: [
        { id: N("日本"), label: "日本語", shape: "rect" },
        { id: N("svc.api"), label: "api", shape: "rounded", parent: G("領域") },
      ],
      edges: [{ id: "e1" as EdgeId, from: N("日本"), to: N("svc.api"), line: "solid", headStart: "none", headEnd: "arrow", label: "呼ぶ" }],
      subgraphs: [{ id: G("領域"), label: "領域" }],
    };
    await expectMermaidAccepts(flowchartToMermaid(ir));
  });

  it("sequence", async () => {
    const ir: SequenceIR = {
      kind: "sequence",
      boxes: [],
      lifelines: [
        { id: L("ユーザ"), name: "User", kind: "actor" },
        { id: L("A.svc"), name: "A.svc", kind: "participant" },
      ],
      events: [
        { kind: "message", id: "m1" as MessageId, from: L("ユーザ"), to: L("A.svc"), label: "x", arrow: "solid" },
        { kind: "note", id: "n1" as NoteId, position: "over", lifelines: [L("ユーザ"), L("A.svc")], text: "n" },
      ],
    };
    await expectMermaidAccepts(sequenceToMermaid(ir));
  });

  it("state", async () => {
    const ir: StateIR = {
      kind: "state",
      states: [
        { id: S("日本"), label: "説明", role: "normal" },
        { id: S("svc.api"), label: "svc.api", role: "normal" },
      ],
      transitions: [{ id: "t1" as TransitionId, from: S("日本"), to: S("svc.api"), label: "go" }],
      notes: [{ id: "n1" as NoteId, target: S("svc.api"), position: "rightOf", text: "n" }],
    };
    await expectMermaidAccepts(stateToMermaid(ir));
  });
});

const AC = (s: string) => s as import("@gmermaid/ir").ActorId;
const UC = (s: string) => s as import("@gmermaid/ir").UseCaseId;
const BD = (s: string) => s as import("@gmermaid/ir").BoundaryId;
const UR = (s: string) => s as import("@gmermaid/ir").UsecaseRelationId;

describe("mermaid.js accepts generated use case diagrams", () => {
  it("parses actors, use case shapes, boundaries, every marker and notes", async () => {
    const ir: UsecaseIR = {
      kind: "usecase",
      direction: "LR",
      actors: [
        { id: AC("Customer"), name: "Customer", label: 'the "customer" & <b> #1', variant: "default" },
        { id: AC("Staff"), name: "Staff", label: "Order staff", variant: "hollow", business: true, stereotype: "Employee" },
        { id: AC("Robot"), name: "Robot", variant: "awesome" },
        { id: AC("Clerk"), name: "Clerk", label: "Payment clerk", variant: "default", boundary: BD("ordering") },
      ],
      usecases: [
        { id: UC("Browse"), name: "Browse", label: "Browse products", shape: "ellipse" },
        { id: UC("Report"), name: "Report", shape: "rect" },
        { id: UC("Checkout"), name: "Checkout", label: "Checkout", shape: "ellipse", business: true, stereotype: "Core", boundary: BD("ordering") },
        { id: UC("Payment"), name: "Payment", label: "Process payment", shape: "rect", boundary: BD("ordering") },
      ],
      boundaries: [{ id: BD("ordering"), name: "ordering", label: "Ordering System", type: "package" }],
      relations: [
        { id: UR("r1"), from: AC("Customer"), to: UC("Browse"), line: "solid", headFrom: "none", headTo: "arrow", label: 'places > "order"' },
        { id: UR("r2"), from: AC("Customer"), to: UC("Checkout"), line: "solid", headFrom: "arrow", headTo: "none" },
        { id: UR("r3"), from: AC("Staff"), to: UC("Report"), line: "solid", headFrom: "none", headTo: "circle" },
        { id: UR("r4"), from: AC("Staff"), to: UC("Report"), line: "solid", headFrom: "circle", headTo: "none", label: "watches" },
        { id: UR("r5"), from: AC("Staff"), to: UC("Report"), line: "solid", headFrom: "none", headTo: "cross" },
        { id: UR("r6"), from: AC("Staff"), to: UC("Report"), line: "solid", headFrom: "cross", headTo: "none" },
        { id: UR("r7"), from: AC("Robot"), to: AC("Staff"), line: "solid", headFrom: "none", headTo: "inheritance" },
        { id: UR("r8"), from: UC("Browse"), to: UC("Report"), line: "solid", headFrom: "none", headTo: "none" },
        { id: UR("r9"), from: UC("Checkout"), to: UC("Payment"), line: "dashed", headFrom: "none", headTo: "none", kind: "include" },
        { id: UR("r10"), from: UC("Browse"), to: UC("Checkout"), line: "dashed", headFrom: "none", headTo: "none", kind: "extend" },
      ],
      notes: [{ id: "n1" as NoteId, target: UC("Checkout"), text: 'validates the "cart"\nbefore payment' }],
    };
    await expectMermaidAccepts(usecaseToMermaid(ir));
  });

  it("parses a diagram with nothing but a direction, and an empty boundary", async () => {
    await expectMermaidAccepts(
      usecaseToMermaid({ kind: "usecase", direction: "TB", actors: [], usecases: [], boundaries: [], relations: [], notes: [] }),
    );
    await expectMermaidAccepts(
      usecaseToMermaid({
        kind: "usecase",
        actors: [],
        usecases: [],
        boundaries: [{ id: BD("sb"), name: "sb", label: "Empty frame", type: "default" }],
        relations: [],
        notes: [],
      }),
    );
  });
});

const E = (s: string) => s as import("@gmermaid/ir").EntityId;
const A = (s: string) => s as import("@gmermaid/ir").AttributeId;
const X = (s: string) => s as RelationId;

describe("mermaid.js accepts generated ER diagrams", () => {
  it("parses attributes with keys and comments, every cardinality, both line kinds and labels", async () => {
    const ir: ErIR = {
      kind: "er",
      direction: "LR",
      entities: [
        {
          id: E("c"),
          name: "CUSTOMER",
          attributes: [
            { id: A("a1"), type: "int", name: "id", keys: ["PK"] },
            { id: A("a2"), type: "varchar(255)", name: "email", keys: ["UK"], comment: 'login "id", #1 <b>' },
            { id: A("a3"), type: "string[]", name: "tags", keys: [] },
            { id: A("a4"), type: "int", name: "parent_id", keys: ["PK", "FK", "UK"], comment: "all three" },
          ],
        },
        { id: E("o"), name: "ORDER", alias: "Customer order", attributes: [{ id: A("a5"), type: "int", name: "cid", keys: ["FK"] }] },
        { id: E("l"), name: "line item", attributes: [] },
        { id: E("k"), name: "class", attributes: [] },
      ],
      relationships: [
        { id: X("x1"), from: E("c"), to: E("o"), fromCard: "exactly-one", toCard: "zero-or-more", identifying: true, label: "places" },
        { id: X("x2"), from: E("o"), to: E("l"), fromCard: "zero-or-one", toCard: "one-or-more", identifying: false, label: "has many #1" },
        { id: X("x3"), from: E("l"), to: E("k"), fromCard: "one-or-more", toCard: "zero-or-one", identifying: true },
        { id: X("x4"), from: E("c"), to: E("c"), fromCard: "zero-or-more", toCard: "exactly-one", identifying: false, label: "refers to" },
      ],
    };
    await expectMermaidAccepts(erToMermaid(ir));
  });

  it("parses an empty diagram and one with only entities", async () => {
    await expectMermaidAccepts(erToMermaid({ kind: "er", entities: [], relationships: [] }));
    await expectMermaidAccepts(
      erToMermaid({ kind: "er", entities: [{ id: E("a"), name: "A", attributes: [] }, { id: E("b"), name: "B", alias: "Bee", attributes: [] }], relationships: [] }),
    );
  });
});

const AG = (s: string) => s as import("@gmermaid/ir").ArchGroupId;
const AS = (s: string) => s as import("@gmermaid/ir").ArchServiceId;
const AJ = (s: string) => s as import("@gmermaid/ir").ArchJunctionId;
const AE = (s: string) => s as import("@gmermaid/ir").ArchEdgeId;

/** What mermaid's own architecture db made of the text. */
async function architectureDb(code: string) {
  const d = await mermaid.mermaidAPI.getDiagramFromText(code);
  const db = d.db as unknown as {
    getGroups(): { id: string; title?: string; icon?: string; in?: string }[];
    getNodes(): { id: string; type: string; title?: string; icon?: string; in?: string }[];
    getEdges(): {
      lhsId: string;
      lhsDir: string;
      lhsInto: boolean;
      lhsGroup: boolean;
      rhsId: string;
      rhsDir: string;
      rhsInto: boolean;
      rhsGroup: boolean;
      title?: string;
    }[];
  };
  return { groups: db.getGroups(), nodes: db.getNodes(), edges: db.getEdges() };
}

describe("mermaid.js accepts generated architecture diagrams", () => {
  const ir: ArchitectureIR = {
    kind: "architecture",
    // stored child-first on purpose: codegen has to declare the parent first
    groups: [
      { id: AG("vpc"), name: "vpc", label: 'VPC <private> & "quoted" #1', parent: AG("cloud_a") },
      { id: AG("cloud_a"), name: "cloud_a", label: "Cloud A", icon: "cloud" },
      { id: AG("edge"), name: "edge" },
    ],
    services: [
      { id: AS("api"), name: "api", label: "API ] server", icon: "server", group: AG("vpc") },
      { id: AS("db"), name: "db", label: "Database", icon: "database", group: AG("cloud_a") },
      { id: AS("cdn"), name: "cdn", icon: "internet", group: AG("edge") },
      { id: AS("logs"), name: "logs", label: "Logs", icon: "logos:aws" },
      { id: AS("my-bare"), name: "my-bare" },
    ],
    junctions: [{ id: AJ("hub"), name: "hub", group: AG("edge") }],
    edges: [
      { id: AE("e1"), from: AS("api"), to: AS("db"), fromSide: "R", toSide: "L", arrowFrom: false, arrowTo: true },
      { id: AE("e2"), from: AJ("hub"), to: AS("api"), fromSide: "B", toSide: "T", arrowFrom: true, arrowTo: true, groupFrom: true, groupTo: true, label: 'says "hi" > there' },
      { id: AE("e3"), from: AS("logs"), to: AS("cdn"), fromSide: "T", toSide: "L", arrowFrom: true, arrowTo: false },
      { id: AE("e4"), from: AS("db"), to: AS("my-bare"), fromSide: "B", toSide: "T", arrowFrom: false, arrowTo: false },
    ],
  };

  it("parses groups, nested groups, icons, junctions, every side and arrow", async () => {
    await expectMermaidAccepts(architectureToMermaid(ir));
  });

  it("reads back, in mermaid's own db, what the IR holds", async () => {
    const { groups, nodes, edges } = await architectureDb(architectureToMermaid(ir));
    expect(groups.map((g) => [g.id, g.icon, g.in])).toEqual([
      ["cloud_a", "cloud", undefined],
      ["vpc", undefined, "cloud_a"],
      ["edge", undefined, undefined],
    ]);
    expect(nodes.map((n) => [n.id, n.type, n.icon, n.in])).toEqual([
      ["api", "service", "server", "vpc"],
      ["db", "service", "database", "cloud_a"],
      ["cdn", "service", "internet", "edge"],
      ["logs", "service", "logos:aws", undefined],
      ["my-bare", "service", undefined, undefined],
      ["hub", "junction", undefined, "edge"],
    ]);
    // the port side of every edge end is what the IR says
    expect(edges.map((e) => [e.lhsId, e.lhsDir, e.lhsInto, e.lhsGroup, e.rhsId, e.rhsDir, e.rhsInto, e.rhsGroup, e.title])).toEqual([
      ["api", "R", false, false, "db", "L", true, false, undefined],
      ["hub", "B", true, true, "api", "T", true, true, expect.stringContaining("says")],
      ["logs", "T", true, false, "cdn", "L", false, false, undefined],
      ["db", "B", false, false, "my-bare", "T", false, false, undefined],
    ]);
  });

  it("parses an empty diagram and a lone group", async () => {
    await expectMermaidAccepts(architectureToMermaid({ kind: "architecture", groups: [], services: [], junctions: [], edges: [] }));
    await expectMermaidAccepts(
      architectureToMermaid({ kind: "architecture", groups: [{ id: AG("g"), name: "g", label: "Only" }], services: [], junctions: [], edges: [] }),
    );
  });
});
