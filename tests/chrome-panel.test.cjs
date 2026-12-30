'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const read = (name) => fs.readFileSync(path.join(__dirname, '../apps/chrome/dist', name), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const wait = async (predicate, message) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await sleep(10);
  }
  assert.fail(message);
};
const clone = (value) => JSON.parse(JSON.stringify(value));
function bus() {
  const listeners = new Set();
  return {
    addListener: (f) => listeners.add(f),
    removeListener: (f) => listeners.delete(f),
    emit(...args) {
      for (const f of [...listeners]) f(...args);
    },
    clear: () => listeners.clear(),
  };
}
const sample =
  '<title>My draft</title><body><main><section data-message-author-role="assistant"><h1>New findings</h1><p id="one">First claim from scRNA-seq.</p><p id="two">Second claim.</p><p>Extra source material.</p><button>Button omitted</button></section></main></body>';

// Real panel, formatter, page adapter, and voice engine in two isolated DOMs.
// Chrome APIs, page layout, clipboard, and sound capture are test doubles.
async function setup(t, { request = true, restricted = false, permission = 'granted', prefs = {} } = {}) {
  const errors = [],
    injections = [],
    records = [],
    sent = [],
    sessions = [],
    tracks = [],
    popups = [];
  const vc = new VirtualConsole().on('jsdomError', (e) => errors.push(e));
  const common = { runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc };
  const page = new JSDOM(sample, { ...common, url: 'https://paper.invalid/article?private=1#fragment' })
    .window;
  const onConnect = bus(),
    runtime = bus(),
    tabEvent = bus(),
    changes = bus();
  page.Range.prototype.getBoundingClientRect = () => new page.DOMRect(24, 152, 330, 18);
  page.Range.prototype.getClientRects = function () {
    return [this.getBoundingClientRect()];
  };
  page.chrome = { runtime: { onConnect, id: 'demo' } };
  page.CSS = { escape: (x) => x };
  page.document.querySelectorAll('h1,p').forEach((el, i) => {
    el.getBoundingClientRect = () => new page.DOMRect(24, 45 + 80 * i, 440, 50);
    el.scrollIntoView = () => {};
  });
  let win,
    tab = 24,
    connected = false;
  const data = request ? { 'open:3': { tabId: 24, serial: 'once' } } : {};
  Object.assign(data, prefs);
  const session = {
    onChanged: changes,
    async get(names) {
      return clone(
        Object.fromEntries(
          Object.entries(data).filter(([k]) => names === null || [].concat(names).includes(k))
        )
      );
    },
    async set(obj) {
      Object.assign(data, clone(obj));
      changes.emit(Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, { newValue: clone(v) }])));
    },
    async remove(key) {
      delete data[key];
    },
  };
  function connect(id, options) {
    assert.equal(id, 24);
    assert.equal(options.name, 'spotcheck-review');
    assert.equal(options.documentId, 'doc1');
    const ui = { onMessage: bus(), onDisconnect: bus() },
      content = { onMessage: bus(), onDisconnect: bus(), name: options.name, sender: { id: 'demo' } };
    let alive = (connected = true);
    ui.postMessage = (m) => {
      if (!alive) throw Error('port closed');
      const msg = clone(m);
      sent.push(msg);
      queueMicrotask(() => alive && content.onMessage.emit(msg));
    };
    content.postMessage = (m) => {
      const msg = clone(m);
      queueMicrotask(() => alive && ui.onMessage.emit(msg));
    };
    ui.disconnect = () => {
      if (alive) {
        connected = alive = false;
        content.onDisconnect.emit();
      }
    };
    content.disconnect = () => {
      if (alive) {
        connected = alive = false;
        ui.onDisconnect.emit();
      }
    };
    onConnect.emit(content);
    return ui;
  }
  class Recognition {
    static async available() {
      return 'available';
    }
    constructor() {
      sessions.push(this);
    }
    start(track) {
      this.track = track;
      this.onstart?.();
    }
    say(text, final = false) {
      this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: final })] });
    }
    stop() {
      this.stopped = true;
    }
    abort() {
      this.aborted = true;
    }
  }
  Object.assign(Recognition.prototype, { processLocally: false, quality: 'command', phrases: [] });
  function open() {
    win = new JSDOM(read('panel.html'), { ...common, url: 'https://extension.invalid/panel.html' })
      .window;
    Object.defineProperty(win, 'crypto', { value: webcrypto });
    win.TextEncoder = TextEncoder;
    win.focus = () => {};
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new win.Event('close'));
    };
    win.SpeechRecognition = Recognition;
    win.SpeechRecognitionPhrase = class {
      constructor(phrase) {
        this.phrase = phrase;
      }
    };
    win.navigator.mediaDevices = {
      async getUserMedia() {
        const track = {
          kind: 'audio',
          enabled: true,
          readyState: 'live',
          stop() {
            this.readyState = 'ended';
          },
        };
        tracks.push(track);
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      },
    };
    win.navigator.permissions = {
      async query() {
        return { state: permission };
      },
    };
    win.navigator.clipboard = {
      async writeText(text) {
        records.push(text);
      },
    };
    win.chrome = {
      windows: {
        async getCurrent() {
          return { id: 3 };
        },
        async create(o) {
          popups.push(o);
        },
      },
      tabs: {
        async query() {
          return [{ id: tab, windowId: 3 }];
        },
        connect,
        onActivated: tabEvent,
      },
      scripting: {
        async executeScript(options) {
          injections.push(clone(options));
          if (restricted) throw Error('denied');
          // Only this harness bypasses trusted-event checks on synthetic jsdom gestures.
          page.eval(
            read('page.js').replaceAll('!e.isTrusted', 'false').replaceAll('&& e.isTrusted', '&& true')
          );
          return [{ documentId: 'doc1' }];
        },
      },
      runtime: { id: 'demo', onMessage: runtime, getURL: (s) => 'chrome-extension://demo/' + s },
      storage: { session },
    };
    for (const script of win.document.querySelectorAll('script[src]'))
      win.eval(read(script.getAttribute('src')));
  }
  function close() {
    win.dispatchEvent(new win.Event('pagehide'));
    win.close();
  }
  open();
  t.after(() => {
    close();
    page.close();
    assert.deepEqual(errors, []);
  });
  const $ = (id) => win.document.getElementById(id);
  const ready = () =>
    wait(() => !$('composer').hidden, 'panel failed to attach: ' + $('info').textContent);
  const hover = (selector) =>
    page.document
      .querySelector(selector)
      .dispatchEvent(new page.MouseEvent('pointermove', { bubbles: true, clientX: 77, clientY: 165 }));
  const key = (k, type = 'keydown') =>
    page.document.body.dispatchEvent(
      new page.KeyboardEvent(type, { key: k, bubbles: true, cancelable: true })
    );
  const type = (text) => {
    $('note').focus();
    $('note').value = text;
    $('note').dispatchEvent(new win.Event('input', { bubbles: true }));
  };
  const enable = async (check, clickTalk = false) => {
    $('voice').click();
    await wait(() => !$('local').disabled, 'missing local recognition');
    $('vocab').value = 'Rewind, CYFER';
    $('check').checked = !!check;
    $('clickTalk').checked = clickTalk;
    $('connect').click();
    if (permission === 'granted')
      await wait(() => $('voice').textContent === 'Voice ready', 'voice failed');
    else await wait(() => popups.length, 'no setup requested');
  };
  if (request && !restricted) await ready();
  else await sleep(40);
  return {
    page,
    $,
    hover,
    key,
    type,
    enable,
    session,
    records,
    injections,
    data,
    sessions,
    tracks,
    popups,
    ready,
    runtime,
    sent,
    connected: () => connected,
    blur: () => page.dispatchEvent(new page.FocusEvent('blur')),
    async reopen() {
      close();
      changes.clear();
      runtime.clear();
      tabEvent.clear();
      open();
      await ready();
    },
    blockCopy() {
      win.navigator.clipboard.writeText = async () => {
        throw Error('clipboard denied');
      };
    },
    switchTab(id) {
      tab = id;
      tabEvent.emit({ windowId: 3, tabId: id });
    },
  };
}

test('panel • explicit action, typed note, copy, previewed source, pause and reconnect', async (t) => {
  const a = await setup(t, { request: false }),
    $ = a.$;
  assert.equal(a.injections.length, 0);
  assert.equal($('composer').hidden, true);
  await a.session.set({ 'open:3': { tabId: 24, serial: 'test' } });
  await a.ready();
  assert.deepEqual(a.injections, [
    { target: { tabId: 24, frameIds: [0] }, files: ['page.js'], world: 'ISOLATED' },
  ]);
  assert.equal($('pageTitle').textContent, 'My draft');
  a.hover('#one');
  await sleep(10);
  assert.match($('quote').textContent, /First claim/);
  a.type('Check the control <b>group</b>.');
  await sleep(10);
  a.hover('#two');
  await sleep(10);
  assert.match($('quote').textContent, /First claim/);
  $('save').click();
  await sleep(45);
  assert.equal($('count').textContent, '1');
  assert.equal($('scroll').querySelector('b'), null);
  assert.match($('quote').textContent, /Second claim/);
  assert.equal($('scroll').querySelector('.item').hidden, false);
  $('copy').click();
  await sleep(10);
  const review = a.records[0];
  assert.match(review, /My draft/);
  assert.match(review, /First claim/);
  assert.match(review, /Check the control/);
  assert.doesNotMatch(review, /private=1|fragment|Extra source/);
  assert.equal(
    a.sent.some((m) => m.type === 'readText'),
    false
  );
  $('include').click();
  await sleep(15);
  assert.ok($('preview').open);
  assert.equal(a.records.length, 1);
  assert.match($('scope').textContent, /AI response/);
  assert.match($('payload').value, /Extra source/);
  assert.doesNotMatch($('payload').value, /Button omitted/);
  $('payload').value += 'edited';
  $('finishCopy').click();
  await sleep(10);
  assert.match(a.records[1], /edited$/);
  $('pause').click();
  assert.equal(a.connected(), false);
  assert.equal($('pause').textContent, 'Resume');
  assert.ok($('composer').hidden);
  assert.equal($('copy').disabled, false);
  $('pause').click();
  await a.ready();
  assert.equal(a.injections.length, 2);
  assert.equal($('count').textContent, '1');
  assert.match($('scroll').textContent, /Check the control/);
  a.hover('#two');
  await sleep(10);
  a.type('pending draft');
  $('pause').click();
  $('pause').click();
  await a.ready();
  assert.equal($('note').value, 'pending draft');
  a.switchTab(25);
  await sleep(15);
  assert.equal(a.connected(), false);
  assert.equal(a.injections.length, 3);
});

test('panel • local voice, delayed final word, second Space, then blur and partial draft', async (t) => {
  const a = await setup(t),
    $ = a.$;
  a.hover('#one');
  await sleep(10);
  await a.enable(false);
  assert.equal(a.tracks.length, 1);
  assert.equal(a.tracks[0].enabled, false);
  a.key(' ');
  await sleep(10);
  const recognition = a.sessions[0];
  assert.ok(recognition.processLocally);
  assert.equal(recognition.quality, 'dictation');
  assert.ok(recognition.phrases.some((p) => p.phrase === 'CYFER'));
  recognition.say('Show the');
  assert.equal($('note').value, 'Show the');
  a.hover('#two');
  a.key(' ', 'keyup');
  await sleep(10);
  assert.equal(a.tracks[0].enabled, true);
  assert.equal($('count').textContent, '0');
  a.key(' ');
  a.key(' ', 'keyup');
  await sleep(10);
  assert.equal(a.sessions.length, 1);
  await wait(() => recognition.stopped, 'no stop after release');
  assert.equal(a.tracks[0].enabled, false);
  recognition.say('Show the denominator.', true);
  recognition.onend();
  await sleep(25);
  assert.equal($('count').textContent, '1');
  assert.match($('scroll').textContent, /Show the denominator/);
  assert.match($('scroll').textContent, /First claim/);
  assert.match($('quote').textContent, /Second claim/);
  a.key(' ');
  await sleep(10);
  a.sessions[1].say('Incomplete');
  a.blur();
  await sleep(10);
  assert.equal(a.tracks[0].enabled, false);
  assert.ok(a.sessions[1].stopped);
  a.sessions[1].onend();
  assert.equal($('note').value, 'Incomplete');
  assert.equal($('count').textContent, '1');
  assert.match($('toast').textContent, /partial/i);
  a.type('Corrected.');
  $('save').click();
  assert.equal($('count').textContent, '2');
  $('pause').click();
  assert.equal(a.tracks[0].readyState, 'ended');
});

test('panel • review-before-save and extension-scoped mic permission handshake', async (t) => {
  const a = await setup(t, { permission: 'prompt' }),
    $ = a.$;
  a.hover('#one');
  await sleep(10);
  await a.enable(true);
  const nonce = a.popups[0].url.split('#')[1];
  const reply = { type: 'voiceGranted', nonce };
  a.runtime.emit(reply, { id: 'other', url: a.popups[0].url }, () => assert.fail('untrusted sender'));
  assert.equal(a.tracks.length, 0);
  a.runtime.emit(reply, { id: 'demo', url: a.popups[0].url }, (response) =>
    assert.equal(response.ok, true)
  );
  await wait(() => $('voice').textContent === 'Voice ready', 'mic permission setup did not finish');
  a.key(' ');
  await sleep(10);
  a.sessions[0].say('Cite the source.', true);
  a.blur();
  await sleep(10);
  a.sessions[0].onend();
  assert.equal($('note').value, 'Cite the source.');
  assert.equal($('count').textContent, '0');
  $('save').click();
  assert.equal($('count').textContent, '1');
});

test('panel • blocked pages leave a clear error and no active connection', async (t) => {
  const a = await setup(t, { restricted: true });
  assert.ok(!a.connected());
  assert.match(a.$('info').textContent, /regular webpage/);
  assert.ok(a.$('composer').hidden);
});

test('panel • reopening restores notes, card edits persist, and clipboard failure selects a manual copy', async (t) => {
  const a = await setup(t),
    $ = a.$;
  a.hover('#one');
  a.key('k');
  await sleep(25);
  assert.equal($('count').textContent, '1');
  await a.reopen();
  assert.equal($('count').textContent, '1');
  const button = (text) =>
    [...$('scroll').querySelectorAll('button')].find((el) => el.textContent === text);
  button('Edit').click();
  await sleep(10);
  assert.equal($('note').value, 'Keep this as written.');
  a.type('Please tighten.');
  $('save').click();
  await sleep(25);
  assert.equal($('count').textContent, '1');
  a.blockCopy();
  $('copy').click();
  await sleep(10);
  assert.ok($('preview').open);
  assert.match($('payload').value, /Please tighten/);
  assert.equal($('payload').selectionStart, 0);
  assert.equal($('payload').selectionEnd, $('payload').value.length);
  $('preview').close();
  await sleep(10);
  button('Delete').click();
  assert.equal($('count').textContent, '0');
  await a.reopen();
  assert.equal($('count').textContent, '0');
});

// A real browser supplies the pointer sequence and line geometry. The message
// channel and the page, panel, formatter and speech code run together here.
function gesture(a, selector, detail = 1, opts = {}) {
  const el = a.page.document.querySelector(selector);
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    el.dispatchEvent(
      new a.page.MouseEvent(type, {
        detail,
        clientX: 77,
        clientY: 165,
        bubbles: true,
        cancelable: true,
        ...opts,
      })
    );
  }
}
function formatted(a) {
  const w = a.page,
    d = w.document,
    p = d.querySelector('#one');
  p.innerHTML = 'First claim. This <em>result</em> needs evidence. Last claim.';
  let hit = p.querySelector('em').firstChild;
  d.caretPositionFromPoint = () => ({ offsetNode: hit, offset: 3 });
  w.Range.prototype.getBoundingClientRect = () => new w.DOMRect(24, 152, 330, 18);
  w.Range.prototype.getClientRects = function () {
    return [this.getBoundingClientRect()];
  };
  return () => {
    hit = p.firstChild;
  };
}

test('integrated • a sentence keeps its paragraph context, identity and precise offsets in the review', async (t) => {
  const a = await setup(t),
    $ = a.$,
    hitFirst = formatted(a);
  a.hover('em');
  await sleep(15);
  assert.equal($('target').textContent, 'Paragraph 1 · Sentence 2');
  assert.equal($('quote').textContent, 'This result needs evidence.');
  assert.equal($('release').hidden, true);
  a.key('k');
  await sleep(20);
  hitFirst();
  a.hover('#one');
  await sleep(15);
  assert.equal($('target').textContent, 'Paragraph 1 · Sentence 1');
  $('copy').click();
  await sleep(5);
  assert.match(a.records[0], /Paragraph 1 · Sentence 2/);
  assert.match(a.records[0], /Selection: 13–40/);
  assert.match(a.records[0], /> This result needs evidence\./);
  assert.match(a.records[0], /Paragraph context\n> First claim. This result needs evidence. Last claim./);
  $('scroll').querySelector('article button').click();
  await sleep(15);
  assert.equal($('quote').textContent, 'This result needs evidence.');
  a.hover('#one');
  await sleep(15);
  assert.equal($('quote').textContent, 'First claim.');
});
test('integrated • Shift and Space record the paragraph without losing sentence hover', async (t) => {
  const a = await setup(t),
    $ = a.$;
  formatted(a);
  a.hover('em');
  await a.enable(false);
  await sleep(15);
  assert.match($('target').textContent, /Sentence 2/);
  a.key('Shift');
  await sleep(10);
  assert.equal($('target').textContent, 'Paragraph 1');
  a.page.document.body.dispatchEvent(
    new a.page.KeyboardEvent('keydown', { key: ' ', shiftKey: true, bubbles: true, cancelable: true })
  );
  a.key('Shift', 'keyup');
  await sleep(10);
  assert.equal(a.sessions.length, 1);
  assert.equal($('target').textContent, 'Paragraph 1');
  a.sessions[0].say('Shorten the whole paragraph.', true);
  a.key(' ', 'keyup');
  await wait(() => a.sessions[0].stopped, 'Space did not stop');
  a.sessions[0].onend();
  await sleep(15);
  assert.equal($('target').textContent, 'Paragraph 1 · Sentence 2');
  assert.equal(
    $('scroll').querySelector('blockquote').textContent,
    'First claim. This result needs evidence. Last claim.'
  );
});
test('integrated • optional click start and stop preserve the original sentence, late words, Space and Esc', async (t) => {
  const a = await setup(t),
    $ = a.$;
  formatted(a);
  a.hover('em');
  await a.enable(false, true);
  await sleep(10);
  gesture(a, 'em');
  await wait(() => a.sessions.length, 'click did not start recognition');
  assert.match($('hint').textContent, /Click again/);
  assert.equal(a.tracks[0].enabled, true);
  a.sessions[0].say('Show');
  a.hover('#two');
  await sleep(10);
  assert.equal($('quote').textContent, 'This result needs evidence.');
  gesture(a, '#two');
  await sleep(12);
  assert.equal(a.tracks[0].enabled, true);
  await wait(() => a.sessions[0].stopped, 'click did not stop recognition');
  assert.equal(a.tracks[0].enabled, false);
  a.sessions[0].say('Show the data.', true);
  a.sessions[0].onend();
  await sleep(20);
  assert.equal($('count').textContent, '1');
  assert.match($('scroll').textContent, /This result needs evidence./);
  assert.match($('scroll').textContent, /Show the data/);
  a.key(' ');
  await sleep(15);
  assert.equal(a.sessions.length, 2);
  a.key('Escape');
  await sleep(15);
  assert.ok(a.sessions[1].aborted);
  gesture(a, '#two');
  await wait(() => a.sessions.length === 3, 'second click did not start');
  a.key('Escape');
  await sleep(10);
  assert.equal(a.tracks[0].enabled, false);
  assert.equal($('count').textContent, '1');
});
test('integrated • page clicks do nothing unless opted in, and links, controls, multi-clicks and drags stay native', async (t) => {
  const a = await setup(t);
  a.hover('#one');
  await a.enable(false);
  gesture(a, '#one');
  await sleep(320);
  assert.equal(a.sessions.length, 0);
  a.$('voice').click();
  await a.enable(false, true);
  const w = a.page,
    d = w.document;
  d.querySelector('#one').insertAdjacentHTML(
    'afterend',
    '<p><a href="#demo">Link</a></p><p id="handled">Custom</p>'
  );
  d.querySelector('#handled').onclick = (e) => e.preventDefault();
  const noStart = async () => {
    await sleep(310);
    assert.equal(a.sessions.length, 0);
  };
  gesture(a, '#one');
  gesture(a, '#one', 2);
  await noStart();
  gesture(a, '#handled');
  await noStart();
  gesture(a, 'a');
  await noStart();
  gesture(a, 'button');
  await noStart();
  gesture(a, '#two', 1, { ctrlKey: true });
  await noStart();
  const p = d.querySelector('#one');
  const pointer = (type) =>
    p.dispatchEvent(new w.MouseEvent(type, { bubbles: true, detail: 1, clientX: 71, clientY: 161 }));
  pointer('pointerdown');
  const range = d.createRange();
  range.setStart(p.firstChild, 0);
  range.setEnd(p.firstChild, 5);
  d.getSelection().addRange(range);
  pointer('pointerup');
  pointer('click');
  await noStart();
  assert.equal(a.$('quote').textContent, 'First');
  gesture(a, '#two');
  await noStart();
  assert.equal(a.$('quote').textContent, 'Second claim.');
});
test('integrated • blur cancels a pending click and silences a live one immediately', async (t) => {
  const a = await setup(t);
  a.hover('#one');
  await a.enable(false, true);
  gesture(a, '#one');
  a.blur();
  await sleep(315);
  assert.equal(a.sessions.length, 0);
  gesture(a, '#one');
  await wait(() => a.sessions.length, 'did not start click dictation');
  a.blur();
  await sleep(15);
  assert.ok(a.sessions[0].stopped);
  assert.equal(a.tracks[0].enabled, false);
});

test('integrated • Shift+Space still addresses a paragraph with focus in the side panel', async (t) => {
  const a = await setup(t);
  formatted(a);
  a.hover('em');
  await a.enable(false);
  await sleep(10);
  const d = a.$('note').ownerDocument;
  const key = (key, type, shiftKey) =>
    d.body.dispatchEvent(
      new d.defaultView.KeyboardEvent(type, { key, shiftKey, bubbles: true, cancelable: true })
    );
  key('Shift', 'keydown', true);
  key(' ', 'keydown', true);
  key('Shift', 'keyup', false);
  await wait(() => a.sessions.length, 'side panel shortcut did not start');
  assert.equal(a.$('target').textContent, 'Paragraph 1');
  a.sessions[0].say('Paragraph note.', true);
  key(' ', 'keyup', false);
  await wait(() => a.sessions[0].stopped, 'space did not stop');
  a.sessions[0].onend();
  await sleep(15);
  assert.equal(a.$('target').textContent, 'Paragraph 1 · Sentence 2');
  assert.equal(
    a.$('scroll').querySelector('blockquote').textContent,
    'First claim. This result needs evidence. Last claim.'
  );
});

test('panel • losing focus during button dictation stops capture immediately', async (t) => {
  const a = await setup(t);
  a.hover('#one');
  await a.enable(false);
  await sleep(15);
  a.$('mic').click();
  await wait(() => a.sessions.length, 'no button recording');
  const win = a.$('mic').ownerDocument.defaultView;
  win.dispatchEvent(new win.FocusEvent('blur'));
  assert.equal(a.tracks[0].enabled, false);
  assert.ok(a.sessions[0].stopped);
});

test('panel • a saved voice preference survives the rename without activating the microphone', async (t) => {
  const glanceVoice = { engine: 'local', vocab: 'Mycelium', check: true, clickTalk: true };
  const a = await setup(t, { prefs: { glanceVoice } });
  assert.equal(a.$('note').placeholder, 'More of a comment than a question…');
  a.$('voice').click();
  await wait(() => !a.$('local').disabled, 'missing local recognition');
  assert.equal(a.$('vocab').value, 'Mycelium');
  assert.equal(a.$('clickTalk').checked, true);
  assert.equal(a.$('check').checked, true);
  assert.equal(a.tracks.length, 0);
  a.$('vocab').value = 'New term';
  a.$('connect').click();
  await wait(() => a.$('voice').textContent === 'Voice ready', 'voice failed');
  assert.equal(a.data.spotCheckVoice.vocab, 'New term');
});
