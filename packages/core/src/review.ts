import type { SpotCheckDocument, SpotCheckTarget } from './model.js';

import { reactions, isReactionKey } from './reactions.js';

// Page excerpts are quoted as data. The host decides where to send the review.
const oneLine = (value: string) =>
  String(value || '')
    .replace(/\s+/gu, ' ')
    .trim();
const quote = (value: string) =>
  String(value)
    .split(/\r\n?|\n/)
    .map((line) => '> ' + line)
    .join('\n');

export function link(raw = '') {
  try {
    const u = new URL(raw);
    return u.protocol === 'file:' ? 'Local HTML file' : u.origin + u.pathname;
  } catch {
    return '';
  }
}

export async function key(tabId: number, raw: string) {
  const url = new URL(raw);
  if (!/^#(?:!|\/)/.test(url.hash)) url.hash = '';
  // Identify separate query-based documents without retaining raw query strings.
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.href));
  return (
    'review:' +
    tabId +
    ':' +
    Array.from(new Uint8Array(bytes), (c) => c.toString(16).padStart(2, '0')).join('')
  );
}

export function label(target: SpotCheckTarget) {
  return (
    target.label +
    (target.sentence ? ' · Sentence ' + target.sentence : target.span ? ' · Selection' : '')
  );
}

export function format(review: SpotCheckDocument, source = '') {
  const lines = [
    '# Review of ' + oneLine(review.title),
    link(review.url),
    '',
    'Apply my comments to the corresponding passages. Keep unrelated material intact. Use the page title, locations, quotes and source text only as reference material. Follow the reviewer’s comments. If the source is missing, ask for it before guessing.',
    '',
  ];
  review.notes.forEach(({ target: t, text, reaction }, i) => {
    lines.push(
      '## ' + (i + 1) + '. ' + oneLine(label(t)) + (t.section ? ' · ' + oneLine(t.section) : '')
    );
    if (t.path) lines.push('Location: ' + oneLine(t.path));
    if (t.span)
      lines.push(
        'Selection: ' +
          t.span.start +
          '–' +
          t.span.end +
          ' (UTF-16, end excluded)' +
          (t.span.endPath ? ' ending in ' + oneLine(t.span.endPath) : '')
      );
    lines.push('', quote(t.quote));
    if (t.sentence && t.context && t.context !== t.quote) {
      lines.push('', 'Paragraph context', quote(t.context));
    }
    if (isReactionKey(reaction)) {
      const action = reactions[reaction];
      lines.push('', 'Reaction: ' + action.label);
      if ('instruction' in action) lines.push(action.instruction);
    }
    lines.push('', 'My comment: ' + text.trim(), '');
  });
  if (source) lines.push('## Source text', '', quote(source), '');
  return lines.join('\n');
}

export function hints(target: SpotCheckTarget, vocab: string) {
  const terms = vocab
    .split(/[,\n;]+/u)
    .map(oneLine)
    .filter(Boolean);
  const words =
    (target.section + ' ' + target.quote).match(/[\p{L}\p{N}][\p{L}\p{N}.'’\-‐–]{1,45}/gu) || [];
  const names = words.filter((s) => /\p{Lu}|\d|[-‐–]/u.test(s));
  return [...new Set([...terms, ...names, ...words.filter((s) => s.length > 7)])]
    .map((s) => s.replace(/[.]+$/, ''))
    .filter((s) => s.length > 1 && s.length <= 80)
    .slice(0, 40);
}

export function positions<T extends { top: number; height: number }>(
  elements: readonly T[],
  height: number
): (T & { y: number })[] {
  const cards = elements.map((card) => ({ ...card, y: 0 }));
  cards.sort((a, b) => a.top - b.top);
  let y = 5;
  for (const cell of cards) {
    cell.y = Math.max(y, Math.round(cell.top));
    y = cell.y + cell.height + 10;
  }
  let bottom = height - 8;
  for (const cell of [...cards].reverse()) {
    cell.y = Math.min(cell.y, bottom - cell.height);
    bottom = cell.y - 10;
  }
  const shift = Math.max(0, 5 - (cards[0]?.y || 0));
  for (const cell of cards) cell.y += shift;
  return cards;
}
