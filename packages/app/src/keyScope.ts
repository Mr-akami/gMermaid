import { createContext } from "react";

/** Whether the editors below answer keyboard shortcuts (undo, delete,
 * paste, Ctrl+\). A Markdown document shows many editors at once; only the
 * block the person last worked in takes the keys. */
export const KeyScopeContext = createContext(true);
