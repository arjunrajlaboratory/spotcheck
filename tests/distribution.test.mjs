import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { embedReview } from '@arjunrajlaboratory/spotcheck/embed';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

test('distribution • Chrome ships the extension name, tagline and all declared assets', () => {
  const root = 'apps/chrome/dist';
  const manifest = json(join(root, 'manifest.json'));
  assert.equal(manifest.name, 'SpotCheck — Point and Speak');
  assert.equal(manifest.action.default_title, manifest.name);
  assert.ok(manifest.description.startsWith('Review at the speed of thought.'));
  assert.ok(manifest.description.length <= 132);
  const panel = new JSDOM(readFileSync(join(root, manifest.side_panel.default_path), 'utf8'));
  const doc = panel.window.document;
  assert.equal(doc.title, manifest.name);
  assert.equal(doc.querySelector('h1').textContent, 'SpotCheck');
  for (const asset of [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.background.service_worker,
    ...Array.from(doc.querySelectorAll('[src]'), (el) => el.getAttribute('src')),
    ...Array.from(doc.querySelectorAll('link[href]'), (el) => el.getAttribute('href')),
  ]) {
    assert.ok(readFileSync(join(root, asset)).length > 0, asset);
  }
  panel.window.close();
});

test('distribution • Chrome ships the local worker, runtime and model without adding site access', () => {
  const root = 'apps/chrome/dist';
  const manifest = json(join(root, 'manifest.json'));
  const policy = manifest.content_security_policy.extension_pages;
  assert.match(policy, /'wasm-unsafe-eval'/);
  assert.doesNotMatch(policy, /'unsafe-eval'|https?:/);
  assert.deepEqual(manifest.host_permissions ?? [], []);
  for (const asset of [
    'transcriber.js',
    'pcm.js',
    'local-v1/transformers.min.js',
    'local-v1/ort-wasm-simd-threaded.jsep.mjs',
    'local-v1/ort-wasm-simd-threaded.jsep.wasm',
    'local-v1/moonshine/tokenizer.json',
    'local-v1/moonshine/onnx/encoder_model_quantized.onnx',
    'local-v1/moonshine/onnx/decoder_model_merged_quantized.onnx',
  ]) {
    assert.ok(statSync(join(root, asset)).size > 0, asset);
  }
});

test('distribution • public web package exposes its CLI and script under the current name', () => {
  const pkg = json('packages/web/package.json');
  assert.equal(pkg.name, '@arjunrajlaboratory/spotcheck');
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.publishConfig.access, 'public');
  // npm publish drops a bin path that starts with './'.
  assert.equal(pkg.bin['spotcheck-embed'], 'bin/spotcheck-embed.mjs');
  assert.equal(pkg.exports['./global'], './dist/spotcheck.global.js');
  for (const path of [pkg.bin['spotcheck-embed'], pkg.exports['./global']]) {
    assert.ok(readFileSync(join('packages/web', path)).length > 0);
  }
});

test('distribution • package metadata and portable builds carry the SpotCheck license', () => {
  const root = json('package.json');
  const lock = json('package-lock.json');
  const license = readFileSync('LICENSE', 'utf8').trim();
  assert.match(license, /^MIT License/);
  assert.equal(lock.version, root.version);
  for (const dir of ['', 'packages/core', 'packages/voice', 'packages/web', 'apps/chrome']) {
    const pkg = json(join(dir, 'package.json'));
    assert.equal(pkg.version, root.version);
    assert.equal(pkg.license, 'MIT');
    assert.equal(lock.packages[dir].version, pkg.version);
    assert.equal(lock.packages[dir].license, pkg.license);
    if (dir) assert.equal(readFileSync(join(dir, 'dist/LICENSE'), 'utf8').trim(), license);
  }
  assert.equal(json('apps/chrome/dist/manifest.json').version, root.version);
  for (const file of ['apps/static/dist/SpotCheck-Static.html', 'packages/web/dist/spotcheck.global.js'])
    assert.ok(readFileSync(file, 'utf8').includes(license), file);
  assert.ok(embedReview('<body>Example</body>').includes(license));
  for (const notice of ['moonshine-LICENSE.txt', 'transformers-LICENSE.txt',
    'onnxruntime-LICENSE.txt', 'onnxruntime-ThirdPartyNotices.txt'])
    assert.ok(statSync(join('apps/chrome/dist/local-v1', notice)).size > 0, notice);
});
