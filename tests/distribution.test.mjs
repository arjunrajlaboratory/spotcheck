import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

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

test('distribution • private web package exposes its CLI and script under the current name', () => {
  const pkg = json('packages/web/package.json');
  assert.equal(pkg.name, '@arjunrajlaboratory/spotcheck');
  assert.equal(pkg.private, true);
  assert.equal(pkg.bin['spotcheck-embed'], './bin/spotcheck-embed.mjs');
  assert.equal(pkg.exports['./global'], './dist/spotcheck.global.js');
  for (const path of [pkg.bin['spotcheck-embed'], pkg.exports['./global']]) {
    assert.ok(readFileSync(join('packages/web', path)).length > 0);
  }
});
