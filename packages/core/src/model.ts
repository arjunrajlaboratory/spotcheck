import type { ReactionKey } from './reactions.js';

// All review data is serializable. UI elements and speech inputs stay in their host.
/** UTF-16 offsets relative to the target and optional end block. The end is exclusive. */
export interface SpotCheckSpan {
  start: number;
  end: number;
  endPath?: string;
}

export interface SpotCheckTarget {
  label: string;
  section: string;
  /** A locator meaningful to the host, such as a CSS selector. */
  path: string;
  quote: string;
  span?: SpotCheckSpan;
  /** The one-based ordinal of a sentence within this block. */
  sentence?: number;
  context?: string;
  /** Optional plain-text explanation supplied by the report author. */
  guide?: string;
}

export interface SpotCheckNote {
  id: string;
  text: string;
  target: SpotCheckTarget;
  reaction?: ReactionKey;
}

export interface SpotCheckDocument {
  title: string;
  url?: string;
  notes: SpotCheckNote[];
}

/** Update a note in its current position, or append a new one. */
export function upsertNote(doc: SpotCheckDocument, note: SpotCheckNote): void {
  const i = doc.notes.findIndex((entry) => entry.id === note.id);
  if (i === -1) doc.notes.push(note);
  else doc.notes[i] = note;
}

export function removeNote(doc: SpotCheckDocument, id: string): void {
  const i = doc.notes.findIndex((entry) => entry.id === id);
  if (i !== -1) doc.notes.splice(i, 1);
}
