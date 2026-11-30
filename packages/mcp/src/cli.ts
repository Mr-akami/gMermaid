import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { packageVersion } from "./metadata";
import { drawMachine } from "./fromXState";
import { runClose, runOpen, runServe, runStatus, runWait } from "./fileCommands";
import { installSkill, type SkillTarget } from "./installSkill";
import { createGMermaidServer } from "./server";
import { StandaloneEditorServer } from "./standalone";
import { extractBlocks, formatReports, hasErrors, validateBlock, withMermaidJs } from "./validate";

const DIST_DIR = dirname(fileURLToPath(import.meta.url));

function help(): string {
  return `gMermaid ${packageVersion()}

Usage:
  gmermaid                     Open the local Mermaid editor
  gmermaid editor              Open the local Mermaid editor
  gmermaid validate <file|->…  Check Mermaid files (.mmd, or the mermaid
                               blocks of a .md); exit 1 on any error

  gmermaid from-xstate <file> [--machine NAME] [-o OUT.mmd]
                               Draw an XState machine written as code
                               (TypeScript, function transitions) as a
                               stateDiagram. Read-only: a picture of the
                               code, never written back

Share a diagram file with the user (for agents):
  gmermaid open <file> [--title T] [--no-browser]
                               Show the file in the editor and return at once.
                               The file is shared both ways: edits to it show
                               in the editor, the user's edits are saved to it.
                               A .md opens as a document: its mermaid blocks
                               and tables are editable, the prose read-only
  gmermaid wait <file> [--timeout SEC] [--json]
                               Wait until the user sends the file back
                               (default: until sent back or the editor is closed); prints their note and the
                               diagram (or whole document). Exit 3: not yet, run again
  gmermaid close <file>        Stop sharing the file
  gmermaid status              List shared files

  gmermaid install-skill [--project | --dir PATH]
                               Install the agent skill (default
                               ~/.claude/skills; --project: ./.claude/skills)

  gmermaid mcp                 Run the MCP STDIO server
  gmermaid --help              Show this help
  gmermaid --version           Show the version
`;
}

/** A usage mistake: printed with a pointer to --help, exit 2. */
class UsageError extends Error {}

function noArgs(command: string, args: readonly string[]): void {
  if (args.length > 0) throw new UsageError(`${command}: unexpected arguments: ${args.join(" ")}`);
}

async function runEditor(): Promise<void> {
  const server = new StandaloneEditorServer(readFileSync(join(DIST_DIR, "editor.html"), "utf8"));
  const url = await server.open();
  console.error(`gMermaid is running at ${url}`);
  console.error("Press Ctrl+C to stop.");
  const shutdown = () => {
    server.close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

async function runMcp(): Promise<void> {
  const instance = createGMermaidServer();
  const keepAlive = setInterval(() => {}, 60 * 60_000);
  async function shutdown(): Promise<void> {
    clearInterval(keepAlive);
    await instance.close();
    process.exit(0);
  }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  const input = new PassThrough();
  const output = new PassThrough();
  process.stdin.pipe(input);
  output.pipe(process.stdout);
  await instance.server.connect(new StdioServerTransport(input, output));
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function runValidate(files: readonly string[]): Promise<number> {
  if (files.length === 0) throw new UsageError("validate: give at least one file, or - for stdin");
  let failed = false;
  for (const file of files) {
    let text: string;
    try {
      text = file === "-" ? await readStdin() : readFileSync(file, "utf8");
    } catch (cause) {
      console.log(`${file}: error: ${cause instanceof Error ? cause.message : String(cause)}`);
      failed = true;
      continue;
    }
    const { mermaidRejects } = await import("./mermaidCheck");
    const reports = await Promise.all(extractBlocks(file, text).map((b) => withMermaidJs(b, validateBlock(b), mermaidRejects)));
    for (const line of formatReports(file, reports)) console.log(line);
    failed ||= hasErrors(reports);
  }
  return failed ? 1 : 0;
}

const [command, ...rest] = process.argv.slice(2);

try {
  if (command === "--help" || command === "-h" || command === "help") {
    noArgs(command, rest);
    process.stdout.write(help());
  } else if (command === "--version" || command === "-v") {
    noArgs(command, rest);
    process.stdout.write(`${packageVersion()}\n`);
  } else if (command === "mcp") {
    noArgs(command, rest);
    await runMcp();
  } else if (command === "validate") {
    process.exitCode = await runValidate(rest);
  } else if (command === "from-xstate") {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { machine: { type: "string" }, out: { type: "string", short: "o" } },
    });
    const [file, ...extra] = positionals;
    if (file === undefined || extra.length > 0) throw new UsageError("from-xstate: give exactly one file");
    const drawn = drawMachine(file, readFileSync(file, "utf8"), values.machine);
    if (!drawn.ok) {
      console.error(drawn.message);
      process.exitCode = 1;
    } else {
      for (const n of drawn.notes) console.error(n);
      if (values.out === undefined) process.stdout.write(drawn.mermaid);
      else writeFileSync(values.out, drawn.mermaid);
    }
  } else if (command === "open") {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { title: { type: "string" }, "no-browser": { type: "boolean" } },
    });
    const [file, ...extra] = positionals;
    if (file === undefined || extra.length > 0) throw new UsageError("open: give exactly one file");
    process.exitCode = await runOpen(file, { title: values.title, browser: values["no-browser"] !== true, cliPath: fileURLToPath(import.meta.url) });
  } else if (command === "wait") {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { timeout: { type: "string" }, json: { type: "boolean" } },
    });
    const [file, ...extra] = positionals;
    if (file === undefined || extra.length > 0) throw new UsageError("wait: give exactly one file");
    const given = values.timeout === undefined ? undefined : Number(values.timeout);
    if (given !== undefined && (!Number.isFinite(given) || given < 0)) throw new UsageError("wait: --timeout takes seconds");
    const timeoutSec = given ?? Infinity;
    process.exitCode = await runWait(file, { timeoutSec, json: values.json === true });
  } else if (command === "close") {
    const [file, ...extra] = rest;
    if (file === undefined || extra.length > 0) throw new UsageError("close: give exactly one file");
    process.exitCode = await runClose(file);
  } else if (command === "status") {
    noArgs(command, rest);
    process.exitCode = await runStatus();
  } else if (command === "install-skill") {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { project: { type: "boolean" }, dir: { type: "string" } },
    });
    if (positionals.length > 0 || (values.project === true && values.dir !== undefined)) {
      throw new UsageError("install-skill: give --project or --dir PATH, not both");
    }
    const target: SkillTarget =
      values.dir !== undefined ? { kind: "dir", path: values.dir } : values.project === true ? { kind: "project" } : { kind: "user" };
    const { path, status } = installSkill(join(DIST_DIR, "..", "skill", "gmermaid", "SKILL.md"), target);
    console.log(`${status === "unchanged" ? "Already up to date" : status === "updated" ? "Updated" : "Installed"}: ${path}`);
  } else if (command === "serve") {
    // internal: the detached process behind `open`
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { title: { type: "string" }, display: { type: "string" } },
    });
    const file = positionals[0];
    if (file === undefined) throw new UsageError("serve: give a file");
    await runServe(file, values.display ?? file, values.title, readFileSync(join(DIST_DIR, "review.html"), "utf8"));
  } else if (command === undefined || command === "editor") {
    noArgs(command ?? "editor", rest);
    await runEditor();
  } else {
    throw new UsageError(`Unknown command: ${command}`);
  }
} catch (cause) {
  if (cause instanceof UsageError) {
    console.error(`${cause.message}\n\n${help()}`);
    process.exit(2);
  }
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
