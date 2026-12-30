const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');
const src = readFileSync(join(__dirname, '../.test-build/sentences.js'), 'utf8');

function fixture(t, html, { legacy = false, fallback = false } = {}) {
  const dom = new JSDOM('<!doctype html><html lang="en"><body><p>' + html + '</p></body></html>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const w = dom.window,
    doc = w.document,
    p = doc.querySelector('p');
  t.after(() => w.close());
  if (fallback) w.Intl.Segmenter = undefined;
  w.eval(src);
  w.eval(src); // extension activation can inject the same script again
  const sentences = w.SpotCheckSentences('script,button,[hidden],[aria-hidden=true]');
  let point;
  if (legacy) {
    doc.caretRangeFromPoint = () => ({ startContainer: point.offsetNode, startOffset: point.offset });
  } else {
    doc.caretPositionFromPoint = () => point;
  }
  // jsdom has no layout. Give each glyph in the caret's text node a
  // ten-pixel box on one line and keep the caret independent of the point.
  w.Range.prototype.getClientRects = function () {
    assert.equal(this.startContainer, this.endContainer);
    return [new w.DOMRect(this.startOffset * 10, 20, (this.endOffset - this.startOffset) * 10, 16)];
  };
  function hit(node, offset, x = offset * 10 + 2, y = 25) {
    point = { offsetNode: node, offset };
    return sentences.at(p, x, y);
  }
  function check(hit, quote, index) {
    assert.ok(hit);
    assert.equal(hit.index, index);
    assert.equal(p.textContent.slice(hit.start, hit.end), quote);
  }
  return { doc, w, p, hit, check, sentences };
}

test('sentences • inline formatting, indentation, emoji and trailing punctuation preserve raw offsets', (t) => {
  const f = fixture(t, '😀 Before.   Twice as\n  <em>many</em> <strong>cells</strong> survived! Next.');
  const before = f.p.innerHTML;
  const marker = f.hit(f.p.querySelector('strong').firstChild, 2);
  f.check(marker, 'Twice as\n  many cells survived!', 2);
  assert.equal(marker.context, '😀 Before. Twice as many cells survived! Next.');
  assert.equal(f.hit(f.p.querySelector('em').firstChild, 1), marker);
  assert.equal(f.hit(f.p.lastChild, 4), marker);
  f.check(f.hit(f.p.lastChild, f.p.lastChild.data.indexOf('Next')), 'Next.', 3);
  assert.equal(f.p.innerHTML, before);
  assert.equal(f.doc.getSelection().rangeCount, 0);
});

test('sentences • a caret snapped to empty space or a neighbouring block gives no hit', (t) => {
  const f = fixture(t, 'First.   Second.');
  const n = f.p.firstChild;
  assert.equal(f.hit(n, 6, 64), null);
  assert.equal(f.hit(n, 7), null);
  assert.equal(f.hit(n, 9, 89), null);
  assert.equal(f.hit(n, n.length, 320), null);
  assert.equal(f.hit(n, 2, 24, 43), null);
  assert.equal(f.hit(f.doc.createTextNode('outside'), 3), null);
  f.check(f.hit(n, 6, 59), 'First.', 1);
  f.check(f.hit(n, 9, 91), 'Second.', 2);
});

test('sentences • scientific abbreviations, titles, decimals and malformed language attributes', (t) => {
  const f = fixture(t, 'Dr. Raj reported 3.14% in Fig. 2. See e.g. Figure 3. End.');
  f.p.lang = 'bad lang!';
  const n = f.p.firstChild;
  f.check(f.hit(n, n.data.indexOf('14')), 'Dr. Raj reported 3.14% in Fig. 2.', 1);
  f.check(f.hit(n, n.data.indexOf('2.')), 'Dr. Raj reported 3.14% in Fig. 2.', 1);
  f.check(f.hit(n, n.data.indexOf('Figure')), 'See e.g. Figure 3.', 2);
  f.check(f.hit(n, n.data.indexOf('End')), 'End.', 3);
});

test('sentences • hidden nodes count toward offsets while staying out of context', (t) => {
  const f = fixture(
    t,
    'Visible. <button>Save</button><span hidden>Hidden.</span>' +
      '<span style="display:none"><i>Secret.</i></span>Next sentence.<br>Another one.'
  );
  const marker = f.hit(f.p.querySelector('br').previousSibling, 1);
  f.check(marker, 'Next sentence.', 2);
  assert.equal(marker.context, 'Visible. Next sentence. Another one.');
  assert.equal(f.hit(f.p.querySelector('i').firstChild, 1), null);
  f.check(f.hit(f.p.lastChild, 4), 'Another one.', 3);
});

test('sentences • Asian punctuation resolves either side of one caret position', (t) => {
  const f = fixture(t, '第一句。第二句！');
  f.p.lang = 'zh';
  f.check(f.hit(f.p.firstChild, 4, 39), '第一句。', 1);
  f.check(f.hit(f.p.firstChild, 4, 41), '第二句！', 2);
});

test('sentences • long context remains bounded and centers the target', (t) => {
  const f = fixture(t, 'Before. '.repeat(90) + 'Key sentence. ' + 'After. '.repeat(120));
  const n = f.p.firstChild;
  const hit = f.hit(n, n.data.indexOf('Key'));
  f.check(hit, 'Key sentence.', 91);
  assert.ok(hit.context.length <= 600);
  assert.match(hit.context, /^….*Before\. Key sentence\. After\..*…$/);
});

test('sentences • reset re-segments changed text, legacy caret and segmentation fallbacks work', (t) => {
  const f = fixture(t, 'See Fig. 4. Then 1.22.', { legacy: true, fallback: true });
  const n = f.p.firstChild;
  f.check(f.hit(n, 9), 'See Fig. 4.', 1);
  f.check(f.hit(n, 18), 'Then 1.22.', 2);
  n.data = 'Updated paragraph.';
  f.sentences.reset();
  f.check(f.hit(n, 1), 'Updated paragraph.', 1);
  delete f.doc.caretRangeFromPoint;
  assert.equal(f.hit(n, 1), null);
});
