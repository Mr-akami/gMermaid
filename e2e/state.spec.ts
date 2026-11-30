import { expect, test } from "@playwright/test";
import { clickPathMiddle, element, expectCode, openEditor, setCode, switchEditor } from "./helpers";

// Concurrency regions, a per-block direction, a multi-line note and a
// self-transition — the four things the docs show that the editor used to drop.
const DEEP_SAMPLE = `stateDiagram-v2
  [*] --> Active
  state Active {
    direction LR
    [*] --> NumLockOff
    NumLockOff --> NumLockOn : EvNumLockPressed
    --
    [*] --> CapsLockOff
    CapsLockOff --> [*]
  }
  Active --> Active : poll
  note right of Active
    two keyboards
    one state
  end note
`;

/** The composite's own hit target is its border + title bar; the title text
 * is the one spot a click cannot miss. */
const compositeTitle = (editor: ReturnType<typeof element>) => editor.locator("text");

test("pasted regions, block direction, multi-line note and self-transition survive the round trip", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(editor, DEEP_SAMPLE);

  // 8 states (1 composite + 4 leaves + 3 [*]) + 6 transitions + 1 note
  await expect(editor.locator("svg [data-element-id]")).toHaveCount(15);
  await expect(element(editor, "Active")).toBeVisible();
  await expect(element(editor, "state_start_Active_r1")).toBeVisible();
  // one dashed `--` divider between the two regions
  await expect(editor.locator("svg [data-region-separator]")).toHaveCount(1);
  // the note is drawn as one tspan per line
  await expect(editor.locator("svg text tspan", { hasText: "two keyboards" })).toHaveCount(1);
  await expect(editor.locator("svg text tspan", { hasText: "one state" })).toHaveCount(1);

  await expectCode(editor).toContain("direction LR");
  await expectCode(editor).toContain("--");
  await expectCode(editor).toContain("Active --> Active : poll");
  await expectCode(editor).toContain("end note");
  // regions come back as two groups separated by `--`
  await expectCode(editor).toMatch(/--[\s\S]*CapsLockOff/);
});

test("+ Region splits the selected composite into two regions", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(
    editor,
    `stateDiagram-v2
  state Moving {
    [*] --> Slow
    Slow --> Fast : accelerate
  }
`,
  );
  await expect(editor.locator("svg [data-region-separator]")).toHaveCount(0);

  // selecting the composite and adding a region moves its last member into a
  // fresh one (mermaid cannot express an EMPTY region)
  await compositeTitle(element(editor, "Moving")).click();
  await expect(editor.getByRole("heading", { name: "State" })).toBeVisible();
  await editor.getByRole("button", { name: "+ Region" }).click();

  await expectCode(editor).toContain("--");
  await expect(editor.locator("svg [data-region-separator]")).toHaveCount(1);
  // the moved state reports its new region in the property window
  await expect(editor.getByLabel("Region")).toHaveValue("1");
});

test("the property window sets a per-block direction and edits a note across lines", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(
    editor,
    `stateDiagram-v2
  state Moving {
    [*] --> Slow
  }
  note right of Moving : check
`,
  );

  await compositeTitle(element(editor, "Moving")).click();
  await editor.getByLabel("Block direction").selectOption("LR");
  await expectCode(editor).toContain("direction LR");

  // a newline in the textarea switches codegen to the `end note` block form
  await editor.locator("svg [data-element-id^='note-']").first().click();
  const text = editor.getByLabel("Note text");
  await expect(text).toHaveValue("check");
  await text.fill("check\nthe brakes");
  await text.blur();

  await expectCode(editor).toContain("end note");
  await expectCode(editor).toContain("the brakes");
  await expectCode(editor).not.toContain("note right of Moving : check");
});

test("move mode drags a state into a composite frame", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(
    editor,
    `stateDiagram-v2
  state Moving {
    state Slow
  }
  state Outside
`,
  );
  await expectCode(editor).toContain("state Outside");

  await editor.getByRole("button", { name: "Move mode" }).click();
  await expect(editor.getByText("drag a state onto a composite frame")).toBeVisible();

  const from = (await element(editor, "Outside").locator("rect").first().boundingBox())!;
  const to = (await element(editor, "Slow").locator("rect").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();

  // Outside now lives inside the composite block
  await expectCode(editor).toMatch(/state Moving \{[\s\S]*state Outside[\s\S]*\}/);
});

// A composite IS a state with children, so the GUI needs a way to put the
// first child in; and `[*]` is scoped per container, so each composite may
// have its own pair.
test("a plain state becomes a composite, and each container takes its own [*]", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(editor, "stateDiagram-v2\n  [*] --> A\n  A --> B\n");
  await expectCode(editor).toContain("A --> B");

  await element(editor, "A").click();
  await editor.getByRole("button", { name: "+ Child state" }).click();
  await expectCode(editor).toMatch(/state A \{[\s\S]*NewState1/);

  // the child is selected, so its container takes the new markers
  const before = await editor.locator("svg [data-element-id]").count();
  await editor.getByRole("button", { name: "+ Start [*]" }).click();
  await editor.getByRole("button", { name: "+ End [*]" }).click();
  await expect(editor.locator("svg [data-element-id]")).toHaveCount(before + 2);

  // the top level already had a start, so asking again there is refused
  await element(editor, "B").click();
  await expect(editor.getByRole("button", { name: "+ Start [*]" })).toHaveAttribute(
    "title",
    /already has a start/,
  );

  // one page load for both: the second case starts from fresh code
  await test.step("+ Child state is refused for a pseudo-state", async () => {
    const editor = await switchEditor(page, "State");
    await setCode(editor, "stateDiagram-v2\n  [*] --> A\n");
    await expectCode(editor).toContain("--> A");
    await element(editor, "state_start").click();
    await expect(editor.getByRole("button", { name: "+ Child state" })).toBeDisabled();
  });
});

// dagre never sees a self-transition, so its label used to be dropped at a
// fixed offset — straight onto the note that sits on that same side.
// The user's original report: selecting a transition showed only its label,
// so the two states it joins — the one thing that identifies it — were
// invisible, and re-pointing it meant deleting it and drawing a new one.
test("a transition names its ends, re-points one and reverses in one action", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(
    editor,
    `stateDiagram-v2
  [*] --> Idle
  Idle --> Running : start
  Idle --> Stopped : halt
`,
  );
  await expectCode(editor).toContain("Idle --> Running : start");

  await clickPathMiddle(page, editor, "transition-2");
  await expect(editor.getByRole("heading", { name: "Transition" })).toBeVisible();
  // exact: the jump button beside each select is labelled "Select From/To …"
  await expect(editor.getByLabel("From", { exact: true })).toHaveValue("Idle");
  await expect(editor.getByLabel("To", { exact: true })).toHaveValue("Running");

  // re-pointing keeps the label, which redrawing the transition would lose
  await editor.getByLabel("To", { exact: true }).selectOption({ label: "Stopped" });
  await expectCode(editor).toContain("Idle --> Stopped : start");
  await expectCode(editor).not.toContain("Idle --> Running : start");

  await editor.getByRole("button", { name: "⇄ Swap ends" }).click();
  await expectCode(editor).toContain("Stopped --> Idle : start");

  // the button beside each end selects that state, so a dense diagram can be
  // walked from the property window rather than hunted for on the canvas
  await editor.getByRole("button", { name: "Select To on the canvas" }).click();
  await expect(editor.getByRole("heading", { name: "State" })).toBeVisible();
  await expect(editor.getByLabel("Label")).toHaveValue("Idle");
});

test("state paint: classDef/class/style render, round trip, and edit from the property window", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(
    editor,
    "stateDiagram-v2\n  [*] --> Still\n  Still --> Moving:::ok\n  state Box {\n    Inner\n  }\n  Moving --> Box\n  classDef breaks fill:#fee2e2,stroke:#dc2626\n  classDef ok fill:#dcfce7\n  class Still breaks\n  style Inner fill:#dbeafe\n",
  );
  await expect(element(editor, "Still").locator("rect").first()).toHaveAttribute("fill", "#fee2e2");
  await expect(element(editor, "Moving").locator("rect").first()).toHaveAttribute("fill", "#dcfce7");
  await expect(element(editor, "Inner").locator("rect").first()).toHaveAttribute("fill", "#dbeafe");
  // (the hidden XState pane may say styling is mermaid-only; the Mermaid pane is clean)
  await expect(editor.locator(".code-warnings:visible")).toHaveCount(0);
  await expectCode(editor).toContain("class Still breaks");
  await expectCode(editor).toContain("class Moving ok");
  await expectCode(editor).toContain("style Inner fill:#dbeafe");

  // the property window shows the class and edits it
  await element(editor, "Still").click();
  const classes = editor.getByRole("group", { name: "Classes" });
  await expect(classes.getByText("breaks")).toBeVisible();
  await classes.getByRole("button", { name: "Remove class breaks" }).click();
  await expectCode(editor).not.toContain("class Still breaks");
  await classes.getByLabel("Add class").selectOption("ok");
  await expectCode(editor).toContain("class Still ok");
  await editor.getByRole("group", { name: "Palette" }).getByRole("button", { name: "Purple" }).click();
  await expectCode(editor).toContain("style Still fill:#f3e8ff,stroke:#9333ea,color:#581c87");
  await expect(element(editor, "Still").locator("rect").first()).toHaveAttribute("fill", "#f3e8ff");

  // a composite and [*] take no paint
  await element(editor, "Box").locator("text").first().click();
  await expect(editor.getByRole("heading", { name: "State" })).toBeVisible();
  await expect(editor.getByRole("group", { name: "Classes" })).toHaveCount(0);
  await expect(editor.getByLabel("Style")).toHaveCount(0);
});

test("state paint on [*] or a composite is dropped with a warning", async ({ page }) => {
  const editor = await openEditor(page, "State");
  await setCode(editor, "stateDiagram-v2\n  [*]:::hot --> A\n  state Box {\n    B\n  }\n  classDef hot fill:#f00\n  class Box hot\n");
  const warnings = editor.locator(".code-warnings:visible");
  await expect(warnings).toContainText("[*] cannot be styled");
  await expect(warnings).toContainText("composite state cannot be styled");
  await expectCode(editor).not.toContain("class Box");
});
