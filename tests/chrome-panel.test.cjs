'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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

// Test the packaged capture and panel code with a synthetic microphone and
// controllable worker replies. No hardware access or speech downloads here.
function installAudio(win, audio) {
  const node = () => ({ connect() {}, disconnect() {} });
  win.AudioContext = class {
    sampleRate = 16000;
    state = 'running';
    destination = {};
    async resume() {}
    async close() {
      this.state = 'closed';
    }
    createMediaStreamSource() {
      return node();
    }
    createScriptProcessor() {
      return (audio.processor = node());
    }
  };
  win.Worker = class extends win.EventTarget {
    constructor(url, options) {
      super();
      this.url = String(url);
      this.type = options.type;
      audio.workers.push(this);
    }
    postMessage(data, transfer = []) {
      audio.requests.push(structuredClone(data, { transfer: transfer.transfer || transfer }));
    }
    send(data) {
      const event = new win.MessageEvent('message', { data });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    }
    terminate() {
      this.terminated = true;
    }
  };
  // Run the packaged audio processor when the host offers AudioWorklet.
  // Otherwise the same tests exercise the ScriptProcessor fallback above.
  audio.useWorklet = () => {
    let processor;
    win.AudioContext.prototype.audioWorklet = {
      async addModule(url) {
        assert.equal(url, 'chrome-extension://demo/pcm.js');
        vm.runInNewContext(read('pcm.js'), {
          AudioWorkletProcessor: class {
            port = {};
          },
          registerProcessor(name, ctor) {
            processor = { name, ctor };
          },
        });
      },
    };
    win.AudioWorkletNode = class {
      port = { close() {} };
      constructor(context, name) {
        assert.equal(name, processor.name);
        const capture = new processor.ctor();
        capture.port.postMessage = (data) => this.port.onmessage({ data });
        this.port.postMessage = (data) => capture.port.onmessage({ data });
        audio.processor = this;
        audio.feedWorklet = (samples) => capture.process([[samples]]);
      }
      connect() {}
      disconnect() {}
    };
  };
  audio.speak = () => {
    const pcm = win.Float32Array.from({ length: 1024 }, (_, i) => 0.1 * Math.sin(i / 4));
    for (let i = 0; i < 16; i++) {
      if (audio.feedWorklet) audio.feedWorklet(pcm);
      else
        audio.processor.onaudioprocess({
          inputBuffer: { getChannelData: () => pcm },
          outputBuffer: { getChannelData: () => new win.Float32Array(1024) },
        });
    }
  };
}

// Real panel, formatter, page adapter, and voice engine in two isolated DOMs.
// Chrome APIs, page layout, clipboard, and sound capture are test doubles.
async function setup(
  t,
  { request = true, restricted = false, permission = 'granted', prefs = {} } = {}
) {
  const errors = [],
    audio = { workers: [], requests: [] },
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
      changes.emit(
        Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, { newValue: clone(v) }]))
      );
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
    installAudio(win, audio);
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
    audio,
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
  assert.equal(a.audio.workers.length, 0, 'Chrome live does not start Moonshine');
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

async function chooseMoonshine(a, { review = false, fail = false } = {}) {
  const { $, audio } = a;
  $('voice').click();
  await wait(() => !$('local').disabled, 'Chrome did not finish checking its language pack');
  assert.ok($('local').checked);
  $('moonshine').click();
  assert.ok($('terms').hidden);
  assert.equal(audio.workers.length, 0);
  assert.equal(a.tracks.length, 0);
  $('check').checked = review;
  $('connect').click();
  await wait(() => audio.requests.some((r) => r.type === 'load'), 'no Moonshine model load');
  const worker = audio.workers[0];
  assert.equal(worker.url, 'chrome-extension://demo/transcriber.js');
  assert.equal(worker.type, 'module');
  if (fail) {
    worker.send({ type: 'error', message: 'Model unavailable' });
    await wait(() => !$('voiceError').hidden, 'model error was not shown');
  } else {
    worker.send({ type: 'ready' });
    await wait(() => $('voice').textContent === 'Voice ready', 'Moonshine did not connect');
    assert.equal(a.data.spotCheckVoice.engine, 'moonshine');
    assert.equal(a.tracks.at(-1).enabled, false);
  }
  return worker;
}

async function recordClip(a) {
  const { audio, $ } = a;
  const start = audio.requests.length;
  a.key(' ');
  await wait(() => a.tracks.at(-1)?.enabled && audio.processor, 'no local capture');
  audio.speak();
  assert.equal($('capture').hidden, false);
  assert.ok($('level').value > 0);
  assert.equal(audio.requests.length, start, 'Moonshine should process after release');
  assert.equal($('note').value, '');
  a.key(' ', 'keyup');
  await sleep(15);
  assert.equal(a.tracks.at(-1).enabled, true, 'missing tail for the final word');
  await wait(() => audio.requests.length > start, 'recording was not sent to Moonshine');
  assert.equal(a.tracks.at(-1).enabled, false);
  const job = audio.requests[start];
  assert.equal(job.type, 'transcribe');
  assert.ok(job.samples instanceof Float32Array && job.samples.length >= 16000);
  assert.ok(job.samples.some((x) => x > 0.01));
  return job.id;
}

test('panel • opt-in Moonshine locks the quote, mutes after release and ignores stale results', async (t) => {
  const a = await setup(t),
    $ = a.$;
  a.audio.useWorklet();
  const worker = await chooseMoonshine(a);
  assert.ok(a.audio.workers.length === 1);
  a.hover('#one');
  const id = await recordClip(a);
  assert.ok(a.audio.feedWorklet, 'the packaged worklet must process the clip');
  a.hover('#two');
  await sleep(15);
  assert.match($('quote').textContent, /First claim/);
  assert.equal($('count').textContent, '0');
  worker.send({ type: 'result', id, text: 'Check the sample size.' });
  await wait(() => $('count').textContent === '1', 'first local note did not save');
  assert.match($('scroll').textContent, /First claim/);
  assert.match($('scroll').textContent, /Check the sample size/);
  await wait(() => /Second claim/.test($('quote').textContent), 'hover did not resume');
  const second = await recordClip(a);
  assert.notEqual(second, id);
  worker.send({ type: 'result', id, text: 'Ignore duplicate.' });
  worker.send({ type: 'result', id: second, text: 'Please cite this.' });
  await wait(() => $('count').textContent === '2', 'second local note did not save');
  assert.match($('scroll').textContent, /Second claim/);
  assert.match($('scroll').textContent, /Please cite this/);
  assert.doesNotMatch($('scroll').textContent, /Ignore duplicate/);
  assert.equal(a.tracks.length, 1);
  assert.equal(a.sessions.length, 0);
  assert.doesNotMatch(JSON.stringify([a.data, a.sent]), /"samples"/);
  $('pause').click();
  assert.equal(a.tracks[0].readyState, 'ended');
});

test('panel • Moonshine honors review before saving and can switch back to live Chrome', async (t) => {
  const a = await setup(t),
    $ = a.$;
  const worker = await chooseMoonshine(a, { review: true });
  a.hover('#one');
  const id = await recordClip(a);
  worker.send({ type: 'result', id, text: 'Draft.' });
  await wait(() => $('note').value === 'Draft.', 'draft not shown');
  assert.equal($('count').textContent, '0');
  a.type('Edited before save.');
  $('save').click();
  assert.match($('scroll').textContent, /Edited before save/);
  $('more').click();
  $('preferences').click();
  await wait(() => !$('local').disabled, 'no live settings');
  assert.ok($('moonshine').checked);
  $('browser').click();
  $('connect').click();
  await wait(() => !$('settings').open, 'failed to switch to browser speech');
  assert.equal(a.data.spotCheckVoice.engine, 'browser');
  a.hover('#two');
  a.key(' ');
  await wait(() => a.sessions.length === 1, 'live Chrome did not resume');
  a.sessions[0].say('Live interim');
  assert.equal($('note').value, 'Live interim');
});

test('panel • cancelling pending Moonshine discards its late transcript', async (t) => {
  const a = await setup(t);
  const worker = await chooseMoonshine(a);
  a.hover('#one');
  const id = await recordClip(a);
  a.$('cancel').click();
  worker.send({ type: 'result', id, text: 'Cancelled.' });
  await sleep(15);
  assert.equal(a.$('count').textContent, '0');
  assert.equal(a.$('note').value, '');
  assert.equal(a.tracks.at(-1).enabled, false);
  assert.equal(a.sessions.length, 0);
});

test('panel • Esc during Moonshine capture blocks queued worklet audio and release', async (t) => {
  const a = await setup(t);
  a.audio.useWorklet();
  await chooseMoonshine(a);
  a.hover('#one');
  a.key(' ');
  await wait(() => a.audio.processor?.port.onmessage, 'audio processor not ready');
  const late = a.audio.processor.port.onmessage;
  a.audio.speak();
  a.key('Escape');
  await wait(() => !a.tracks[0].enabled, 'Esc did not mute capture');
  assert.equal(a.audio.processor.port.onmessage, null);
  assert.equal(a.audio.feedWorklet(new Float32Array(128)), false, 'processor should stop');
  late({ data: new Float32Array(128).fill(0.5) });
  a.key(' ', 'keyup');
  await sleep(340);
  assert.equal(a.audio.requests.length, 1, 'cancelled audio sent for inference');
  assert.equal(a.$('count').textContent, '0');
  assert.equal(a.$('capture').hidden, true);
});

test('panel • closing settings during a switch to Moonshine cannot resume the old live service', async (t) => {
  const a = await setup(t),
    $ = a.$;
  await a.enable(false);
  $('more').click();
  $('preferences').click();
  $('moonshine').click();
  $('connect').click();
  await wait(() => a.audio.requests.length, 'model load did not start');
  const worker = a.audio.workers[0];
  assert.equal(a.tracks[0].readyState, 'ended');
  $('settings').close();
  worker.send({ type: 'ready' });
  await sleep(15);
  assert.ok(worker.terminated);
  assert.equal(a.tracks.length, 1, 'late setup opened another microphone');
  a.hover('#one');
  a.key(' ');
  await sleep(15);
  assert.equal(a.sessions.length, 0);
  assert.equal($('voice').textContent, 'Enable voice');
});

test('panel • a failed Moonshine setup never silently selects browser recognition', async (t) => {
  const a = await setup(t);
  await chooseMoonshine(a, { fail: true });
  assert.ok(a.$('settings').open);
  assert.ok(a.$('moonshine').checked);
  assert.ok(a.tracks.every((track) => !track.enabled || track.readyState === 'ended'));
  assert.equal(a.sessions.length, 0);
  assert.equal(a.$('count').textContent, '0');
});

test('panel • no audio and a worker error leave no blank note or browser recognition', async (t) => {
  const a = await setup(t),
    $ = a.$;
  const worker = await chooseMoonshine(a);
  a.hover('#one');
  a.key(' ');
  await wait(() => a.tracks.at(-1).enabled, 'microphone did not start');
  a.blur();
  await wait(() => !$('note').readOnly, 'silent capture stayed locked');
  assert.equal(a.audio.requests.length, 1, 'empty audio should never reach the model');
  const id = await recordClip(a);
  worker.send({ type: 'error', id, message: 'Transcription failed.' });
  assert.equal($('note').value, '');
  assert.equal($('count').textContent, '0');
  assert.equal(a.sessions.length, 0);
  assert.equal(a.tracks.at(-1).enabled, false);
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
  assert.match(
    a.records[0],
    /Paragraph context\n> First claim. This result needs evidence. Last claim./
  );
  $('scroll').querySelector('article button').click();
  await sleep(15);
  assert.equal($('quote').textContent, 'This result needs evidence.');
  a.hover('#one');
  await sleep(15);
  assert.equal($('quote').textContent, 'First claim.');
});
function savedNotes(a) {
  return Object.entries(a.data).find(([key]) => key.startsWith('review:'))?.[1].notes ?? [];
}

function panelKey(a, key, options = {}, target) {
  const d = a.$('note').ownerDocument;
  return (target || d.body).dispatchEvent(
    new d.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  );
}

function explanation(a) {
  return a
    .$('note')
    .ownerDocument.querySelector('[data-spotcheck-explanation]')
    ?.shadowRoot?.querySelector('dialog[open]');
}

test('integrated • Feels off saves the hovered sentence immediately and keeps details on edit', async (t) => {
  const a = await setup(t),
    $ = a.$,
    hitFirst = formatted(a);
  a.page.document.querySelector('#one').setAttribute('data-spotcheck-explanation', 'GUIDE_ONLY_731');
  a.hover('em');
  a.key('f');
  hitFirst();
  a.hover('#one');
  await wait(() => savedNotes(a).length === 1, 'F did not save');
  const [note] = savedNotes(a);
  assert.equal(note.reaction, 'f');
  assert.match(note.text, /something feels wrong/i);
  assert.equal(note.target.quote, 'This result needs evidence.');
  assert.equal(note.target.sentence, 2);
  assert.equal($('note').value, '');
  assert.equal($('quote').textContent, 'First claim.');
  assert.equal(a.tracks.length, 0);
  assert.equal(a.popups.length, 0);
  assert.equal(a.records.length, 0);
  $('copy').click();
  await wait(() => $('toast').textContent.startsWith('Copied'), 'no review');
  assert.doesNotMatch(a.records[0], /GUIDE_ONLY_731/);
  assert.match(a.records[0], /something feels wrong/i);
  assert.match(a.records[0], /investigate before editing/i);
  assert.match(a.records[0], /unchanged pending my decision/i);
  assert.match(a.records[0], /selection: 13–40/i);
  assert.match(
    a.records[0],
    /Paragraph context\n> First claim. This result needs evidence. Last claim./
  );
  const edit = [...$('scroll').querySelectorAll('button')].find((el) => el.textContent === 'Edit');
  edit.click();
  a.type('The denominators may differ.');
  $('save').click();
  await wait(() => $('scroll').textContent.includes('The denominators may differ.'), 'edit lost');
  await sleep(10); // Let the edit jump and page notifications settle before closing the DOM.
  await a.reopen();
  assert.equal($('count').textContent, '1');
  const [updated] = savedNotes(a);
  assert.equal(updated.id, note.id);
  assert.equal(updated.reaction, 'f');
  assert.deepEqual(updated.target, note.target);
  $('copy').click();
  await wait(() => $('toast').textContent.startsWith('Copied'), 'edited review missing');
  assert.match(a.records[1], /The denominators may differ/);
  assert.match(a.records[1], /investigate before editing/i);
  assert.match(a.records[1], /> This result needs evidence\./);
});

test('integrated • every reaction works from both keyboard surfaces without activating voice', async (t) => {
  const a = await setup(t);
  const keys = ['f', 'd', 's', 'a', 'k', 'x'];
  a.hover('#one');
  for (const key of keys) a.key(key);
  await wait(() => savedNotes(a).length === keys.length, 'missing page reactions');
  a.hover('#two');
  await wait(() => a.$('quote').textContent === 'Second claim.', 'target did not follow');
  for (const key of keys) {
    panelKey(a, key);
    panelKey(a, key, { repeat: true });
  }
  const notes = savedNotes(a);
  assert.deepEqual(
    notes.map((n) => n.reaction),
    [...keys, ...keys]
  );
  assert.equal(new Set(notes.map((n) => n.id)).size, 2 * keys.length);
  assert.equal(new Set(notes.map((n) => n.text)).size, keys.length);
  assert.ok(notes.slice(0, keys.length).every((n) => n.target.path === '#one'));
  assert.ok(notes.slice(keys.length).every((n) => n.target.path === '#two'));
  assert.equal(a.sessions.length + a.tracks.length + a.audio.workers.length, 0);
});

test('panel • Explain is a private reading action and releases the passage when closed', async (t) => {
  const a = await setup(t);
  const d = a.$('note').ownerDocument;
  const calls = [];
  d.defaultView.open = (...args) => calls.push(args);
  d.defaultView.fetch = async (...args) => calls.push(args);
  formatted(a);
  a.page.document.querySelector('#two').setAttribute('data-spotcheck-explanation', '<i>Guide text</i>');
  a.hover('em');
  a.key('e');
  await wait(() => explanation(a), 'E did not open an explanation');
  const modal = explanation(a);
  assert.match(modal.textContent, /This result needs evidence/);
  a.hover('#two');
  a.key('f');
  panelKey(a, 'd');
  panelKey(a, 'e');
  await sleep(15);
  assert.equal(explanation(a), modal);
  assert.equal(d.querySelectorAll('[data-spotcheck-explanation]').length, 1);
  assert.match(modal.textContent, /This result needs evidence/);
  assert.equal(a.$('count').textContent, '0');
  assert.equal(a.tracks.length + a.records.length + a.popups.length + calls.length, 0);
  assert.equal(
    a.sent.some((m) => m.type === 'readText'),
    false
  );
  modal.close();
  await wait(() => !explanation(a), 'dialog stayed open');
  a.hover('#two');
  await wait(() => a.$('quote').textContent === 'Second claim.', 'hover stayed locked');
  panelKey(a, 'e');
  await wait(() => explanation(a), 'panel E did not work');
  assert.match(explanation(a).textContent, /Second claim/);
  assert.match(explanation(a).textContent, /<i>Guide text<\/i>/);
  assert.equal(explanation(a).querySelector('i'), null);
  a.switchTab(25);
  await wait(() => !a.connected(), 'tab did not detach');
  assert.ok(!explanation(a), 'private quote remained after a tab switch');
  assert.deepEqual(savedNotes(a), []);
});

test('integrated • E switches between adjacent terms and the sentence without retargeting F', async (t) => {
  const a = await setup(t);
  const d = a.page.document;
  const p = d.querySelector('#one');
  p.dataset.spotcheckExplanation = 'Compare both summaries.';
  p.innerHTML =
    'First claim. The <span data-spotcheck-explanation="The middle value.">median</span>' +
    ' differs from the <dfn data-spotcheck-explanation="The arithmetic average.">mean</dfn>. Last claim.';
  const sentence = 'The median differs from the mean.';
  for (const term of p.querySelectorAll('span,dfn')) {
    term.getBoundingClientRect = () => new a.page.DOMRect(60, 152, 60, 18);
    term.getClientRects = () => [term.getBoundingClientRect()];
  }
  let hit = p.querySelector('span').firstChild;
  d.caretPositionFromPoint = () => ({ offsetNode: hit, offset: 2 });
  a.hover('#one span');
  a.key('e');
  await wait(() => explanation(a), 'page E did not explain the first term');
  assert.equal(explanation(a).querySelector('blockquote').textContent, 'median');
  assert.equal(explanation(a).querySelector('.reply p').textContent, 'The middle value.');
  assert.match(explanation(a).querySelector('details').textContent, /median differs from the mean/);
  explanation(a).close();
  await sleep(0); // Flush the panel's unlock message before sending more pointer events.

  hit = p.querySelector('dfn').firstChild;
  a.hover('#one dfn');
  await sleep(0);
  assert.equal(a.$('explain').tagName, 'BUTTON');
  a.$('explain').click();
  await wait(() => explanation(a), 'panel Explain did not follow the second term');
  assert.equal(explanation(a).querySelector('blockquote').textContent, 'mean');
  assert.equal(explanation(a).querySelector('.reply p').textContent, 'The arithmetic average.');
  explanation(a).close();
  await sleep(0);

  hit = p.querySelector('span').nextSibling;
  a.hover('#one');
  await sleep(0);
  panelKey(a, 'e');
  await wait(() => explanation(a), 'panel E did not restore the passage');
  assert.equal(explanation(a).querySelector('blockquote').textContent, sentence);
  assert.equal(explanation(a).querySelector('.reply p').textContent, 'Compare both summaries.');
  explanation(a).close();
  await sleep(0);
  assert.equal(savedNotes(a).length, 0);

  hit = p.querySelector('dfn').firstChild;
  a.hover('#one dfn');
  a.key('f');
  await wait(() => savedNotes(a).length === 1, 'F did not save the sentence');
  const [note] = savedNotes(a);
  assert.equal(note.reaction, 'f');
  assert.equal(note.target.sentence, 2);
  assert.equal(note.target.quote, sentence);
  assert.doesNotMatch(JSON.stringify(note), /middle value|arithmetic average/);
  a.$('copy').click();
  await wait(() => a.records.length === 1, 'review was not copied');
  assert.match(a.records[0], /> The median differs from the mean\./);
  assert.doesNotMatch(a.records[0], /middle value|arithmetic average|Compare both summaries/);
});

test('integrated • a pinned term refreshes its definition after Explain closes', async (t) => {
  const a = await setup(t);
  const d = a.page.document;
  d.querySelector('#one').innerHTML =
    'Compare <dfn data-spotcheck-explanation="Original definition.">pooled median</dfn>.';
  const term = d.querySelector('dfn');
  const pointer = (type) =>
    term.dispatchEvent(new a.page.MouseEvent(type, { bubbles: true, clientX: 77, clientY: 165 }));
  pointer('pointerdown');
  const range = d.createRange();
  range.setStart(term.firstChild, 7);
  range.setEnd(term.firstChild, 13);
  d.getSelection().addRange(range);
  pointer('pointerup');
  await wait(() => a.$('quote').textContent === 'median', 'selection did not pin');
  a.key('e');
  await wait(() => explanation(a), 'E did not open the pinned term');
  assert.equal(explanation(a).querySelector('.reply p').textContent, 'Original definition.');
  a.hover('#two');
  term.dataset.spotcheckExplanation = 'Revised definition.';
  await sleep(270); // Let the page mutation settle while the explanation locks the target.
  explanation(a)?.close();
  await sleep(0); // Flush the panel unlock and any refreshed target through the Chrome port.
  a.$('explain').click();
  await wait(() => explanation(a), 'could not reopen the pinned term');
  assert.equal(explanation(a).querySelector('.reply p').textContent, 'Revised definition.');
  assert.equal(explanation(a).querySelector('blockquote').textContent, 'pooled median');
  explanation(a).close();
  await sleep(0);
  assert.equal(a.$('quote').textContent, 'median');
  assert.equal(a.$('release').hidden, false);
  a.key('f');
  await wait(() => savedNotes(a).length === 1, 'F did not use the pin');
  const [note] = savedNotes(a);
  assert.equal(note.target.quote, 'median');
  assert.deepEqual(note.target.span, { start: 15, end: 21 });
});

test('integrated • Copy for AI excludes newly ignored context under a stationary pointer', async (t) => {
  const a = await setup(t);
  const d = a.page.document;
  d.querySelector('#one').innerHTML =
    'Compare the <dfn data-spotcheck-explanation="The middle value.">median</dfn>. ' +
    '<span>Private draft.</span> Public comparison.';
  const term = d.querySelector('dfn');
  d.caretPositionFromPoint = () => ({ offsetNode: term.firstChild, offset: 2 });
  d.elementFromPoint = () => term;
  a.hover('dfn');
  await wait(() => a.$('quote').textContent === 'Compare the median.', 'missing sentence target');
  d.querySelector('#one span').setAttribute('data-spotcheck-ignore', '');
  await sleep(270);
  panelKey(a, 'e');
  await wait(() => explanation(a), 'panel E did not open the updated term');
  const modal = explanation(a);
  const copy = [...modal.querySelectorAll('button')].find((el) => el.textContent === 'Copy for AI');
  copy.click();
  await wait(() => a.records.length === 1, 'term prompt did not reach the clipboard');
  assert.doesNotMatch(a.records[0], /Private draft/);
  assert.match(a.records[0], /The middle value/);
  assert.match(a.records[0], /Public comparison/);
  assert.doesNotMatch(modal.textContent, /Private draft/);
  assert.deepEqual(savedNotes(a), []);
});

test('panel • Investigate uses the flagged passage even after hover moves elsewhere', async (t) => {
  const a = await setup(t),
    $ = a.$;
  formatted(a);
  const flag = $('quick').querySelector('[data-key="f"]');
  assert.ok(flag.disabled);
  a.hover('em');
  await wait(() => !flag.disabled, 'flag control stayed disabled');
  flag.click();
  const edit = [...$('scroll').querySelectorAll('button')].find((el) => el.textContent === 'Edit');
  edit.click();
  a.type('The denominators may differ.');
  $('save').click();
  a.hover('#two');
  await wait(() => $('quote').textContent === 'Second claim.', 'hover did not resume');
  $('scroll').querySelector('button.investigate').click();
  const modal = explanation(a);
  assert.equal(modal.querySelector('blockquote').textContent, 'This result needs evidence.');
  assert.match(modal.querySelector('textarea').value, /wrong/i);
  a.page.document.querySelector('#two').textContent = 'An unrelated edit.';
  await sleep(30);
  assert.equal(explanation(a), modal);
  assert.equal(a.records.length, 0);
  const copy = [...modal.querySelectorAll('button')].find((el) => el.textContent === 'Copy for AI');
  copy.click();
  await wait(() => !modal.querySelector('a').hidden, 'copy did not finish');
  assert.match(a.records[0], /This result needs evidence/);
  assert.match(a.records[0], /First claim/);
  assert.match(a.records[0], /wrong/i);
  assert.match(a.records[0], /denominators may differ/);
  assert.doesNotMatch(a.records[0], /Second claim|Extra source|private=1|fragment/);
  a.key('Escape');
  await wait(() => !explanation(a), 'Esc on the page did not close the dialog');
  assert.equal($('count').textContent, '1');
});

test('panel • shortcuts cannot replace text or interrupt dictation', async (t) => {
  const a = await setup(t);
  a.hover('#one');
  await wait(() => a.$('quote').textContent.includes('First claim'), 'no active passage');
  for (const key of ['f', 'd', 'a', 'e']) {
    for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey', 'isComposing'])
      assert.ok(panelKey(a, key, { [modifier]: true }));
    assert.ok(panelKey(a, key, {}, a.$('note')));
  }
  a.type('Unfinished draft');
  panelKey(a, 'f');
  panelKey(a, 'e');
  a.key('d');
  await sleep(15);
  assert.equal(a.$('note').value, 'Unfinished draft');
  assert.equal(a.$('count').textContent, '0');
  assert.ok(!explanation(a));
  a.$('cancel').click();
  await a.enable(false);
  a.hover('#one');
  a.key(' ');
  await wait(() => a.sessions.length === 1, 'voice did not start');
  a.key('a');
  panelKey(a, 'f');
  panelKey(a, 'e');
  a.key(' ', 'keyup');
  panelKey(a, 'd');
  await wait(() => a.sessions[0].stopped, 'voice did not stop');
  assert.equal(a.$('count').textContent, '0');
  assert.ok(!explanation(a));
  a.sessions[0].say('Voice comment only.', true);
  a.sessions[0].onend();
  await wait(() => savedNotes(a).length === 1, 'voice comment lost');
  assert.equal(savedNotes(a)[0].text, 'Voice comment only.');
  assert.equal(savedNotes(a)[0].reaction, undefined);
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

test('integrated • Key points filters by reader and keeps feedback on the chosen passage', async (t) => {
  const a = await setup(t, { request: false });
  const $ = a.$, d = a.page.document;
  Object.assign(d.querySelector('#one').dataset, {
    spotcheckKeyPoint: 'The measurement',
    spotcheckSummary: 'Shared finding.',
  });
  Object.assign(d.querySelector('#two').dataset, {
    spotcheckKeyPoint: 'Proposed assignment',
    spotcheckSummary: 'Team A reviewed four jobs.',
    spotcheckWhy: 'Capacity limits are unknown.',
    spotcheckQuestion: 'Would you change the queue?',
    spotcheckFor: 'Team lead',
  });
  Object.assign(d.querySelector('p:last-of-type').dataset, {
    spotcheckKeyPoint: 'Another perspective',
    spotcheckSummary: 'Check the denominator.',
    spotcheckFor: 'Statistician',
  });
  await a.session.set({ 'open:3': { tabId: 24, serial: 'reader' } });
  await a.ready();
  const reader = $('keyAudience');
  await wait(() => reader.options.length === 3, 'reader views did not arrive');
  assert.equal(reader.value, '');
  assert.equal($('keyCard').hidden, true);
  reader.value = 'Team lead';
  reader.dispatchEvent(new reader.ownerDocument.defaultView.Event('change', { bubbles: true }));
  $('keyPoints').click();
  await wait(() => $('keyTitle').textContent === 'The measurement', 'shared point missing');
  assert.equal($('keyProgress').textContent, '1 of 2');
  $('keyNext').click();
  await wait(() => $('keyTitle').textContent === 'Proposed assignment', 'wrong reader point');
  assert.equal($('keyNext').disabled, true);
  assert.equal($('keySummary').textContent, 'Team A reviewed four jobs.');
  assert.equal($('keyWhy').textContent, 'Capacity limits are unknown.');
  assert.equal($('keyQuestion').textContent, 'Would you change the queue?');
  assert.equal($('quote').textContent, 'Second claim.');
  assert.deepEqual(savedNotes(a), []);
  a.hover('#one');
  a.key('f');
  await wait(() => savedNotes(a).length === 1, 'flag did not save');
  const [note] = savedNotes(a);
  assert.equal(note.reaction, 'f');
  assert.equal(note.target.path, '#two');
  assert.equal(note.target.quote, 'Second claim.');
  $('copy').click();
  await wait(() => a.records.length === 1, 'missing review export');
  assert.match(a.records[0], /> Second claim\./);
  const commentary = /Team lead|Proposed assignment|four jobs|Capacity limits|change the queue|Shared finding|denominator/;
  assert.doesNotMatch(a.records[0], commentary);
  assert.doesNotMatch(JSON.stringify(note), commentary);
  $('keyExit').click();
  await wait(() => $('keyCard').hidden, 'reader mode did not exit');
  a.hover('#one');
  await wait(() => $('quote').textContent.includes('First claim'), 'hover did not resume');
});

test('integrated • hiding an active key point retires its card and feedback target', async (t) => {
  const a = await setup(t, { request: false });
  const p = a.page.document.querySelector('#two');
  p.dataset.spotcheckKeyPoint = 'Withdrawn recommendation';
  p.dataset.spotcheckSummary = 'Retired rationale.';
  await a.session.set({ 'open:3': { tabId: 24, serial: 'hidden' } });
  await a.ready();
  await wait(() => !a.$('keyMode').hidden, 'missing key point controls');
  a.$('keyPoints').click();
  await wait(() => !a.$('keyCard').hidden && a.$('quote').textContent === 'Second claim.', 'point did not open');
  p.hidden = true;
  await wait(() => a.$('keyMode').hidden, 'hidden point remained available');
  assert.doesNotMatch(a.$('keyCard').textContent, /Withdrawn recommendation|Retired rationale/);
  assert.doesNotMatch(a.$('quote').textContent, /Second claim/);
  panelKey(a, 'f');
  await sleep(0);
  assert.deepEqual(savedNotes(a), []);
  assert.equal(a.records.length, 0);
});
