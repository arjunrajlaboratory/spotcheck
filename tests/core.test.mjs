import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boundaries,
  excerpt,
  format,
  hints,
  key,
  label,
  link,
  positions,
  removeNote,
  sentenceAt,
  upsertNote,
} from '@arjunrajlaboratory/spotcheck-core';

const target = {
  path: '#claim',
  label: 'Paragraph 2',
  section: 'Findings',
  quote: 'Sample size doubled.',
  span: { start: 8, end: 28 },
  sentence: 2,
  context: 'Before. Sample size doubled.',
};

test('core • plain text offsets preserve emoji, decimals, abbreviations and ordinals', () => {
  const text = '  🎯 Start. See Fig. 2 for 3.5 units. Done!';
  const quote = 'See Fig. 2 for 3.5 units.';
  const start = text.indexOf(quote);
  assert.deepEqual(sentenceAt(text, text.indexOf('3.5'), 'en'), {
    start,
    end: start + quote.length,
    index: 2,
    quote,
    context: text,
  });
  assert.deepEqual(
    boundaries(text).map(({ first, limit }) => text.slice(first, limit)),
    ['🎯 Start.', quote, 'Done!']
  );
  assert.equal(sentenceAt(text, text.length)?.quote, 'Done!');
  assert.equal(sentenceAt('最初。次。', 3, 'ja')?.quote, '次。');
});

test('core • invalid cursor positions and blank text never select a different sentence', () => {
  const text = 'Hi!   Bye.';
  for (const i of [-1, 4, NaN, 1.5, text.length + 1]) assert.equal(sentenceAt(text, i), null);
  assert.equal(sentenceAt('', 0), null);
  assert.equal(sentenceAt('    ', 3), null);
});

test('core • a long paragraph keeps the target inside a bounded context', () => {
  const text = '😀'.repeat(250) + '. Target sentence. ' + '😀'.repeat(250);
  const hit = sentenceAt(text, text.indexOf('Target'));
  assert.equal(hit.quote, 'Target sentence.');
  assert.match(hit.context, /^….*Target sentence\..*…$/u);
  assert.ok(hit.context.length <= 600);
  assert.equal(hit.context, excerpt(text, hit.start, hit.end));
  assert.doesNotMatch(hit.context, /[\uD800-\uDFFF]/u);
});

test('core • edits preserve note order and removal is idempotent', () => {
  const doc = { title: 'My review', notes: [] };
  upsertNote(doc, { id: 'a', target, text: 'Add more detail.' });
  upsertNote(doc, { id: 'b', target, text: 'Clarify.' });
  upsertNote(doc, { id: 'a', target, text: 'Give the denominator.' });
  assert.deepEqual(
    doc.notes.map((n) => n.text),
    ['Give the denominator.', 'Clarify.']
  );
  removeNote(doc, 'a');
  removeNote(doc, 'a');
  assert.deepEqual(
    doc.notes.map((n) => n.id),
    ['b']
  );
});

test('core • copy preserves quote and context, and source is opt-in', () => {
  const doc = {
    title: 'My review',
    url: 'https://reader.example/post?private=1#fragment',
    notes: [{ id: '1', target, text: 'Give the denominator.' }],
  };
  const text = format(doc);
  assert.match(text, /Paragraph 2 · Sentence 2 · Findings/);
  assert.match(text, /Selection: 8–28 \(UTF-16, end excluded\)/);
  assert.match(text, /> Sample size doubled\.\n\nParagraph context\n> Before\. Sample size doubled\./);
  assert.match(text, /My comment: Give the denominator\./);
  assert.doesNotMatch(text, /private|fragment|Source text/);
  assert.match(format(doc, 'Line 1\nLine 2'), /## Source text\n\n> Line 1\n> Line 2/);
  assert.equal(label({ ...target, sentence: undefined }), 'Paragraph 2 · Selection');
  assert.equal(link('file:///Users/private/test.html'), 'Local HTML file');
});

test('core • review keys isolate tabs and routes but ignore ordinary anchor fragments', async () => {
  const raw = 'https://reader.example/post?draft=1234';
  const id = await key(2, raw);
  assert.equal(id, await key(2, raw + '#intro'));
  assert.notEqual(id, await key(2, raw + '#/different'));
  assert.notEqual(id, await key(2, raw + '5'));
  assert.notEqual(id, await key(3, raw));
  assert.ok(!id.includes('draft'));
});

test('core • vocabulary order and card layout work without an editor or DOM', () => {
  const terms = hints(target, 'Rewind, CYFER, Rewind');
  assert.deepEqual(terms.slice(0, 2), ['Rewind', 'CYFER']);
  assert.ok(terms.includes('Findings'));
  const cards = [
    { top: 97, height: 23, row: 'B' },
    { top: 92, height: 20, row: 'A' },
  ];
  const placed = positions(cards, 130);
  assert.deepEqual(
    placed.map((c) => c.row),
    ['A', 'B']
  );
  assert.ok(placed[1].y >= placed[0].y + placed[0].height + 10);
  assert.ok(placed[1].y + placed[1].height <= 130);
  assert.deepEqual(
    cards.map((c) => c.row),
    ['B', 'A']
  );
  assert.ok(!('y' in cards[0]));
});
