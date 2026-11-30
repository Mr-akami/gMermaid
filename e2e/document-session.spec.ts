import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileSessionServer, type FileSessionInfo } from "../packages/mcp/src/fileSession";

// `gmermaid open doc.md` end to end: the real file-session server, serving the
// real review page, on a real file. The page is built once for this file.

const DOC = [
  "# Release review",
  "",
  "Some prose with a | pipe that is not a table.",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[Start] --> B[End]",
  "```",
  "",
  "| Item | Owner | Done |",
  "|:-----|-------|-----:|",
  "| api  | ann   | no   |",
  "| ui   | bob   | yes  |",
  "",
  "Closing words.",
  "",
].join("\n");

const TABLE = DOC.slice(DOC.indexOf("| Item"), DOC.indexOf("\nClosing"));

test.describe.configure({ mode: "serial" });

let html: string;
let dir: string;
let file: string;
let server: FileSessionServer;
let info: FileSessionInfo;

test.beforeAll(() => {
  const out = mkdtempSync(join(tmpdir(), "gmermaid-e2e-review-"));
  execFileSync("pnpm", ["--filter", "@mr-akami/gmermaid", "exec", "vite", "build", "--outDir", out, "--emptyOutDir", "--logLevel", "error"], { stdio: "inherit" });
  html = readFileSync(join(out, "review.html"), "utf8");
  rmSync(out, { recursive: true, force: true });
});

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "gmermaid-e2e-doc-"));
  file = join(dir, "review.md");
  writeFileSync(file, DOC);
  server = new FileSessionServer({ file, displayName: "review.md", title: "Release", html });
  info = await server.start();
});

test.afterEach(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const onDisk = () => readFileSync(file, "utf8");

test("editing one table cell rewrites only that table in the file", async ({ page }) => {
  await page.goto(info.url);
  await expect(page.locator(".doc-prose").first()).toContainText("Release review");
  // the diagram's editor is up, and loading it wrote nothing
  await expect(page.locator(".doc-mermaid svg").first()).toBeVisible();

  await page.locator('[data-cell="1:1"]').click();
  const input = page.getByLabel("Cell 1:1");
  await input.fill("carol");
  await input.press("Enter");

  await expect.poll(onDisk).not.toBe(DOC);
  const edited = "| Item | Owner | Done |\n| :-- | --- | --: |\n| api | carol | no |\n| ui | bob | yes |\n";
  expect(onDisk()).toBe(DOC.replace(TABLE, edited));
});

test("table edits: Tab moves on, Ctrl+B bolds, rows and columns move, undo restores the file", async ({ page }) => {
  await page.goto(info.url);
  await page.locator('[data-cell="2:0"]').click();
  await page.getByLabel("Cell 2:0").press("Control+b");
  await page.getByLabel("Cell 2:0").press("Tab");
  await expect(page.getByLabel("Cell 2:1")).toBeFocused();
  await page.getByLabel("Cell 2:1").press("Escape");
  await page.getByRole("button", { name: "↑" }).click();
  await expect.poll(onDisk).toContain("| **ui** | bob | yes |\n| api | ann | no |");

  await page.locator(".table-grid").press("Control+z");
  await page.locator(".table-grid").press("Control+z");
  await expect.poll(onDisk).toBe(DOC);
});

test("pasting spreadsheet cells grows the table", async ({ page }) => {
  await page.goto(info.url);
  await page.locator('[data-cell="2:2"]').click();
  await page.getByLabel("Cell 2:2").press("Escape");
  await page.locator(".table-grid").evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "yes\tP1\nmaybe\tP2\n");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect.poll(onDisk).toContain("| ui | bob | yes | P1 |\n|  |  | maybe | P2 |");
});

test("an agent edit shows up, and Send to agent hands back the whole document", async ({ page }) => {
  await page.goto(info.url);
  await expect(page.locator(".doc-mermaid svg").first()).toBeVisible();
  await page.locator('[data-cell="1:0"]').click();
  await page.getByLabel("Cell 1:0").press("Escape");
  writeFileSync(file, DOC.replace("Closing words.", "Closing words, revised."));
  await expect(page.getByText("Closing words, revised.")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Updated by the agent");
  // the table the agent did not touch was not reloaded: its selection is still there
  await expect(page.locator('[data-cell="1:0"]')).toHaveClass("selected");

  await page.getByLabel("Note for the agent").fill("ship it");
  await page.getByRole("button", { name: "Send to agent" }).click();
  await expect(page.getByRole("status")).toHaveText(/Sent to the agent/);
  const h = await server.nextHandoff(0);
  expect(h).toMatchObject({ comment: "ship it", markdown: DOC.replace("Closing words.", "Closing words, revised.") });
});

test("keys go to the diagram last worked in, not to every diagram", async ({ page }) => {
  const two = "```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\nflowchart LR\n  C --> D\n```\n";
  writeFileSync(file, two);
  await page.goto(info.url);
  const [first, second] = [page.locator(".doc-mermaid").nth(0), page.locator(".doc-mermaid").nth(1)];
  await expect(second.locator('[data-element-id="D"]')).toBeVisible();

  await second.locator('[data-element-id="D"]').click();
  await page.keyboard.press("Delete");
  await expect.poll(onDisk).not.toContain("D");
  await first.locator('[data-element-id="B"]').click();
  await page.keyboard.press("Delete");
  await expect.poll(onDisk).not.toContain("B");
  await page.keyboard.press("Control+z");
  await expect.poll(onDisk).toContain("B");
  expect(onDisk()).not.toContain("D");
});
