// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ClassField } from "./PaintControls";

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
