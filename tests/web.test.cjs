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
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event('close'));
  };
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

test('web • reaction keys and buttons save one anchored judgment, editable without losing its type', async (t) => {
  const a = browser(t);
  const review = a.enableReview({ root: a.find('article') });
  const panel = a.panel();
  const buttons = [...panel.querySelectorAll('#quick button')];
  assert.equal(buttons.length, 6);
  assert.ok(buttons.every((button) => button.disabled));
  assert.ok(panel.querySelector('#explain').disabled);
  await a.hover('#one');
  assert.ok(a.key('f', '#field'));
  for (const modifier of ['repeat', 'ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing']) {
    a.d.body.dispatchEvent(
      new a.w.KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, [modifier]: true })
    );
  }
  assert.equal(review.getReview().notes.length, 0);
  a.key('f');
  const first = review.getReview().notes[0];
  assert.equal(first.reaction, 'f');
  assert.equal(first.target.quote, 'The result is promising.');
  assert.match(first.text, /something feels wrong/i);
  assert.match(review.toMarkdown(), /Investigate before editing/i);
  assert.equal(panel.querySelector('article strong').textContent, 'Feels off');

  const edit = [...panel.querySelectorAll('article button')].find(
    (button) => button.textContent === 'Edit'
  );
  edit.click();
  assert.ok(panel.querySelector('#quick').hidden);
  assert.ok(panel.querySelector('#explain').hidden);
  const note = panel.querySelector('#note');
  note.value = 'Check the comparison.';
  await a.hover('#two');
  a.key('d');
  a.key('e');
  assert.equal(panel.querySelector('[data-spotcheck-explanation]'), null);
  assert.equal(review.getReview().notes.length, 1);
  panel.querySelector('#save').click();
  assert.deepEqual(review.getReview().notes[0], { ...first, text: 'Check the comparison.' });

  await a.hover('#two');
  a.key('d');
  a.key('a');
  for (const key of ['s', 'k', 'x']) panel.querySelector('[data-key="' + key + '"]').click();
  const notes = review.getReview().notes;
  assert.equal(notes.map((n) => n.reaction).join(''), 'fdaskx');
  assert.ok(notes.slice(1).every((note) => note.target.quote === 'A second observation.'));
  assert.match(review.toMarkdown(), /Reaction: Feels off/);
  assert.match(review.toMarkdown(), /Check the comparison/);
});

test('web • Explain locks the passage without sending, copying or saving and closes on lifecycle changes', async (t) => {
  const a = browser(t);
  const changes = [];
  const requests = [];
  a.w.fetch = (...args) => {
    requests.push(args);
    throw Error('Unexpected fetch');
  };
  a.find('#one').setAttribute(
    'data-spotcheck-explanation',
    'A prepared example <b>from the author</b>.'
  );
  const review = a.enableReview({ root: a.find('article'), onChange: (s) => changes.push(s) });
  const panel = a.panel();
  const explanation = () => panel.querySelector('[data-spotcheck-explanation]')?.shadowRoot;
  await a.hover('#one');
  a.key('e');
  assert.ok(explanation()?.querySelector('dialog[open]'));
  assert.match(explanation().textContent, /A prepared example/);
  assert.equal(explanation().querySelector('.reply b'), null);
  await a.hover('#two');
  a.key('f');
  assert.equal(panel.querySelector('#quote').textContent, 'The result is promising.');
  assert.equal(changes.length, 0);
  explanation()
    .querySelector('textarea')
    .dispatchEvent(
      new a.w.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        composed: true,
      })
    );
  assert.equal(explanation(), undefined);
  await a.hover('#two');
  assert.equal(panel.querySelector('#quote').textContent, 'A second observation.');
  a.key('e');
  assert.ok(explanation());
  review.pause();
  assert.equal(explanation(), undefined);
  review.resume();
  await a.hover('#two');
  panel.querySelector('#explain').click();
  assert.ok(explanation());
  a.w.history.pushState({}, '', '/another-page');
  a.w.dispatchEvent(new a.w.PopStateEvent('popstate'));
  await a.settle();
  assert.equal(explanation(), undefined);
  await a.hover('#one');
  a.key('e');
  assert.ok(explanation());
  review.destroy();
  assert.equal(explanation(), undefined);
  assert.deepEqual(changes, []);
  assert.deepEqual(requests, []);
  assert.deepEqual(a.copied, []);
});

function openReader(a) {
  a.key('e');
  const root = a.panel().querySelector('[data-spotcheck-explanation]').shadowRoot;
  const [ask, copy] = root.querySelectorAll('main button');
  return {
    root,
    ask,
    copy,
    field: root.querySelector('textarea'),
    close: root.querySelector('header button'),
  };
}
test('web • Explain follows the exact occurrence while reactions keep the sentence', async (t) => {
  const a = browser(t);
  const p = a.find('#one');
  p.dataset.spotcheckExplanation = 'Two meanings of the same word.';
  p.innerHTML =
    'Compare <span data-spotcheck-explanation="A probability &lt;b&gt;only&lt;/b&gt;."><em>power</em></span>' +
    ' in statistics with <dfn data-spotcheck-explanation="Energy per unit time.">power</dfn> in physics.';
  const rect = () => new a.w.DOMRect(10, 110, 360, 22);
  for (const el of p.querySelectorAll('*')) {
    el.getBoundingClientRect = rect;
    el.getClientRects = () => [rect()];
  }
  a.w.Range.prototype.getBoundingClientRect = rect;
  a.w.Range.prototype.getClientRects = () => [rect()];
  let hit = p.querySelector('em').firstChild;
  a.d.caretPositionFromPoint = () => ({ offsetNode: hit, offset: 2 });
  const review = a.enableReview({ root: a.find('article') });
  await a.hover('em');
  const first = openReader(a);
  assert.equal(first.root.querySelector('blockquote').textContent, 'power');
  assert.equal(first.root.querySelector('.reply p').textContent, 'A probability <b>only</b>.');
  assert.equal(first.root.querySelector('.reply b'), null);
  first.copy.click();
  await a.settle();
  assert.match(a.copied[0], /Compare power in statistics with power in physics/);
  assert.match(a.copied[0], /A probability/);
  assert.doesNotMatch(a.copied[0], /Energy per unit time|Two meanings|Private sidebar/);
  first.close.click();

  hit = p.querySelector('dfn').firstChild;
  await a.hover('dfn');
  a.panel().querySelector('#explain').click();
  const second = a.panel().querySelector('[data-spotcheck-explanation]').shadowRoot;
  assert.equal(second.querySelector('blockquote').textContent, 'power');
  assert.equal(second.querySelector('.reply p').textContent, 'Energy per unit time.');
  second.querySelector('header button').click();
  assert.equal(review.getReview().notes.length, 0);
  a.key('f');
  const [note] = review.getReview().notes;
  assert.equal(note.reaction, 'f');
  assert.equal(note.target.quote, p.textContent);
  assert.doesNotMatch(JSON.stringify(note), /Energy per unit time|A probability/);
  assert.doesNotMatch(review.toMarkdown(), /Energy per unit time|A probability|Two meanings/);
});

// Resolve both hits against the current DOM, just as the browser does when it
// repaints a paragraph without a new pointermove.
async function hoverTerm(t, lead = 'Compare ') {
  const a = browser(t);
  const p = a.find('#one');
  p.dataset.spotcheckExplanation = 'Paragraph guide.';
  p.innerHTML = lead + '<dfn data-spotcheck-explanation="Energy per unit time.">power</dfn>' +
    ' in physics. <span>Draft appendix.</span>';
  const rect = () => new a.w.DOMRect(10, 110, 65, 22);
  a.w.Range.prototype.getBoundingClientRect = rect;
  a.w.Range.prototype.getClientRects = () => [rect()];
  function measureTerm() {
    const term = p.querySelector('dfn');
    term.getBoundingClientRect = rect;
    term.getClientRects = () => [rect()];
    return term;
  }
  const term = measureTerm();
  a.d.elementFromPoint = (x, y) => {
    const r = rect();
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom ? p.querySelector('dfn') : null;
  };
  a.d.caretPositionFromPoint = (x, y) => {
    const hit = a.d.elementFromPoint(x, y);
    return hit && { offsetNode: hit.firstChild, offset: 2 };
  };
  const review = a.enableReview({ root: a.find('article') });
  await a.hover('#one dfn');
  assert.equal(a.panel().querySelector('#quote').textContent, lead + 'power in physics.');
  return { ...a, p, term, review, measureTerm };
}

// Include the page adapter's debounced mutation pass.
const afterMutation = () => new Promise((resolve) => setTimeout(resolve, 270));

test('web • live term drops newly excluded context from Explain, Copy for AI and feedback', async (t) => {
  const a = await hoverTerm(t);
  a.p.querySelector('span').dataset.spotcheckIgnore = '';
  await afterMutation();
  const { root, copy, close } = openReader(a);
  copy.click();
  await a.settle();
  assert.match(a.copied[0], /Energy per unit time/);
  assert.doesNotMatch(a.copied[0], /Draft appendix/);
  assert.doesNotMatch(root.textContent, /Draft appendix/);
  close.click();
  a.key('f');
  assert.equal(a.review.getReview().notes[0].target.quote, 'Compare power in physics.');
  assert.doesNotMatch(a.review.toMarkdown(), /Draft appendix/);
});

test('web • live term invalidates an open explanation when context becomes hidden', async (t) => {
  const a = await hoverTerm(t);
  const { root, copy } = openReader(a);
  assert.match(root.textContent, /Draft appendix/);
  a.p.querySelector('span').hidden = true;
  await afterMutation();
  assert.equal(root.querySelector('dialog').isConnected, false);
  copy.click(); // Even a retained reference to a dismissed dialog cannot export stale text.
  await a.settle();
  assert.doesNotMatch(a.copied.join(''), /Draft appendix/);
  const current = a.panel().querySelector('[data-spotcheck-explanation]')?.shadowRoot;
  assert.doesNotMatch(current?.textContent ?? '', /Draft appendix/);
  assert.equal(a.review.getReview().notes.length, 0);
});

test('web • a cosmetic change keeps the question, but an ignored ancestor closes the reader', async (t) => {
  const a = await hoverTerm(t);
  const { root } = openReader(a);
  const question = root.querySelector('textarea');
  question.value = 'Which units?';
  a.p.classList.add('highlight');
  a.find('#two').textContent = 'Unrelated edit.';
  await a.settle();
  assert.equal(question.isConnected, true);
  assert.equal(question.value, 'Which units?');
  a.d.body.dataset.spotcheckIgnore = '';
  await a.settle();
  assert.equal(question.isConnected, false);
  assert.doesNotMatch(a.panel().querySelector('#quote').textContent, /power/);
});

test('web • live term cannot fall back to a newly excluded paragraph', async (t) => {
  const a = await hoverTerm(t);
  a.p.dataset.spotcheckIgnore = '';
  a.p.textContent = 'Private replacement.';
  await afterMutation();
  a.key('e');
  assert.equal(a.panel().querySelector('[data-spotcheck-explanation]'), null);
  assert.doesNotMatch(a.panel().querySelector('#quote').textContent, /Private replacement|power/);
  a.key('f');
  assert.equal(a.review.getReview().notes.length, 0);
  await a.hover('#two');
  assert.equal(openReader(a).root.querySelector('blockquote').textContent, 'A second observation.');
});

test('web • live term follows a replacement node under a stationary pointer', async (t) => {
  const a = await hoverTerm(t);
  const next = a.term.cloneNode(true);
  next.dataset.spotcheckExplanation = 'Work per second.';
  a.term.replaceWith(next);
  a.measureTerm();
  await afterMutation();
  const { root, copy, close } = openReader(a);
  assert.equal(root.querySelector('blockquote').textContent, 'power');
  assert.equal(root.querySelector('.reply p').textContent, 'Work per second.');
  copy.click();
  await a.settle();
  assert.match(a.copied[0], /Work per second/);
  assert.doesNotMatch(a.copied[0], /Energy per unit time|Paragraph guide/);
  close.click();
  a.key('f');
  assert.equal(a.review.getReview().notes[0].target.quote, 'Compare power in physics.');
});

test('web • live term centers a long sentence on the correct repeated occurrence', async (t) => {
  const lead = 'Compare power in statistics ' + 'with many other measures '.repeat(40) + 'and ';
  const a = await hoverTerm(t, lead);
  const { root, copy, close } = openReader(a);
  const context = root.querySelector('details p').textContent;
  assert.ok(context.length <= 600);
  assert.match(context, /and power in physics/);
  assert.doesNotMatch(context, /power in statistics/);
  copy.click();
  await a.settle();
  assert.match(a.copied[0], /and power in physics/);
  assert.doesNotMatch(a.copied[0], /power in statistics/);
  close.click();
  a.key('f');
  assert.equal(a.review.getReview().notes[0].target.quote, lead + 'power in physics.');
});

test('explanation • on-device dialogue is scoped to one passage and can recover after a failed follow-up', async (t) => {
  const a = browser(t);
  let opened = 0,
    ended = 0;
  const prompts = [];
  a.w.LanguageModel = {
    availability: async () => 'available',
    create: async () => {
      opened++;
      return {
        async prompt(q) {
          prompts.push(q);
          if (prompts.length === 3) throw Error('session lost');
          return '<strong>Example ' + prompts.length + '</strong>';
        },
        destroy() {
          ended++;
        },
      };
    },
  };
  const handle = a.enableReview();
  await a.hover('#one');
  const { root, ask, field, close, copy } = openReader(a);
  await a.settle();
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /The result is promising/);
  assert.doesNotMatch(prompts[0], /Private sidebar|second observation|example.test/);
  assert.equal(root.querySelector('strong'), null);
  assert.equal(a.copied.length, 0);
  field.value = 'Show me a concrete example.';
  ask.click();
  await a.settle();
  assert.equal(opened, 1);
  assert.equal(prompts[1], 'Show me a concrete example.');
  field.value = 'Can you explain the missing step?';
  ask.click();
  await a.settle();
  assert.match(root.querySelector('#status').textContent, /retry/i);
  assert.equal(field.value, prompts[2]);
  ask.click();
  await a.settle();
  assert.equal(opened, 2);
  assert.match(prompts[3], /The result is promising/);
  assert.match(prompts[3], /Example 2/);
  assert.match(prompts[3], /missing step/);
  copy.click();
  await a.settle();
  assert.match(a.copied[0], /Example 4/);
  assert.match(a.copied[0], /concrete example/);
  assert.equal(root.querySelector('a').href, 'https://chatgpt.com/');
  assert.match(root.querySelector('a').rel, /noreferrer/);
  close.click();
  assert.equal(ended, 2);
  await a.hover('#two');
  openReader(a);
  await a.settle();
  assert.equal(opened, 3);
  assert.doesNotMatch(prompts[4], /promising|Show me a concrete example\.|Example 4|missing step\?/);
  assert.match(prompts[4], /second observation/);
  assert.equal(handle.getReview().notes.length, 0);
});
test('explanation • an optional model download requires a click and teardown cancels delayed setup', async (t) => {
  const a = browser(t);
  let starts = 0,
    resolve,
    signal,
    destroyed = false;
  a.w.LanguageModel = {
    availability: async () => 'downloadable',
    create(opts) {
      starts++;
      signal = opts.signal;
      return new Promise((done) => {
        resolve = done;
      });
    },
  };
  a.enableReview();
  await a.hover('#one');
  const { ask, close } = openReader(a);
  await a.settle();
  assert.equal(starts, 0);
  assert.match(ask.textContent, /download/i);
  ask.click();
  assert.equal(starts, 1);
  close.click();
  assert.equal(signal.aborted, true);
  resolve({
    destroy() {
      destroyed = true;
    },
  });
  await a.settle();
  assert.equal(destroyed, true);
  assert.equal(a.copied.length, 0);
});
test('explanation • without local AI, clipboard denial keeps a selectable prompt and never shares other notes', async (t) => {
  const a = browser(t);
  a.w.navigator.clipboard.writeText = async () => {
    throw Error('denied');
  };
  a.enableReview();
  await a.hover('#two');
  a.key('f');
  await a.hover('#one');
  const { ask, copy, field, root } = openReader(a);
  assert.equal(ask.hidden, true);
  assert.equal(root.querySelector('a').hidden, true);
  field.value = 'Why is this encouraging?';
  copy.click();
  await a.settle();
  const manual = root.querySelector('textarea[readonly]');
  assert.equal(manual.hidden, false);
  assert.match(manual.value, /Why is this encouraging/);
  assert.match(manual.value, /result is promising/);
  assert.doesNotMatch(manual.value, /second observation|feels wrong|Private sidebar/);
  field.dispatchEvent(new a.w.Event('input'));
  assert.equal(manual.hidden, true);
  assert.equal(root.querySelector('a').hidden, true);
});

test('web • key points pin the annotated occurrence, preserve drafts and release to hover', async (t) => {
  const a = browser(t);
  const one = a.find('#one');
  one.innerHTML = 'Same word. <span data-spotcheck-key-point="Decision" ' +
    'data-spotcheck-summary="Plain language" data-spotcheck-question="Which one?" ' +
    'data-spotcheck-explanation="Definition">Same <b>word.</b></span> Other words.';
  a.w.Range.prototype.getBoundingClientRect = () => new a.w.DOMRect(25, 35, 150, 20);
  a.w.Range.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
  const review = a.enableReview({ root: a.find('article') });
  const get = (id) => a.panel().getElementById(id);
  assert.equal(get('keyAudience').hidden, true);
  get('keyPoints').click();
  assert.equal(get('keySummary').textContent, 'Plain language');
  assert.equal(get('keyProgress').textContent, '1 of 1');
  await a.hover('#two');
  assert.equal(get('quote').textContent, 'Same word.');
  assert.equal(review.getReview().notes.length, 0);
  const { root, close } = openReader(a);
  assert.match(root.textContent, /Definition/);
  close.click();
  a.key('n');
  assert.equal(get('keyExit').disabled, true);
  get('note').value = 'Use the second result.';
  get('note').dispatchEvent(new a.w.Event('input'));
  get('save').click();
  assert.equal(get('keyExit').disabled, false);
  const [note] = review.getReview().notes;
  assert.equal(note.target.quote, 'Same word.');
  assert.equal(note.target.span.start, 11);
  assert.equal(note.target.span.end, 21);
  assert.doesNotMatch(JSON.stringify(note), /Decision|Plain language|Which one/);
  assert.equal(get('keyCard').hidden, false);
  a.key('Escape');
  assert.equal(get('keyCard').hidden, true);
  await a.hover('#two');
  assert.equal(get('quote').textContent, 'A second observation.');
});

test('web • only valid, visible and in-scope points appear, with literal text and no stale roles', async (t) => {
  const a = browser(t);
  const mark = (selector, title, summary, reader = '') => Object.assign(a.find(selector).dataset, {
    spotcheckKeyPoint: title, spotcheckSummary: summary, spotcheckFor: reader,
  });
  mark('#outside', 'Outside', 'Outside');
  mark('#one', 'Incomplete', '  ');
  mark('#two', 'Overlong', 'z'.repeat(501));
  mark('h1', 'Hidden', 'Hidden');
  a.find('h1').hidden = true;
  const review = a.enableReview({ root: a.find('article') });
  const get = (id) => a.panel().getElementById(id);
  assert.equal(get('keyMode').hidden, true);
  mark('#one', '<img>', '<script>literal</script>', 'Methods');
  mark('#two', 'Budget', 'Costs', 'Operations');
  await a.settle();
  assert.equal(get('keyPoints').textContent, 'Key points · 1');
  get('keyPoints').click();
  assert.equal(get('keyAudience').value, 'Methods');
  assert.equal(get('keyCard').querySelector('img,script'), null);
  assert.equal(get('keyTitle').textContent, '<img>');
  assert.equal(get('keySummary').textContent, '<script>literal</script>');
  get('keyAudience').value = 'Operations';
  get('keyAudience').dispatchEvent(new a.w.Event('change'));
  assert.equal(get('keySummary').textContent, 'Costs');
  assert.equal(get('quote').textContent, 'A second observation.');
  review.pause();
  assert.equal(get('keyCard').textContent.trim(), '');
  review.resume();
  assert.equal(get('keyCard').hidden, true);
  assert.equal(get('keyAudience').value, 'Methods');
  assert.deepEqual(a.copied, []);
});
