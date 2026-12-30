// Offline smoke test. Provide a 16 kHz mono PCM16 WAV path. It stays local.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const input = await readFile(process.argv[2]);
const start = input.indexOf('data') + 8;
assert.equal(input.toString('ascii', 0, 4), 'RIFF');
assert.equal(input.readUInt16LE(22), 1);
assert.equal(input.readUInt32LE(24), 16000);
assert.equal(input.readUInt16LE(34), 16);
const pcm = new Float32Array(Math.floor(input.readUInt32LE(start - 4) / 2));
for (let i = 0; i < pcm.length; i++) pcm[i] = input.readInt16LE(start + 2 * i) / 32768;
const assets = new URL('../apps/chrome/dist/local-v1/', import.meta.url);
globalThis.self = globalThis;
globalThis.fetch = async (resource) => {
  const url = new URL(resource, assets);
  assert.ok(url.href.startsWith(assets.href), 'Unexpected request');
  return new Response(await readFile(fileURLToPath(url)));
};
let last;
globalThis.postMessage = (data) => {
  if (data.type !== 'progress') {
    last = data;
    console.log(data);
  }
};
const hostProcess = globalThis.process;
globalThis.process = undefined;
try {
  await import('../apps/chrome/dist/transcriber.js');
} finally {
  globalThis.process = hostProcess;
}
await self.onmessage({ data: { type: 'load' } });
assert.equal(last.type, 'ready');
for (const id of [1, 2]) {
  console.time('Inference ' + id);
  await self.onmessage({ data: { type: 'transcribe', id, samples: pcm } });
  console.timeEnd('Inference ' + id);
  assert.equal(last.type, 'result');
  assert.equal(last.id, id);
  assert.ok(last.text);
  if (process.argv[3]) assert.match(last.text, new RegExp(process.argv[3], 'i'));
}
