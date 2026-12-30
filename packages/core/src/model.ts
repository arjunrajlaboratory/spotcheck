// All review data is serializable. UI elements and speech inputs stay in their host.
/** UTF-16 offsets relative to the target and optional end block. The end is exclusive. */
export interface GlanceSpan {
  start: number;
  end: number;
  endPath?: string;
}

export interface GlanceTarget {
  label: string;
  section: string;
  /** A locator meaningful to the host, such as a CSS selector. */
  path: string;
  quote: string;
  span?: GlanceSpan;
  /** The one-based ordinal of a sentence within this block. */
  sentence?: number;
  context?: string;
}

export interface GlanceNote {
  id: string;
  text: string;
  target: GlanceTarget;
}

export interface GlanceDocument {
  title: string;
  url?: string;
  notes: GlanceNote[];
}

/** Update a note in its current position, or append a new one. */
export function upsertNote(doc: GlanceDocument, note: GlanceNote): void {
  const i = doc.notes.findIndex((entry) => entry.id === note.id);
  if (i === -1) doc.notes.push(note);
  else doc.notes[i] = note;
}

export function removeNote(doc: GlanceDocument, id: string): void {
  const i = doc.notes.findIndex((entry) => entry.id === id);
  if (i !== -1) doc.notes.splice(i, 1);
}
