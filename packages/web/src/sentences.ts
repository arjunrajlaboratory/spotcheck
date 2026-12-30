import { boundaries, excerpt } from '@arjunrajlaboratory/spotcheck-core';

export interface SpotCheckSentenceHit {
  start: number;
  end: number;
  index: number;
  context: string;
}

export interface SentenceDetector {
  at(el: Element, x: number, y: number): SpotCheckSentenceHit | null;
  reset(): void;
}
interface Run {
  raw: number; // UTF-16 offset in Range.toString(), including hidden nodes
  view: number; // UTF-16 offset in the text used by the sentence segmenter
}
interface Sentence {
  first: number;
  limit: number;
  hit: SpotCheckSentenceHit;
}

function measure(el: Element, ignore: string) {
  const runs = new Map<Node, Run>();
  const hidden = new Set<Element>();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let raw = 0,
    source = '';
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const omit = !!node.parentElement && hidden.has(node.parentElement);
    if (node instanceof Element) {
      if (omit || (ignore && node.matches(ignore))) {
        hidden.add(node);
        continue;
      }
      const style = getComputedStyle(node);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0' ||
        style.contentVisibility === 'hidden'
      ) {
        hidden.add(node);
      } else if (node.localName === 'br') source += '\n';
    } else if (node instanceof Text) {
      if (!omit && node.length) {
        runs.set(node, { raw, view: source.length });
        // Source indentation in HTML should not end a sentence. Preserve
        // each code unit so offsets within a text node stay exact.
        source += node.data.replace(/\s/gu, ' ');
      }
      raw += node.length;
    }
  }

  // Both sets of offsets are monotonic, so one forward pass suffices.
  const ordered = Array.from(runs.values());
  let run = 0;
  function rawOffset(i: number) {
    while (run + 1 < ordered.length && ordered[run + 1].view <= i) run++;
    return ordered[run].raw + (i - ordered[run].view);
  }
  const spans = boundaries(source, el.closest('[lang]')?.getAttribute('lang') || '');
  const plain = source.replace(/\s+/gu, ' ').trim();
  let cursor = 0;
  const sentences: Sentence[] = spans.map(({ first, limit }, i) => {
    if (i && spans[i - 1].limit < first) cursor++;
    const start = cursor;
    cursor += source.slice(first, limit).replace(/\s+/gu, ' ').length;
    return {
      first,
      limit,
      hit: {
        start: rawOffset(first),
        end: rawOffset(limit - 1) + 1,
        index: i + 1,
        context: excerpt(plain, start, cursor),
      },
    };
  });
  return { el, runs, sentences };
}

export function createSentenceDetector(ignore: string): SentenceDetector {
  let cache: ReturnType<typeof measure> | null = null;
  return {
    reset() {
      cache = null;
    },
    at(el, x, y) {
      const caret = document.caretPositionFromPoint?.(x, y);
      const legacy = caret ? null : document.caretRangeFromPoint?.(x, y);
      const node = caret?.offsetNode ?? legacy?.startContainer;
      const offset = caret?.offset ?? legacy?.startOffset;
      if (!(node instanceof Text) || offset === undefined || !el.contains(node)) return null;
      if (cache?.el !== el) cache = measure(el, ignore);
      const run = cache.runs.get(node);
      if (!run) return null;
      const pos = run.view + offset;
      const { sentences } = cache;
      let lo = 0,
        hi = sentences.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sentences[mid].limit < pos) lo = mid + 1;
        else hi = mid;
      }
      // Carets snap to the nearest insertion point even in the margins.
      // Test the painted text on this line, including either side of a
      // shared boundary in languages with no spaces between sentences.
      for (let i = lo; i < sentences.length && sentences[i].first <= pos; i++) {
        const { first, limit, hit } = sentences[i];
        const start = Math.max(0, first - run.view);
        const end = Math.min(node.length, limit - run.view);
        if (start >= end) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        if (!range.getClientRects) return null;
        for (const rect of range.getClientRects()) {
          if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) return hit;
        }
      }
      return null;
    },
  };
}
