import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpeechController } from '@arjunrajlaboratory/spotcheck-voice';

test('voice imports and reports unavailable in a server-side render', async () => {
  const speech = new SpeechController();
  assert.equal(speech.supported, false);
  assert.equal(speech.ready, false);
  assert.equal(await speech.localStatus(), 'unavailable');
  await assert.rejects(speech.connect('browser'), /unavailable/i);
  await assert.rejects(speech.connect('local'), /unavailable/i);
  const events = [];
  assert.equal(
    speech.start((...args) => events.push(args)),
    false
  );
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].slice(0, 2), ['', true]);
  assert.match(events[0][2], /unavailable/i);
  speech.cancel();
  speech.release();
});
