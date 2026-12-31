const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const src = ['page']
  .map((n) =>
    require('node:fs').readFileSync(path.join(__dirname, '../apps/chrome/dist/' + n + '.js'), 'utf8')
  )
  .join('\n');
const html = `<!doctype html><title>Draft</title><body>
<nav>Navigation</nav><main><article><h1>Article title</h1>
<section data-message-author-role="assistant"><h2>Claim</h2>
<p id="one">First paragraph.</p>
<p id="two">Before. Twice as <em>many</em> survived. After.</p>
<p id="three">Last paragraph.</p>
<button>Hidden button</button><form><input value="secret">Hidden form</form>
<div contenteditable="true">Secret edit</div><div style="display:none">Secret text</div>
<span hidden>Hidden span</span><script>ignored</script>
</section><figure><img alt="Illustration"><figcaption>Full caption</figcaption></figure></article></main>
</body>`;

function emitter() {
  const listeners = new Set();
  return {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    emit: (v) => [...listeners].forEach((fn) => fn(v)),
    size: () => listeners.size,
  };
}
function setup(t, simulate = true) {
  const dom = new JSDOM(html, {
    url: 'https://review.test/demo',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const w = dom.window,
    d = w.document,
    el = (s) => d.querySelector(s);
  t.after(() => {
    w.dispatchEvent(new w.Event('pagehide'));
    w.close();
  });
  const onConnect = emitter();
  w.chrome = { runtime: { id: 'demo', onConnect } };
  w.CSS = { escape: (x) => x };
  let top2 = 214;
  for (const [i, node] of [...d.querySelectorAll('h1,h2,p,figure')].entries()) {
    node.getBoundingClientRect = () => new w.DOMRect(12, node.id === 'two' ? top2 : i * 66, 560, 45);
    node.scrollIntoView = () => {
      top2 = 210;
    };
  }
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect(132, top2, 310, 23);
  w.Range.prototype.getClientRects = function () {
    return [this.getBoundingClientRect()];
  };
  // Only unit tests bypass the trusted-event checks, since jsdom events are synthetic.
  const inject = () =>
    w.eval(
      simulate ? src.replaceAll('!e.isTrusted', 'false').replaceAll('&& e.isTrusted', '&& true') : src
    );
  const messages = [];
  const port = {
    name: 'spotcheck-review',
    sender: { id: 'demo' },
    onMessage: emitter(),
    onDisconnect: emitter(),
    postMessage: (n) => messages.push(JSON.parse(JSON.stringify(n))),
    disconnect() {
      this.closed = true;
    },
  };
  const connect = () => onConnect.emit(port);
  const send = (type, data = {}) => port.onMessage.emit({ type, ...data });
  const latest = (type) => messages.findLast((m) => m.type === type);
  const target = () => latest('target').target;
  const pointer = (selector, type = 'pointermove', buttons = 0) =>
    el(selector).dispatchEvent(
      new w.MouseEvent(type, { clientX: 140, clientY: 240, bubbles: true, cancelable: true, buttons })
    );
  const key = (key, type = 'keydown', selector = 'body', options = {}) =>
    el(selector).dispatchEvent(
      new w.KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...options })
    );
  const settle = () => new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r)));
  const sentence = () => {
    const p = el('#two');
    pointer('#two', 'pointerdown', 1);
    const range = d.createRange();
    range.setStart(p.firstChild, p.firstChild.data.indexOf('Twice'));
    range.setEnd(p.lastChild, p.lastChild.data.indexOf('.') + 1);
    d.getSelection().removeAllRanges();
    d.getSelection().addRange(range);
    pointer('#two', 'pointerup');
    pointer('#two', 'click');
  };
  inject();
  connect();
  return {
    dom,
    w,
    d,
    el,
    port,
    inject,
    onConnect,
    connect,
    send,
    messages,
    latest,
    target,
    pointer,
    key,
    settle,
    sentence,
    setY: (y) => (top2 = y),
  };
}

test('page • trusted input guard and disconnect cleanup', async (t) => {
  const a = setup(t, false);
  assert.equal(a.messages[0].type, 'hello');
  assert.equal(a.messages[0].url, 'https://review.test/demo');
  assert.equal(a.target(), null);
  const shadowHost = a.d.documentElement.lastChild;
  assert.equal(shadowHost.shadowRoot, null);
  assert.equal(shadowHost.style.pointerEvents, 'none');
  a.pointer('#one');
  a.key(' ');
  a.key(' ', 'keyup');
  a.key('m');
  a.key('f');
  a.key('e');
  assert.equal(a.latest('key'), undefined);
  assert.equal(a.target(), null);
  a.port.onDisconnect.emit();
  assert.ok(!shadowHost.isConnected);
  assert.equal(a.onConnect.size(), 0);
  assert.equal(a.port.onMessage.size(), 0);
});

test('page • lock, release on blur, filtering, and resuming after jump', (t) => {
  const a = setup(t);
  a.pointer('#one');
  const first = a.target();
  assert.deepEqual(first, {
    label: 'Paragraph 1',
    path: '#one',
    quote: 'First paragraph.',
    section: 'Claim',
  });
  for (const where of ['input', 'button', '[contenteditable]'])
    for (const key of [' ', 'n', 'k', 'x', 's', 'm']) assert.ok(a.key(key, 'keydown', where));
  assert.ok(a.key('s', 'keydown', 'body', { metaKey: true }));
  assert.equal(a.latest('key'), undefined);
  assert.equal(a.key(' '), false);
  assert.equal(a.latest('key').key, 'spaceDown');
  a.send('state', { locked: true, voice: true });
  a.pointer('#two');
  assert.deepEqual(a.target(), first);
  a.w.dispatchEvent(new a.w.FocusEvent('blur'));
  assert.equal(a.latest('key').key, 'spaceUp');
  assert.equal(a.latest('key').immediate, true);
  assert.equal(a.key(' '), false);
  assert.equal(a.latest('key').key, 'spaceDown');
  assert.equal(a.key(' ', 'keyup'), false);
  assert.equal(a.latest('key').key, 'spaceUp');
  assert.equal(a.latest('key').immediate, undefined);
  a.send('state', { locked: false, voice: true });
  assert.equal(a.target().path, '#two');
  a.send('jump', { target: first });
  assert.deepEqual(a.target(), first);
  a.pointer('#three');
  assert.equal(a.target().path, '#three');
  for (const key of ['n', 'k', 'x', 's', 'm']) {
    assert.equal(a.key(key), false);
    assert.equal(a.latest('key').key, key);
  }
  a.send('state', { moving: true, locked: false });
  a.pointer('img', 'pointerdown', 1);
  a.pointer('img', 'pointerup');
  assert.equal(a.latest('move').target.quote, 'Full caption');
  a.key(' ');
  a.send('state', { locked: true });
  a.key(' ', 'keyup', 'input');
  assert.equal(a.latest('key').key, 'spaceUp');
  a.port.onDisconnect.emit();
  const n = a.messages.length;
  assert.ok(a.key(' '));
  a.pointer('#one');
  assert.equal(a.messages.length, n);
});

test('page • reactions and Explain only run on an active passage outside controls', (t) => {
  const a = setup(t);
  const commands = ['f', 'd', 's', 'a', 'k', 'x', 'e'];
  const actions = () => a.messages.filter((m) => m.type === 'key');
  for (const key of commands) assert.ok(a.key(key));
  a.pointer('#one');
  for (const key of commands) {
    for (const where of ['input', 'button', '[contenteditable]'])
      assert.ok(a.key(key, 'keydown', where));
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey', 'isComposing'])
      assert.ok(a.key(key, 'keydown', 'body', { [modifier]: true }));
    a.key(key, 'keydown', 'body', { repeat: true });
  }
  a.send('state', { locked: true, voice: true });
  for (const key of commands) a.key(key);
  a.send('state', { locked: false, moving: true });
  a.pointer('#two');
  for (const key of commands) a.key(key);
  assert.deepEqual(actions(), []);
  a.send('state', { locked: false, moving: false });
  a.sentence();
  const pinned = a.target();
  a.pointer('#three');
  for (const key of commands) {
    assert.equal(a.key(key), false);
    a.key(key, 'keydown', 'body', { repeat: true });
    a.key(key, 'keyup');
  }
  assert.deepEqual(
    actions().map((message) => message.key),
    commands
  );
  for (const message of actions()) assert.deepEqual(message.target, pinned);
  assert.equal(pinned.quote, 'Twice as many survived.');
  assert.deepEqual(pinned.span, { start: 8, end: 31 });
});

test('page • a guide travels only with its own passage, never across a multi-block selection', (t) => {
  const a = setup(t);
  const first = a.el('#one');
  first.setAttribute('data-spotcheck-explanation', 'An explanation of paragraph one.');
  a.pointer('#one');
  a.key('e');
  assert.equal(a.latest('key').target.guide, 'An explanation of paragraph one.');
  a.pointer('#one', 'pointerdown', 1);
  const range = a.d.createRange();
  range.setStart(first.firstChild, 0);
  range.setEnd(a.el('#two').firstChild, 7);
  a.d.getSelection().addRange(range);
  a.pointer('#two', 'pointerup');
  a.key('e');
  const target = a.latest('key').target;
  assert.equal(target.span.endPath, '#two');
  assert.equal(target.guide, undefined);
});

test('page • selected words, marks, scroll positions, click release, stale note', async (t) => {
  const a = setup(t);
  a.sentence();
  const target = a.target();
  assert.equal(target.quote, 'Twice as many survived.');
  assert.deepEqual(target.span, { start: 8, end: 31 });
  a.pointer('#three');
  assert.deepEqual(a.target(), target);
  a.send('notes', { notes: [{ id: 'n1', target }] });
  await a.settle();
  assert.deepEqual(a.latest('positions').tops, { n1: 214 });
  a.setY(860);
  a.w.dispatchEvent(new a.w.Event('scroll'));
  await a.settle();
  assert.deepEqual(a.latest('positions').tops, {});
  a.setY(245);
  a.pointer('#one', 'pointerdown', 1);
  a.pointer('#one', 'pointerup');
  a.pointer('#three');
  assert.equal(a.target().path, '#three');
  a.send('jump', { target });
  assert.equal(a.target().quote, target.quote);
  a.pointer('#one');
  assert.equal(a.target().path, '#one');
  a.sentence();
  a.key('Escape');
  a.pointer('#three');
  assert.equal(a.target().path, '#three');
  a.el('em').textContent = 'few';
  a.send('jump', { target });
  assert.ok(a.latest('missing'));
  a.port.onDisconnect.emit();
});

test('page • opt-in source, SPA route changes and idempotent reinjection', async (t) => {
  const a = setup(t);
  a.pointer('#two');
  assert.equal(a.latest('sourceText'), undefined);
  a.send('readText');
  const text = a.latest('sourceText');
  assert.equal(text.scope, 'AI response');
  assert.doesNotMatch(text.text, /Navigation|Article title|Hidden|Secret|secret|ignored/);
  assert.match(text.text, /First paragraph\.\s+Before\. Twice as many survived/);
  a.el('#three').textContent = 'x'.repeat(105000);
  a.send('readText');
  assert.equal(a.latest('sourceText').text.length, 100000);
  assert.ok(a.latest('sourceText').truncated);
  a.w.history.replaceState(null, '', '/new');
  a.w.dispatchEvent(new a.w.PopStateEvent('popstate'));
  assert.equal(a.latest('hello').url, 'https://review.test/new');
  assert.equal(a.target(), null);
  a.inject();
  assert.ok(a.port.closed);
  assert.equal(a.onConnect.size(), 1);
  a.connect();
  const n = a.messages.length;
  a.pointer('#one');
  assert.equal(a.messages.length, n + 1);
  a.port.onDisconnect.emit();
});

test('page • nested chart with image role uses the figure and its caption', (t) => {
  const a = setup(t);
  a.el('figure').insertAdjacentHTML(
    'afterbegin',
    '<svg role="img" aria-label="nested"><rect id="chart"></rect></svg>'
  );
  a.pointer('#chart');
  assert.match(a.target().label, /Figure/);
  assert.equal(a.target().quote, 'Full caption');
});

test('page • inline explanations follow the innermost nonempty guide, including edits', async (t) => {
  const a = setup(t);
  const p = a.el('#one');
  p.dataset.spotcheckExplanation = 'Paragraph guide';
  p.innerHTML = 'Before. <span data-spotcheck-explanation="Sentence guide">See the ' +
    '<dfn data-spotcheck-explanation="First definition"><em>baseline</em></dfn>.</span>';
  const term = a.el('#one dfn');
  const inline = () => a.latest('target').inline;
  a.pointer('#one em');
  assert.equal(inline().guide, 'First definition');
  assert.equal(inline().quote, 'baseline');
  assert.equal(a.target().guide, 'Paragraph guide');
  a.key('Shift');
  assert.equal(inline(), undefined);
  a.key('Shift', 'keyup');
  assert.equal(inline().guide, 'First definition');
  term.dataset.spotcheckExplanation = 'Revised definition';
  await new Promise((done) => setTimeout(done, 260));
  assert.equal(inline().guide, 'Revised definition');
  term.dataset.spotcheckExplanation = ' ';
  a.pointer('#one em');
  assert.equal(inline().guide, 'Sentence guide');
  assert.equal(inline().quote, 'See the baseline.');
  a.pointer('#one');
  assert.equal(inline(), undefined);
  assert.equal(a.target().guide, 'Paragraph guide');
});

test('page • a pinned phrase chooses only a containing guide and keeps the comment range', (t) => {
  const a = setup(t);
  const p = a.el('#one');
  p.dataset.spotcheckExplanation = 'Paragraph guide';
  p.innerHTML = '<i data-spotcheck-ignore>Private note</i>Compare ' +
    '<dfn data-spotcheck-explanation="Term one">relative <em>increase</em></dfn> and ' +
    '<abbr data-spotcheck-explanation="Term two">rate</abbr>.';
  const pin = (where) => {
    a.pointer('#one em', 'pointerdown', 1);
    const r = a.d.createRange();
    r.setStart(a.el('#one em').firstChild, 0);
    r.setEnd(a.el(where).firstChild, a.el(where).firstChild.length);
    a.d.getSelection().removeAllRanges();
    a.d.getSelection().addRange(r);
    a.pointer(where, 'pointerup');
  };
  pin('#one em');
  a.pointer('#one abbr');
  const detail = a.latest('target').inline;
  assert.equal(detail.guide, 'Term one');
  assert.equal(detail.quote, 'relative increase');
  assert.equal(detail.context, 'Compare relative increase and rate.');
  assert.equal(a.target().quote, 'increase');
  a.key(' ');
  assert.equal(a.latest('key').target.quote, 'increase');
  assert.doesNotMatch(JSON.stringify(a.latest('key')), /Term one|Term two/);
  a.key(' ', 'keyup');
  pin('#one abbr');
  assert.equal(a.latest('target').inline, undefined);
  assert.equal(a.target().guide, 'Paragraph guide');
  assert.equal(a.target().quote, 'increase and rate');
  pin('#three');
  assert.equal(a.latest('target').inline, undefined);
  assert.equal(a.target().guide, undefined);
});

test('page • an unannotated block can have bounded guides with no ignored text', (t) => {
  const a = setup(t);
  const p = a.el('#one');
  p.innerHTML = 'Earlier findings. '.repeat(50) +
    '<dfn>calibration<span hidden>Private detail</span></dfn> near the end.' +
    '<span data-spotcheck-ignore data-spotcheck-explanation="Ignored">Ignore me</span>';
  a.el('#one dfn').dataset.spotcheckExplanation = 'a'.repeat(2398) + '🧑b';
  a.pointer('#one dfn');
  const { inline, target } = a.latest('target');
  assert.equal(target.guide, undefined);
  assert.equal(inline.quote, 'calibration');
  assert.match(inline.context, /calibration near the end/);
  assert.ok(inline.context.length <= 600);
  assert.doesNotMatch(inline.context, /Private detail|Ignore me/);
  assert.equal(inline.guide, 'a'.repeat(2398) + '…');
  a.pointer('#one [data-spotcheck-ignore]');
  assert.equal(a.latest('target').inline, undefined);
});

test('page • whole blocks and headings omit hidden descendants before and after a change', async (t) => {
  const a = setup(t);
  a.el('h2').innerHTML = 'Claim <span>Internal heading</span>';
  a.el('#one').innerHTML =
    'Public <span hidden>Hidden</span><b style="display:none">Secret</b>text. ' +
    '<i data-glance-ignore>Private aside</i>';
  a.pointer('#one');
  assert.equal(a.target().quote, 'Public text.');
  a.el('h2 span').setAttribute('aria-hidden', 'true');
  await a.settle();
  assert.equal(a.target().section, 'Claim');
  a.el('#one').innerHTML = '<em data-spotcheck-ignore>Private only</em>';
  await a.settle();
  assert.equal(a.target(), null);
});

test('page • hiding the parent of a single text node clears its pin', async (t) => {
  const a = setup(t);
  a.pointer('#two em', 'pointerdown', 1);
  const range = a.d.createRange();
  const text = a.el('#two em').firstChild;
  range.setStart(text, 1);
  range.setEnd(text, 3);
  a.d.getSelection().addRange(range);
  a.pointer('#two em', 'pointerup');
  assert.equal(a.target().quote, 'an');
  a.el('#two em').style.display = 'none';
  await a.settle();
  assert.equal(a.target(), null);
  assert.equal(a.d.getSelection().isCollapsed, true);
});

test('page • cancelling a drag cannot revive an excluded paragraph', async (t) => {
  const a = setup(t);
  a.pointer('#one');
  a.pointer('#one', 'pointerdown', 1);
  a.el('#one').dataset.spotcheckIgnore = '';
  await a.settle();
  a.pointer('#one', 'pointercancel');
  a.key('e');
  assert.equal(a.latest('key'), undefined);
  assert.equal(a.target(), null);
});

test('page • moving the current paragraph into an excluded container clears the target', async (t) => {
  const a = setup(t);
  a.pointer('#one');
  const excluded = a.d.createElement('section');
  excluded.setAttribute('inert', '');
  a.el('article').append(excluded);
  excluded.append(a.el('#one'));
  await a.settle();
  assert.equal(a.target(), null);
});
