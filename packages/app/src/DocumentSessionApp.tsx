import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { detectDiagramKind } from "@gmermaid/mermaid-parser";
import {
  parseMarkdownDoc,
  replaceBlock,
  replaceMermaidBody,
  replaceTable,
  serializeMarkdownDoc,
  type MarkdownDoc,
  type TableModel,
} from "@gmermaid/markdown-doc";
import { DIAGRAMS } from "./diagrams";
import { afterEdit, rekey, type DocView } from "./docBlocks";
import type { FileSessionApi } from "./FileSessionApp";
import { KeyScopeContext } from "./keyScope";
import { SessionHeader, sessionStatus, type SaveState } from "./SessionHeader";
import { TableBlock } from "./TableBlock";

// A Markdown file an agent shared with `gmermaid open`, shown as one
// document: prose read-only, each mermaid block in the editor for its kind,
// each table in a grid. The file stays the master copy: an edit rewrites
// only its own block and saves the whole text; a change from the agent
// replaces only the blocks whose text changed.

export interface DocumentSessionAppProps {
  readonly file: string;
  readonly title?: string | undefined;
  readonly api: FileSessionApi;
}

const SAVE_DELAY_MS = 400;

interface MermaidBlockProps {
  readonly body: string;
  /** The diagram as the editor now writes it, or null once it is back to
   * what was loaded. */
  readonly onBody: (body: string | null) => void;
  readonly onValidity: (valid: boolean) => void;
}

function MermaidBlock({ body, onBody, onValidity }: MermaidBlockProps) {
  const [initial] = useState(() => body.replace(/\r\n/g, "\n"));
  const def = useMemo(() => DIAGRAMS.find((d) => d.kind === detectDiagramKind(initial)), [initial]);
  // the editor first writes its own form of what it loaded; only text that
  // differs from that is an edit
  const loaded = useRef<string | undefined>(undefined);
  const edited = useRef(false);
  const latest = useRef({ onBody, onValidity });
  latest.current = { onBody, onValidity };
  const handleCode = useCallback((code: string) => {
    if (loaded.current === undefined) loaded.current = code;
    else if (code !== loaded.current) {
      edited.current = true;
      latest.current.onBody(code);
    } else if (edited.current) {
      edited.current = false;
      latest.current.onBody(null);
    }
  }, []);
  const handleValidity = useCallback((valid: boolean) => latest.current.onValidity(valid), []);

  if (def === undefined) {
    return (
      <div className="doc-diagram-unsupported">
        <p>gMermaid does not edit this kind of diagram; it stays as written.</p>
        <pre>{initial}</pre>
      </div>
    );
  }
  return (
    <section className="review-editor">
      <def.Editor initialCode={initial} mode="review" onCodeChange={handleCode} onValidityChange={handleValidity} />
    </section>
  );
}

export function DocumentSessionApp({ file, title, api }: DocumentSessionAppProps) {
  const [view, setView] = useState<DocView | undefined>(undefined);
  const viewRef = useRef<DocView | undefined>(undefined);
  /** Each block's text as loaded, to put back when an edit is undone. */
  const originals = useRef(new Map<string, string>());
  const [active, setActive] = useState<string | undefined>(undefined);
  const [validity, setValidity] = useState<Readonly<Record<string, boolean>>>({});
  const [fileError, setFileError] = useState<string | undefined>(undefined);
  const [agentUpdated, setAgentUpdated] = useState(false);
  const [lost, setLost] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | undefined>(undefined);
  const [comment, setComment] = useState("");
  const [returning, setReturning] = useState(false);
  const [returned, setReturned] = useState<number | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const first = useRef(true);

  const show = useCallback((next: DocView) => {
    viewRef.current = next;
    next.keys.forEach((k, i) => {
      if (!originals.current.has(k)) originals.current.set(k, next.doc.blocks[i]!.raw);
    });
    setView(next);
  }, []);

  useEffect(
    () =>
      api.subscribe(
        (snap) => {
          if (snap.error !== undefined) {
            setFileError(snap.error);
            return;
          }
          setFileError(undefined);
          if (!first.current) setAgentUpdated(true);
          first.current = false;
          // an outside change wins over an edit still waiting to be saved
          clearTimeout(timer.current);
          timer.current = undefined;
          show(rekey(parseMarkdownDoc(snap.text), viewRef.current));
        },
        () => setLost(true),
      ),
    [api, show],
  );

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const current = viewRef.current;
    if (current === undefined) return;
    try {
      if (await api.save(serializeMarkdownDoc(current.doc))) {
        setSaveState("saved");
        setAgentUpdated(false);
      }
      setSaveError(undefined);
    } catch (cause) {
      setSaveState("error");
      setSaveError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [api]);

  /** Apply an edit to the block `key` names, then save after a pause. */
  const editBlock = useCallback(
    (key: string, change: (doc: MarkdownDoc, index: number) => MarkdownDoc) => {
      const current = viewRef.current;
      const index = current?.keys.indexOf(key) ?? -1;
      if (current === undefined || index === -1) return;
      show(afterEdit(current, change(current.doc, index)));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush, show],
  );

  const onBody = useCallback(
    (key: string, body: string | null) =>
      editBlock(key, (doc, i) => (body === null ? replaceBlock(doc, i, originals.current.get(key)!) : replaceMermaidBody(doc, i, body))),
    [editBlock],
  );
  const onTable = useCallback(
    (key: string, table: TableModel | null) =>
      editBlock(key, (doc, i) => (table === null ? replaceBlock(doc, i, originals.current.get(key)!) : replaceTable(doc, i, table))),
    [editBlock],
  );
  const onValidity = useCallback((key: string, valid: boolean) => {
    setValidity((v) => (v[key] === valid ? v : { ...v, [key]: valid }));
  }, []);

  const valid = view === undefined || view.keys.every((k) => validity[k] !== false);

  async function handBack() {
    const current = viewRef.current;
    if (current === undefined || !valid || returning) return;
    setReturning(true);
    setSaveError(undefined);
    try {
      clearTimeout(timer.current);
      timer.current = undefined;
      const { round } = await api.handBack(serializeMarkdownDoc(current.doc), comment);
      setReturned(round);
      setComment("");
      setAgentUpdated(false);
      setSaveState("saved");
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReturning(false);
    }
  }

  return (
    <main className="review-app file-session document-session">
      <SessionHeader
        title={title}
        file={file}
        status={sessionStatus({ lost, saveState, agentUpdated, returned })}
        attention={agentUpdated || lost || saveState === "error"}
        lost={lost}
        valid={valid}
        saveError={saveError}
        comment={comment}
        onComment={setComment}
        returning={returning}
        canSend={view !== undefined}
        onSend={() => void handBack()}
      />
      {fileError !== undefined && (
        <div className="code-banner" role="alert">
          The document can't be opened; waiting for the agent to fix it: {fileError}
        </div>
      )}
      <div className="doc-body">
        <article className="doc-blocks">
          {view?.doc.blocks.map((block, i) => {
            const key = view.keys[i]!;
            const isActive = active === key;
            return (
              <div
                key={key}
                className={`doc-block doc-${block.kind}${isActive ? " active" : ""}`}
                data-block-kind={block.kind}
                onPointerDownCapture={() => setActive(key)}
                onFocusCapture={() => setActive(key)}
                // a diagram zooms on the wheel only once it is being worked
                // in; until then the wheel scrolls the document
                onWheelCapture={(e) => {
                  if (!isActive) e.stopPropagation();
                }}
              >
                <KeyScopeContext.Provider value={isActive}>
                  {block.kind === "prose" ? (
                    <div className="doc-prose">{block.raw.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, "")}</div>
                  ) : block.kind === "mermaid" ? (
                    <MermaidBlock body={block.body} onBody={(b) => onBody(key, b)} onValidity={(v) => onValidity(key, v)} />
                  ) : (
                    <TableBlock table={block.table} onChange={(t) => onTable(key, t)} />
                  )}
                </KeyScopeContext.Provider>
              </div>
            );
          })}
        </article>
      </div>
    </main>
  );
}
