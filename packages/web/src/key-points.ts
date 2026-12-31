import type { KeyPoint } from './messages.js';

const marker = 'data-spotcheck-key-point';
const selector = '[' + marker + ']';
export const pointAttributes = [
  marker, 'data-spotcheck-summary', 'data-spotcheck-why', 'data-spotcheck-question', 'data-spotcheck-for',
];

export function addedPoint(records: MutationRecord[]) {
  return records.some(({ attributeName, addedNodes }) =>
    attributeName === marker || Array.from(addedNodes).some((n) =>
      n instanceof Element && (n.matches(selector) || n.querySelector(selector))
    )
  );
}

// These attributes are authored alongside the report. Keep both the number
// of live controls and the size of the message sent to a side panel bounded.
export function collectPoints(root: Element, eligible: (el: Element) => boolean) {
  const entries: { el: Element; info: KeyPoint }[] = [];
  for (const el of root.querySelectorAll(selector)) {
    if (entries.length === 50) break;
    if (el.parentElement?.closest(selector) || !eligible(el)) continue;
    const [title, summary, why, question, audience] =
      pointAttributes.map((key) => el.getAttribute(key)?.trim() || '');
    if (!title || !summary || title.length > 100 || summary.length > 500 ||
        why.length > 350 || question.length > 240 || audience.length > 60) continue;
    entries.push({ el, info: { title, summary, why, question, audience } });
  }
  return entries;
}
