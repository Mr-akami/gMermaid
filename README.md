# gMermaid

A GUI editor for Mermaid diagrams. The same distribution also runs a local MCP
server, so an LLM can hand a diagram to a human for review and read back the
confirmed source.

## Diagrams

Every kind below is a full vertical slice: the Mermaid text parses into the
intermediate model, the canvas and the text stay in sync, a property window
edits the selected element, and the generated text is checked against
mermaid.js itself in the test suite.

| Diagram | Header | Notable support |
| --- | --- | --- |
| Flowchart | `flowchart` / `graph` | 37 node shapes incl. `@{ shape: … }`, line style and both arrow heads, edge length, subgraphs with direction, colors (`classDef`, `class`, `:::`, `style`, `linkStyle`) |
| Sequence | `sequenceDiagram` | activations, `box`, `rect`, `create`/`destroy`, 8 participant types, autonumber, notes |
| Class | `classDiagram` | reversed, two-way and lollipop relations, generics, `*`/`$` classifiers, annotations, notes, namespaces |
| State | `stateDiagram-v2` | composites, concurrency regions, choice/fork/join, self-transitions, block notes, colors on simple states (`classDef`, `class`, `:::`, `style`), **editable as an XState v5 machine** |
| Requirement | `requirementDiagram` | 6 requirement types, elements, 7 relation types, risk and verify method |
| User journey | `journey` | sections, tasks, scores, actors |
| Timeline | `timeline` | sections, periods, multiple events per period |
| Gantt | `gantt` | date formats, durations, `after`/`until` dependencies, milestones, excludes |
| Mindmap | `mindmap` | indentation hierarchy, 7 node shapes, icons, drag to re-parent |
| ER | `erDiagram` | entities with typed attributes (`PK`/`FK`/`UK`, comments, aliases), all 4 cardinalities per end, identifying and non-identifying relationships, labels |
| Quadrant chart | `quadrantChart` | title, both axes, 4 quadrant labels, points — **drag a point to edit its x / y** (the one diagram whose coordinates are data); point styling dropped with a warning |
| Architecture | `architecture-beta` | nested groups, services with icons, junctions, edges with T/B/L/R port sides, arrows, `{group}` border edges; the layout follows the port sides |
| Git graph | `gitGraph` | `commit` (id/message/tags/type), `branch` with order, `checkout`/`switch`, `merge`, `cherry-pick`, LR/TB/BT; the editor keeps the script runnable |

### State diagrams are also XState machines

The State tab's code pane has two tabs, Mermaid and XState. Both are
projections of the same model (see `docs/adr/0002-*.md`): type an XState v5
machine and the canvas and the Mermaid text follow; edit the Mermaid text and
the machine follows. Detail mermaid has no syntax for — `entry`/`exit`
actions, `invoke`, guards, delays, `context`, the `setup({ … })` block — is
kept in the model, so a GUI or Mermaid edit does not quietly delete it.

The XState text is read as data, never executed: the config must be plain
literals, with actions, guards, actors and delays named in `setup({ … })` and
referenced as strings. Anything outside that subset is refused by name rather
than dropped, and what the XState projection itself cannot say (notes, layout
direction, a concurrency region holding several states) is reported under the
pane.

A machine written as application code — TypeScript, transitions that are
functions returning `{ target, … }`, actors made by `createAsyncLogic` — can be
drawn read-only with `gmermaid from-xstate <file> [--machine NAME] [-o out.mmd]`.
It reads the source without running it, draws the state tree, events, `after`
and `always` transitions and each `invoke`'s `onDone` / `onError`, marks
outcomes chosen by code with `ƒ`, and lists what it leaves out. The picture is
never written back to the code.

Flowcharts keep their colors (`classDef`, `class`, `:::`, `style`,
`linkStyle`), and a node, subgraph or edge can be marked Added / Removed /
Changed from the property window, which is how a PR's before/after reads at a
glance. The property window also lists an element's classes, applies any
`classDef` the diagram defines, and offers a color palette that writes plain
`fill` / `stroke` / `color` into its `style`. State diagrams keep the same
colors on simple states (mermaid paints neither `[*]` nor a composite
frame). Every other kind accepts styling and interaction syntax (`classDef`,
`style`, `:::`, `click`, `%%` comments) on import and drops it, and each
dropped statement is listed under the code pane so nothing goes missing
quietly.

Everything ships as one npm package: [`@mr-akami/gmermaid`](https://www.npmjs.com/package/@mr-akami/gmermaid).

## Edit a diagram yourself

```sh
npx @mr-akami/gmermaid
```

Opens the editor in your default browser, served from `127.0.0.1` on a random
port. The canvas and the Mermaid text stay in sync; work in progress is kept in
the browser's local storage.

## Use from an LLM

Coding agents with a shell (Claude Code, Codex, …) can use the CLI instead of
MCP, through a skill that has the agent write a diagram to a file,
`gmermaid open` it for you, and `gmermaid wait` for you to edit it and send it
back with a note:

```text
/plugin install gmermaid --marketplace Mr-akami/gMermaid   # Claude Code
```

```sh
npx skills add Mr-akami/gMermaid                           # Codex, Cursor, …
```

See the [package README](packages/mcp/README.md#use-it-from-a-coding-agent-cli--skill).
The skill's source is [`plugins/gmermaid`](plugins/gmermaid).

Install the local STDIO server in Codex, ChatGPT desktop, or another MCP client:

```sh
codex mcp add gmermaid -- npx -y @mr-akami/gmermaid mcp
```

For clients configured with JSON, use:

```json
{
  "mcpServers": {
    "gmermaid": {
      "command": "npx",
      "args": ["-y", "@mr-akami/gmermaid", "mcp"]
    }
  }
}
```

The LLM calls `review_mermaid` with Mermaid source for any diagram kind above. MCP Apps-capable clients show the editor inline; other local clients open it in the default browser. After the user selects **Send to agent**, the LLM receives the canonical source through `get_mermaid_review`.

ChatGPT web does not read local MCP configuration; use ChatGPT desktop or another local MCP client for the `npx` distribution.

`@gmermaid/mcp` was the pre-consolidation name and is no longer updated; use
`@mr-akami/gmermaid` instead.

## Development

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm --filter @mr-akami/gmermaid build
```

The published CLI lives in `packages/mcp`; the editor UI it bundles comes from
`packages/app`, shared with the MCP review surface.

## Releases

Releases of `@mr-akami/gmermaid` use calendar versions such as `2026.817.0`. tagpr
keeps a release pull request up to date on `main`. Merging that pull request
creates the tag and GitHub Release, runs the full verification suite, and
publishes the package to npm through trusted publishing.

The version format is `YYYY.MMDD.MICRO`; `MICRO` increments when more than one
release is made on the same day.

For release setup and first-publish instructions, see
[`docs/releasing.md`](docs/releasing.md).

## License

MIT
