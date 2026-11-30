// The header of a shared-file session: which file, its save state, and the
// "Send to agent" form. Shared by the diagram and the Markdown document view.

export interface SessionHeaderProps {
  readonly title?: string | undefined;
  readonly file: string;
  readonly status: string;
  readonly attention: boolean;
  readonly lost: boolean;
  readonly valid: boolean;
  readonly saveError?: string | undefined;
  readonly comment: string;
  readonly onComment: (comment: string) => void;
  readonly returning: boolean;
  readonly canSend: boolean;
  readonly onSend: () => void;
}

export function SessionHeader(p: SessionHeaderProps) {
  return (
    <header className="review-header">
      <div className="session-id">
        <strong>{p.title ?? "gMermaid"}</strong>
        <code className="session-file">{p.file}</code>
        <span className={p.attention ? "session-status attention" : "session-status"} role="status">
          {p.status}
        </span>
      </div>
      <form
        className="review-actions"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSend();
        }}
      >
        {!p.valid && <span className="review-error">Fix the syntax errors first</span>}
        {p.saveError !== undefined && <span className="review-error">{p.saveError}</span>}
        <input
          className="handback-comment"
          aria-label="Note for the agent"
          placeholder="Note for the agent (optional)"
          value={p.comment}
          disabled={p.lost}
          onChange={(e) => p.onComment(e.target.value)}
        />
        <button type="submit" className="primary" disabled={p.lost || !p.valid || p.returning || !p.canSend}>
          {p.returning ? "Sending…" : "Send to agent"}
        </button>
      </form>
    </header>
  );
}

export type SaveState = "idle" | "saved" | "error";

/** One line on where the file stands, most urgent first. */
export function sessionStatus(s: { lost: boolean; saveState: SaveState; agentUpdated: boolean; returned: number | undefined }): string {
  return s.lost
    ? "Session ended"
    : s.saveState === "error"
      ? "Couldn't save"
      : s.agentUpdated
        ? "Updated by the agent"
        : s.returned !== undefined
          ? `Sent to the agent (round ${s.returned})`
          : s.saveState === "saved"
            ? "Saved to file"
            : "Edits save to the file automatically";
}
