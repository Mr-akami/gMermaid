// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FLOWCHART_DIFF_MARKS, parseFlowchartStyle } from "@gmermaid/ir";
import { applyPaletteColor, ClassField, STYLE_PALETTE, StyleField } from "./PaintControls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(() => {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
});

function mount(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const r = root;
  act(() => r.render(node));
  return host;
}

const DEFS = [
  { name: "breaks", style: "fill:#fee2e2,stroke:#dc2626" },
  { name: "ok", style: "fill:#dcfce7" },
];

it("lists the element's classes and offers only the unapplied classDefs", () => {
  const changes: (readonly string[])[] = [];
  const el = mount(<ClassField classes={["breaks"]} classDefs={DEFS} onChange={(c) => changes.push(c)} />);
  expect([...el.querySelectorAll(".class-name")].map((n) => n.textContent)).toEqual(["breaks"]);
  const add = el.querySelector<HTMLSelectElement>('select[aria-label="Add class"]')!;
  expect([...add.options].map((o) => o.value)).toEqual(["", "ok"]);

  act(() => {
    add.value = "ok";
    add.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(changes.at(-1)).toEqual(["breaks", "ok"]);

  act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Remove class breaks"]')!.click());
  expect(changes.at(-1)).toEqual([]);
});

it("keeps a class whose classDef is missing removable, and hints when none exist", () => {
  const el = mount(<ClassField classes={["ghost"]} classDefs={[]} onChange={() => {}} />);
  expect(el.querySelector('button[aria-label="Remove class ghost"]')).not.toBeNull();
  expect(el.querySelector('select[aria-label="Add class"]')).toBeNull();
  expect(el.querySelector(".hint")).not.toBeNull();
});

describe("applyPaletteColor", () => {
  const red = STYLE_PALETTE.find((c) => c.name === "Red")!;
  it("writes fill/stroke/color matching the Removed diff mark", () => {
    expect(applyPaletteColor("", red)).toBe("fill:#fee2e2,stroke:#dc2626,color:#7f1d1d");
    expect(FLOWCHART_DIFF_MARKS.removed.startsWith(applyPaletteColor("", red))).toBe(true);
  });
  it("replaces the same keys and keeps the others", () => {
    expect(applyPaletteColor("fill:#000, stroke-width:4px,color:#fff", red)).toBe(
      "fill:#fee2e2,stroke:#dc2626,color:#7f1d1d,stroke-width:4px",
    );
  });
  it("gives a line only the stroke", () => {
    expect(applyPaletteColor("stroke:#000,stroke-width:2px", red, "line")).toBe("stroke:#dc2626,stroke-width:2px");
  });
  it("every swatch is plain mermaid paint the parser reads back", () => {
    for (const c of STYLE_PALETTE) expect(parseFlowchartStyle(applyPaletteColor("", c))).toEqual({ fill: c.fill, stroke: c.stroke, color: c.color });
  });
});

it("StyleField: a swatch writes the style; save-as-class validates the name", () => {
  const styles: string[] = [];
  const saved: string[] = [];
  const el = mount(
    <StyleField
      style="fill:#000"
      onChange={(s) => styles.push(s)}
      saveAsClass={{ taken: ["breaks"], onSave: (n) => saved.push(n) }}
    />,
  );
  act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Blue"]')!.click());
  expect(styles.at(-1)).toBe("fill:#dbeafe,stroke:#2563eb,color:#1e3a8a");

  const name = el.querySelector<HTMLInputElement>('input[aria-label="New class name"]')!;
  const submit = el.querySelector<HTMLButtonElement>(".save-class button")!;
  const type = (v: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, v);
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
  type("breaks");
  expect(submit.disabled).toBe(true);
  type("1bad");
  expect(submit.disabled).toBe(true);
  type("hot");
  expect(submit.disabled).toBe(false);
  act(() => submit.click());
  expect(saved).toEqual(["hot"]);
});
