'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/../.test-build/voice.js', 'utf8');

// Every web API in this fixture is simulated, including model installation.
function setup(opts = {}) {
  const sessions = [],
    events = [],
    tracks = [],
    probes = [],
    installs = [],
    requests = [];
  const timers = new Map();
  let now = 0;
  function advance(ms) {
    const end = now + ms;
    while (timers.size) {
      const [fn, when] = [...timers].sort((a, b) => a[1] - b[1])[0];
      if (when > end) break;
      now = when;
      timers.delete(fn);
      fn();
    }
    now = end;
  }
  class Recognition {
    static async available(options) {
      probes.push(options);
      return opts.status || 'available';
    }
    static async install(options) {
      installs.push(options);
      return opts.installOK !== false;
    }
    constructor() {
      sessions.push(this);
      this.stops = 0;
    }
    start(track) {
      if (opts.startError) throw opts.startError;
      this.track = track;
      this.enabledAtStart = track?.enabled;
    }
    stop() {
      this.stops++;
    }
    abort() {
      this.aborted = true;
      this.onerror?.({ error: 'aborted' });
    }
    say(...terms) {
      this.onresult?.({
        results: terms.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
      });
    }
  }
  if (opts.local !== false) Recognition.prototype.processLocally = false;
  if (opts.quality !== false) Recognition.prototype.quality = 'command';
  if (opts.phrases !== false) Recognition.prototype.phrases = [];
  class Phrase {
    constructor(phrase, boost) {
      this.phrase = phrase;
      this.boost = boost;
    }
  }
  const stream = () => {
    const track = {
      kind: 'audio',
      readyState: 'live',
      enabled: true,
      stop() {
        this.readyState = 'ended';
      },
    };
    tracks.push(track);
    return { getAudioTracks: () => [track], getTracks: () => [track] };
  };
  const window = {
    [opts.prefixed ? 'webkitSpeechRecognition' : 'SpeechRecognition']: Recognition,
    SpeechRecognitionPhrase: Phrase,
    navigator: {
      mediaDevices: {
        async getUserMedia(options) {
          requests.push(options);
          return opts.open ? opts.open(stream) : stream();
        },
      },
    },
  };
  vm.runInNewContext(source, {
    window,
    setTimeout(fn, ms) {
      timers.set(fn, now + ms);
      return fn;
    },
    clearTimeout(fn) {
      timers.delete(fn);
    },
  });
  const v = new window.SpotCheckSpeech();
  return {
    v,
    sessions,
    events,
    tracks,
    probes,
    installs,
    requests,
    timers,
    Recognition,
    start(hints) {
      return v.start((...event) => events.push(event), hints);
    },
    advance,
    expire() {
      advance(100000);
    },
  };
}

test('browser mode reuses one muted track, never sends hints, and waits for final corrections', async () => {
  const a = setup({ prefixed: true });
  assert.ok(a.v.supported);
  assert.equal(a.v.ready, false);
  await Promise.all([a.v.connect('browser'), a.v.connect('browser')]);
  assert.equal(a.requests.length, 1);
  assert.equal(a.requests[0].video, false);
  const track = a.tracks[0];
  for (let i = 0; i < 3; i++) {
    assert.ok(a.v.ready);
    assert.equal(track.enabled, false);
    assert.equal(a.start(['TEAD']), true);
    const r = a.sessions.at(-1);
    assert.ok(r.enabledAtStart);
    assert.equal(r.track, track);
    assert.equal(r.lang, 'en-US');
    assert.equal(r.phrases.length, 0);
    assert.equal(r.processLocally, false);
    r.say(['Please cite', true], ['teed', false]);
    a.v.finish();
    assert.equal(track.enabled, true);
    a.advance(300);
    assert.equal(track.enabled, false);
    assert.equal(a.start(), false);
    assert.equal(a.sessions.length, i + 1);
    a.v.finish();
    assert.equal(r.stops, 1);
    r.say(['Please cite', true], ['TEAD.', true]);
    r.onend();
    assert.deepEqual(a.events.at(-1), ['Please cite TEAD.', true, null]);
    assert.equal(a.timers.size, 0);
  }
  a.v.release();
  assert.equal(a.requests.length, 1);
  assert.equal(track.readyState, 'ended');
  assert.equal(a.v.ready, false);
});

test('local model probes, installs, and starts with matching dictation quality, limited hints and no network fallback', async () => {
  const opts = { status: 'downloadable' };
  const a = setup(opts);
  assert.equal(await a.v.localStatus(), 'downloadable');
  await assert.rejects(a.v.connect('local'), /on-device/i);
  assert.equal(a.requests.length, 0);
  const installed = a.v.installLocal();
  assert.equal(a.installs.length, 1, 'installer invoked before first await');
  assert.equal(await installed, true);
  opts.status = 'available';
  await a.v.connect('local');
  for (const arg of [...a.probes, ...a.installs]) {
    assert.equal(arg.quality, 'dictation');
    assert.equal(arg.processLocally, true);
    assert.equal(arg.langs.join(), 'en-US');
  }
  const hints = [
    '  SOX10 ',
    'sox10',
    null,
    'a'.repeat(200),
    ...Array.from({ length: 80 }, (_, i) => 'term ' + i),
  ];
  a.start(hints);
  const r = a.sessions[0];
  assert.ok(r.processLocally);
  assert.equal(r.quality, 'dictation');
  assert.equal(r.phrases.length, 40);
  assert.equal(r.phrases[0].phrase, 'SOX10');
  assert.equal(r.phrases[1].phrase, 'term 0');
  r.onerror({ error: 'phrases-not-supported' });
  assert.match(a.events.at(-1)[2], /hints/i);
  assert.equal(a.sessions.length, 1);
  assert.equal(a.tracks[0].enabled, false);
  a.start(hints);
  assert.equal(a.sessions[1].phrases.length, 0);
  assert.ok(a.sessions[1].processLocally);
  a.v.release();
});

test('local APIs fail closed when missing. Older local models can omit quality and vocabulary APIs', async () => {
  const absent = setup({ local: false });
  assert.equal(await absent.v.localStatus(), 'unavailable');
  await assert.rejects(absent.v.connect('local'), /on-device/i);
  await assert.rejects(absent.v.installLocal(), /on-device/i);
  assert.equal(absent.requests.length, 0);
  const old = setup({ quality: false, phrases: false });
  await old.v.connect('local');
  old.start(['clones']);
  assert.ok(old.sessions[0].processLocally);
  assert.equal(old.sessions[0].quality, undefined);
  assert.equal(old.sessions[0].phrases, undefined);
  old.v.cancel();
  delete old.Recognition.prototype.processLocally;
  assert.equal(old.start(), false);
  assert.match(old.events.at(-1)[2], /on-device/i);
  assert.equal(old.tracks[0].enabled, false);
  old.v.release();
});

test('partials are kept as drafts after timeout or end, and matching final words still count as final', async () => {
  const a = setup();
  await a.v.connect('browser');
  for (const kind of ['timeout', 'end', 'final']) {
    a.start();
    const r = a.sessions.at(-1);
    r.say(['Add the missing', false]);
    a.v.finish();
    a.advance(300);
    r.onstart();
    assert.equal(r.stops, 2, 'retry stop after a short key press');
    if (kind === 'final') r.say(['Add the missing', true]);
    if (kind === 'timeout') a.expire();
    else r.onend();
    const [text, final, error] = a.events.at(-1);
    assert.ok(final);
    assert.equal(text, 'Add the missing');
    if (kind === 'final') assert.equal(error, null);
    else assert.match(error, /partial/i);
    assert.equal(a.tracks[0].enabled, false);
  }
  a.start();
  a.v.finish();
  a.expire();
  assert.match(a.events.at(-1)[2], /no speech/i);
  a.v.release();
});

test('release during pending permission stops the late grant. Denials surface without sending audio', async () => {
  let grant;
  const a = setup({
    open: (make) =>
      new Promise((resolve) => {
        grant = () => resolve(make());
      }),
  });
  const connection = a.v.connect('browser');
  a.v.release();
  grant();
  await assert.rejects(connection, /canceled/);
  assert.equal(a.tracks[0].readyState, 'ended');
  assert.equal(a.v.ready, false);
  const denied = setup({
    open() {
      throw { name: 'NotAllowedError' };
    },
  });
  await assert.rejects(denied.v.connect('browser'), /permission/i);
  assert.equal(denied.sessions.length, 0);
  const bad = setup({ startError: { name: 'NotAllowedError' } });
  await bad.v.connect('local');
  assert.equal(bad.start(), false);
  assert.equal(bad.tracks[0].enabled, false);
  assert.match(bad.events[0][2], /denied/i);
  bad.v.release();
});

test('cancellation invalidates callbacks. A hardware disconnect returns the draft and releases the mic', async () => {
  const a = setup();
  await a.v.connect('browser');
  a.start();
  const r = a.sessions.at(-1),
    stale = r.onend;
  a.v.finish();
  a.v.cancel();
  stale();
  a.expire();
  assert.equal(a.events.length, 0);
  let disconnected = 0;
  a.v.onDisconnect = () => disconnected++;
  a.start();
  a.sessions.at(-1).say(['Revise this', false]);
  a.tracks[0].onended();
  assert.equal(disconnected, 1);
  assert.equal(a.v.ready, false);
  assert.equal(a.events.at(-1)[0], 'Revise this');
  assert.match(a.events.at(-1)[2], /disconnected/i);
});

test('a short Space press keeps the microphone open for 300 ms and captures the final words', async () => {
  const a = setup();
  await a.v.connect('local');
  a.start();
  const r = a.sessions[0];
  r.say(['Please move this', false]);
  a.v.finish();
  a.advance(120);
  r.onstart();
  a.v.finish();
  a.advance(179);
  assert.equal(r.stops, 0);
  assert.equal(r.track.enabled, true);
  assert.equal(a.start(), false);
  r.say(['Please move this figure', false]);
  a.advance(1);
  assert.equal(r.track.enabled, false);
  assert.equal(r.stops, 1);
  a.advance(4999);
  assert.equal(a.events.at(-1)[1], false);
  r.say(['Please move this figure down.', true]);
  r.onend();
  assert.deepEqual(a.events.at(-1), ['Please move this figure down.', true, null]);
  assert.equal(a.timers.size, 0);
  a.v.release();
});

test('an early end does not unlock a different target or discard trailing results during release', async () => {
  const a = setup();
  await a.v.connect('browser');
  a.start();
  const r = a.sessions[0];
  r.say(['Add the', false]);
  a.v.finish(240);
  a.advance(100);
  r.onend();
  assert.equal(r.track.enabled, false, 'microphone is unnecessary if recognition ended early');
  assert.equal(a.start(), false);
  a.advance(139);
  r.say(['Add the units.', true]);
  assert.equal(a.events.at(-1)[1], false);
  a.advance(1);
  assert.deepEqual(a.events.at(-1), ['Add the units.', true, null]);
  assert.equal(a.timers.size, 0);
  a.v.release();
});

test('finish(0), cancel and release all mute immediately during a pending tail', async () => {
  for (const op of ['blur', 'cancel', 'release']) {
    const a = setup();
    await a.v.connect('browser');
    a.start();
    const r = a.sessions[0];
    a.v.finish();
    a.advance(85);
    if (op === 'blur') {
      a.v.finish(0);
      a.v.finish(0);
      assert.equal(r.stops, 1);
      r.say(['Final text.', true]);
      r.onend();
      assert.deepEqual(a.events.at(-1), ['Final text.', true, null]);
    } else {
      a.v[op]();
      assert.equal(r.aborted, true);
      assert.equal(a.events.length, 0);
      assert.equal(a.v.ready, op !== 'release');
    }
    assert.equal(r.track.enabled, false);
    assert.equal(a.timers.size, 0);
    if (!a.v.ready) await a.v.connect('browser');
    a.start();
    a.advance(400);
    assert.equal(a.sessions[1].track.enabled, true, 'no stale tail may mute the next comment');
    a.v.release();
  }
});

test('a missed keyup is limited to 90 seconds followed by up to five seconds muted for finals', async () => {
  const a = setup();
  await a.v.connect('local');
  a.start();
  const r = a.sessions[0];
  r.say(['A partial', false]);
  a.advance(89999);
  assert.equal(r.track.enabled, true);
  a.advance(1);
  assert.equal(r.track.enabled, false);
  assert.equal(r.stops, 1);
  a.advance(4999);
  assert.equal(a.events.at(-1)[1], false);
  a.advance(1);
  assert.match(a.events.at(-1)[2], /partial/i);
  assert.equal(a.timers.size, 0);
  a.v.release();
});
