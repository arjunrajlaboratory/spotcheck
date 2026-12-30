/** Half-open UTF-16 ranges of nonblank sentences in the original string. */
export function boundaries(source: string, lang = '') {
  const spans: { first: number; limit: number }[] = [];
  function add(segment: string, index: number) {
    const body = segment.trim();
    if (!body) return;
    const first = index + segment.length - segment.trimStart().length;
    const limit = first + body.length;
    const prev = spans.at(-1);
    if (prev) {
      // Some segmenters split "Fig. 2." into two sentences or detach
      // titles and common abbreviations from the words following them.
      const tail = source.slice(Math.max(prev.first, prev.limit - 18), prev.limit);
      const abbreviation =
        /\b(?:mr|mrs|ms|dr|prof|vs|e\.g|i\.e)\.$/iu.test(tail) ||
        (/\b(?:figs?|eqs?|refs?|no|sec|vol|pp?)\.$/iu.test(tail) && /^[sS]?\d/u.test(body));
      if (abbreviation && !source.slice(prev.limit, first).includes('\n')) {
        prev.limit = limit;
        return;
      }
    }
    spans.push({ first, limit });
  }
  if (typeof Intl.Segmenter === 'function') {
    const options = { granularity: 'sentence' } as const;
    let split: Intl.Segmenter;
    try {
      split = new Intl.Segmenter(lang || undefined, options);
    } catch {
      split = new Intl.Segmenter(undefined, options);
    } // malformed locale
    for (const { segment, index } of split.segment(source)) add(segment, index);
  } else {
    // Keep decimal points and inline punctuation inside the sentence.
    for (const m of source.matchAll(/[^\n]+?(?:[.!?]+[”’"')\]]*(?=\s|$)|[。！？]+|(?=\n|$))/gu))
      add(m[0], m.index);
  }
  return spans;
}

export function excerpt(text: string, first: number, limit: number) {
  if (text.length <= 600) return text;
  // Allow for two ellipses, keeping the entire sentence whenever it fits.
  const room = 598;
  const lead = Math.max(0, Math.floor((room - (limit - first)) / 2));
  let a = Math.max(0, Math.min(first - lead, text.length - room));
  let b = a + room;
  if (/[\uDC00-\uDFFF]/.test(text[a])) a++;
  if (/[\uD800-\uDBFF]/.test(text[b - 1])) b--;
  const body = text.slice(a, b).trim();
  return (a ? '…' : '') + body + (b < text.length ? '…' : '');
}

export interface SentenceAtOffset {
  start: number;
  end: number;
  /** One-based sentence ordinal within the input. */
  index: number;
  quote: string;
  context: string;
}

/**
 * Resolve an insertion point in plain text. At a shared boundary, prefer the
 * sentence starting there. At the end of a sentence, keep that sentence until
 * the caret moves into whitespace. A blank or invalid position returns null.
 */
export function sentenceAt(text: string, offset: number, lang = ''): SentenceAtOffset | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) return null;
  const spans = boundaries(text, lang);
  const i = spans.findIndex(
    ({ first, limit }, j) =>
      first <= offset && (offset < limit || (offset === limit && spans[j + 1]?.first !== offset))
  );
  if (i === -1) return null;
  const { first: start, limit: end } = spans[i];
  return { start, end, index: i + 1, quote: text.slice(start, end), context: excerpt(text, start, end) };
}
