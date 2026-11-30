---
name: gmermaid
description: Show a design to the user as a Mermaid diagram they can edit in a GUI (gMermaid), and take their edits and notes back. Use when designing or explaining architecture, flows, sequences, states, classes, requirements or plans and a picture would help the user check it; when the user asks to "draw", "diagram", "visualize" or "show" a design; or when they want to edit a diagram themselves. Also validates Mermaid files.
---

# gMermaid: design with the user through a shared diagram

gMermaid opens a Mermaid file in a browser editor (canvas + code side by side).
The **file is the master copy, both ways**: when you edit the file, the editor
updates; when the user edits in the editor, their change is saved into the
file. When the user is done, they press **Send to agent** (optionally with a
note), and `gmermaid wait` hands that to you.

Run it as `gmermaid` if installed, otherwise `npx -y @mr-akami/gmermaid`.

## The loop

1. **Write the diagram to a file**, e.g. `docs/design/<topic>.mmd`. One diagram
   per file. Pick the kind that fits: `flowchart`, `sequenceDiagram`,
   `classDiagram`, `stateDiagram-v2`, `requirementDiagram`, `journey`,
   `timeline`, `gantt`, `mindmap`, `usecase-beta`, `erDiagram`, `quadrantChart`, `gitGraph`, `architecture-beta`.
2. **Validate**: `gmermaid validate docs/design/<topic>.mmd`. Fix every
   `error` line (it names the line). It checks with gMermaid's parser AND
   the real Mermaid.js, the same two the editor uses before it lets the user
   send the diagram back. A `warning` means the editor will drop
   that statement when the user edits (e.g. `click`, or styling in any kind
   but `flowchart` and `stateDiagram`) — prefer to leave such statements out.
3. **Show it**: `gmermaid open docs/design/<topic>.mmd --title "<what this is>"`.
   It returns at once. Tell the user in one or two lines what to look at and
   that they can edit it and press **Send to agent** when done.
4. **Wait for the user to send it back**: `gmermaid wait docs/design/<topic>.mmd`.
   - In Claude Code, run it with `run_in_background: true` so the conversation
     stays free; you are notified when it prints.
   - Exit 0: it printed the user's note, whether they edited, and the
     diagram as it now stands. It has no timeout: it waits until the user
     sends it back, so one background `wait` costs nothing while they work.
     Exit 4: the user closed the editor (the session ends with the last
     tab); the file already holds their edits, `open` again if needed.
     Exit 3 only happens if you passed `--timeout`.
5. **Act on it**: what the user sends back is their review of the design. Read
   their note and compare the diagram with what you proposed — changed
   nodes, edges and labels are decisions the user made. Fix or reconsider the
   design accordingly (code, plan, docs), then update the file to match; the
   editor shows your change immediately. Validate again, say briefly what you
   changed, and go back to step 4.
6. **Finish**: `gmermaid close docs/design/<topic>.mmd` when the design is
   settled. If the diagram belongs in a Markdown doc, copy the final file
   content into a ```mermaid block there, or review the doc itself (below).

The user may also ask for diagram changes in chat while the editor is open:
just edit the file — do not reopen it. `gmermaid status` lists open files.

## Reviewing a Markdown document

When the design is a document that mixes prose, diagrams and tables, open the
`.md` itself: `gmermaid open docs/design/<topic>.md`. The user sees it as one
page. Prose is read-only, each ```mermaid block opens in the diagram editor,
and each GFM pipe table (`| a | b |` with a `|---|---|` row) is an editable
grid. The loop is the same, with these differences:

- `wait` prints the whole document as it stands, not a mermaid fence. Diff it
  against what you wrote: an edit rewrites only the block the user changed
  (a table the user edited comes back as `| a | b |` / `| --- | --- |`);
  every other byte is as you left it.
- `validate` checks each mermaid block; `open` warns about broken ones. A
  broken block stays as written and blocks **Send to agent** until fixed.
- Diagram kinds gMermaid does not edit (e.g. `pie`) show as text and are kept.

## Explaining a change (PR before/after)

Use a `flowchart` with `subgraph before` / `subgraph after` (or one graph) and
mark what the change did with these class names. The editor's **Mark** select
writes the same ones, so the user's edits and yours agree:

```mermaid
flowchart LR
  subgraph before["Before"]
    A1[parser] --> D1[drops colors]:::removed
  end
  subgraph after["After"]
    A2[parser] --> K2[keeps colors]:::added
    K2 --> R2[renderer]:::changed
  end
  classDef added fill:#dcfce7,stroke:#16a34a,color:#14532d
  classDef removed fill:#fee2e2,stroke:#dc2626,color:#7f1d1d,stroke-dasharray:5 3
  classDef changed fill:#fef9c3,stroke:#ca8a04,color:#713f12
```

Flowchart keeps `classDef`, `class`, `:::`, `style` and `linkStyle <n>`;
stateDiagram keeps `classDef`, `class`, `:::` and `style` on simple states
(not on `[*]` or a composite); other kinds drop them. Node positions come from auto layout and are not
saved: change structure (subgraph membership, edge order, `direction`) to
move things. In the editor the user does the same with **Move mode**: drag a
node onto a subgraph to put it there, or onto bare canvas to take it out.

## Notes

- Read the file again before editing it: the user may have changed it in the
  editor since you last looked.
- Nodes the user adds in the GUI get generated ids (`nod_1a2b…`). Keep them, or
  rename consistently in every edge that uses them.
- `gmermaid validate` also checks every ```mermaid block in a `.md` file and
  reads stdin with `-`; use it whenever you write Mermaid anywhere.
- To show an XState machine that exists as code, don't redraw it by hand:
  `gmermaid from-xstate <machine.ts> -o docs/design/<topic>.mmd` draws it
  (read-only picture of the code), then `open` that file as usual.
