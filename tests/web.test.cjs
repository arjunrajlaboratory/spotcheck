const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { webcrypto } = require('node:crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

const bundle = readFileSync(join(__dirname, '../packages/web/dist/spotcheck.global.js'), 'utf8');
const sample = `<!doctype html><title>Review draft</title><body>
  <p id="outside">Private sidebar.</p>
  <article id="paper">
    <h1>Findings</h1>
    <p id="one">The result is promising.</p>
    <p id="two">A second observation.</p>
    <input id="field" value="Don't capture this">
  </article>
</body>`;

function browser(t) {
  const errors = [];
  const dom = new JSDOM(sample, {
    url: 'https://example.test/draft?private=1#first',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e)),
  });
  const w = dom.window;
  const d = w.document;
  const find = (selector) => d.querySelector(selector);
  const panel = () => find('[data-spotcheck-panel]')?.shadowRoot;
  const copied = [];
  const requests = [];
  Object.defineProperty(w, 'crypto', { value: webcrypto });
  w.structuredClone = structuredClone;
  w.TextEncoder = TextEncoder;
  w.CSS = { escape: (value) => value };
  w.navigator.clipboard = {
    async writeText(value) {
      copied.push(value);
    },
  };
  w.navigator.mediaDevices = {
    async getUserMedia(input) {
      requests.push(input);
      throw Error('Unexpected microphone request');
    },
  };
  w.SpeechRecognition = class {};
  w.focus = () => {};
  let underPointer;
  d.elementFromPoint = () => underPointer;
  for (const [i, el] of [...d.querySelectorAll('p, h1')].entries()) {
    el.getBoundingClientRect = () => new w.DOMRect(10, 40 + i * 70, 400, 40);
    el.scrollIntoView = () => {};
  }
  // jsdom creates synthetic input. Relax the trusted-gesture guard only in the
  // test's in-memory copy of the standalone bundle, never in the build output.
  const source = bundle.replaceAll('!e.isTrusted', 'false').replaceAll('&& e.isTrusted', '&& true');
  w.eval(source + '\nwindow.SpotCheck = SpotCheck;');
  const handles = new Set();
  function enableReview(options) {
    const handle = w.SpotCheck.enableReview(options);
    handles.add(handle);
    return handle;
  }
  t.after(() => {
    for (const handle of handles) handle.destroy();
    w.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, [], 'loading, hovering and typing must never open the microphone');
  });
  const settle = () =>
    new Promise((done) => w.requestAnimationFrame(() => w.requestAnimationFrame(done)));
  async function hover(selector) {
    underPointer = find(selector);
    const { left, top } = underPointer.getBoundingClientRect();
    underPointer.dispatchEvent(
      new w.MouseEvent('pointermove', {
        bubbles: true,
        clientX: left + 20,
        clientY: top + 15,
      })
    );
    await settle();
  }
  function key(k, selector = 'body') {
    return find(selector).dispatchEvent(
      new w.KeyboardEvent('keydown', {
        key: k,
        bubbles: true,
        cancelable: true,
      })
    );
  }
  return { w, d, find, panel, copied, hover, key, settle, enableReview };
}

test('web • loading the browser bundle is inert, and repeated setup mounts one panel', async (t) => {
  const a = browser(t);
  assert.equal(a.panel(), undefined);
  const review = a.enableReview();
  assert.equal(a.enableReview(), review);
  assert.equal(a.d.querySelectorAll('[data-spotcheck-panel]').length, 1);
  assert.ok(a.panel().querySelector('#voice'));
  await a.hover('#outside');
  a.key('k');
  await a.settle();
  assert.equal(review.getReview().notes.length, 1);
  assert.equal(review.getReview().notes[0].target.quote, 'Private sidebar.');
});

test('web • scoped review omits surrounding content and respects form controls', async (t) => {
  const a = browser(t);
  const review = a.enableReview({ root: a.find('article') });
  await a.hover('#outside');
  a.key('k');
  await a.settle();
  assert.equal(review.getReview().notes.length, 0);
  await a.hover('#one');
  assert.ok(a.key('x', '#field'), 'editing an input must preserve native keys');
  a.key('k');
  await a.settle();
  const notes = review.getReview().notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].target.quote, 'The result is promising.');
  assert.doesNotMatch(review.toMarkdown(), /Private sidebar|private=1|#first|Don't capture/);
});

test('web • a typed note stays anchored, renders as text and exports detached feedback', async (t) => {
  const a = browser(t);
  const changes = [];
  const review = a.enableReview({ root: a.find('article'), onChange: (doc) => changes.push(doc) });
  await a.hover('#one');
  a.key('n');
  await a.settle();
  const editor = a.panel().querySelector('#note');
  const note = 'Please check <b id="injected">this result</b>.';
  editor.focus();
  editor.value = note;
  editor.dispatchEvent(new a.w.Event('input', { bubbles: true, composed: true }));
  await a.hover('#two');
  a.panel().querySelector('#save').click();
  await a.settle();
  assert.equal(a.panel().querySelector('#injected'), null);
  const snapshot = review.getReview();
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.notes[0].target.quote, 'The result is promising.');
  assert.equal(snapshot.notes[0].text, note);
  assert.equal(changes.at(-1).notes[0].text, note);
  changes.at(-1).notes[0].text = 'changed by a subscriber';
  snapshot.notes[0].target.quote = 'changed outside SpotCheck';
  assert.equal(review.getReview().notes[0].text, note);
  assert.equal(review.getReview().notes[0].target.quote, 'The result is promising.');
  const markdown = review.toMarkdown();
  assert.ok(markdown.includes(note));
  assert.ok(markdown.includes('The result is promising.'));
  a.panel().querySelector('#copy').click();
  await a.settle();
  assert.deepEqual(a.copied, [markdown]);
});

test('web • destroy releases shortcuts and allows a fresh review in the same document', async (t) => {
  const a = browser(t);
  const changes = [];
  const options = { root: a.find('article'), onChange: (doc) => changes.push(doc) };
  const first = a.enableReview(options);
  await a.hover('#two');
  first.destroy();
  first.destroy();
  assert.equal(a.panel(), undefined);
  const before = changes.length;
  await a.hover('#one');
  assert.ok(a.key('k'), 'the K shortcut must be native again');
  await a.settle();
  assert.equal(changes.length, before);
  const second = a.enableReview(options);
  assert.notEqual(first, second);
  await a.hover('#two');
  a.key('s');
  await a.settle();
  assert.equal(second.getReview().notes.length, 1);
  assert.equal(second.getReview().notes[0].target.quote, 'A second observation.');
});

test('web • new and older report attributes preserve exclusions and named blocks', async (t) => {
  const a = browser(t);
  a.find('#one').setAttribute('data-glance-ignore', '');
  a.find('#outside').setAttribute('data-spotcheck-ignore', '');
  a.find('#two').setAttribute('data-glance-block', 'Observation');
  const review = a.enableReview();
  assert.equal(a.panel().querySelector('#note').placeholder, 'More of a comment than a question…');
  for (const selector of ['#one', '#outside', '#two']) {
    await a.hover(selector);
    a.key('k');
    await a.settle();
  }
  const notes = review.getReview().notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].target.label, 'Observation 1');
  assert.equal(notes[0].target.quote, 'A second observation.');
});
