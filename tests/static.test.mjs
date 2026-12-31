import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { JSDOM, VirtualConsole } from 'jsdom';
import { embedReview } from '@arjunrajlaboratory/spotcheck/embed';

const report = `<!doctype html><meta charset="utf-8"><title>İstanbul review</title>
<body><button data-present>Present</button><main id="main"><p id="target">One <em>short</em> sentence. Second sentence.</p></main>
<div id="deck"><p>Slides.</p></div>
<script type="application/json" data-sci-data="example">{"label":"</body>", "value":9}</script>
<script id="sci-report-runtime">document.querySelector('[data-present]').onclick=()=>document.body.classList.add('presenting');</script>
</body></html>`;
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spotcheck-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('static • original text, markup, payloads and runtime survive byte-for-byte', () => {
  const copy = embedReview(report);
  assert.equal(copy.replace(/\n<script data-spotcheck-embed="1">[\s\S]*?<\/script>\n/, ''), report);
  assert.equal((copy.match(/<script data-spotcheck-embed=/g) || []).length, 1);
  assert.throws(() => embedReview(copy), /already/);
  assert.throws(
    () => embedReview('<meta http-equiv="Content-Security-Policy" content="script-src none">'),
    /security policy/i
  );
  assert.throws(() => embedReview(' '), /nonempty/);
});
test('static • opening from disk requires no fetch, review is optional, deck toggling preserves the panel', async (t) => {
  const out = join(fixture(t), 'report.html'),
    errors = [];
  writeFileSync(out, embedReview(report));
  const dom = await JSDOM.fromFile(out, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e)),
    beforeParse(w) {
      w.structuredClone = structuredClone;
      w.fetch = () => {
        errors.push('no calls expected');
        throw Error('offline');
      };
    },
  });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  const wait = () => new Promise((resolve) => w.requestAnimationFrame(resolve));
  await wait();
  assert.equal(w.location.protocol, 'file:');
  assert.equal(d.querySelectorAll('script[src],link[rel="stylesheet"]').length, 0);
  assert.equal(d.querySelector('[data-spotcheck-panel]'), null);
  d.querySelector('[data-spotcheck-launcher]').shadowRoot.querySelector('button').click();
  const panel = d.querySelector('[data-spotcheck-panel]');
  assert.ok(panel);
  assert.equal(panel.hasAttribute('data-paused'), false);
  d.querySelector('[data-present]').click();
  await wait();
  assert.equal(panel.hasAttribute('data-paused'), true);
  assert.equal(d.querySelector('[data-spotcheck-overlay]'), null);
  d.body.classList.remove('presenting');
  await wait();
  assert.ok(d.querySelector('[data-spotcheck-overlay]'));
  panel.shadowRoot.getElementById('pause').click();
  d.body.classList.add('presenting');
  await wait();
  d.body.classList.remove('presenting');
  await wait();
  assert.equal(panel.hasAttribute('data-paused'), true);
  assert.deepEqual(errors, []);
});
test('static • the CLI refuses existing paths, invalid UTF-8 and accidental double embeds', (t) => {
  const dir = fixture(t),
    source = join(dir, 'draft.html'),
    copy = join(dir, 'draft-review.html');
  const run = (...args) =>
    spawnSync(process.execPath, ['packages/web/bin/spotcheck-embed.mjs', ...args], {
      encoding: 'utf8',
    });
  writeFileSync(source, report);
  assert.equal(run(source).status, 0);
  assert.equal(readFileSync(copy, 'utf8'), embedReview(report));
  assert.equal(run(source, source).status, 1);
  assert.equal(run(source).status, 1);
  assert.equal(run(copy).status, 1);
  assert.equal(readFileSync(source, 'utf8'), report);
  writeFileSync(source, Buffer.from([0xff, 0xfe, 0x00]));
  assert.equal(run(source, join(dir, 'bad.html')).status, 1);
});
test('static • the local converter treats submitted HTML as inert text and emits the CLI result', async (t) => {
  const html = readFileSync('apps/static/dist/SpotCheck-Static.html', 'utf8');
  let output;
  const errors = [];
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///SpotCheck-Static.html',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e)),
    beforeParse(w) {
      w.TextDecoder = TextDecoder;
      w.Blob = Blob;
      w.URL.createObjectURL = (b) => {
        output = b;
        return 'blob:example';
      };
      w.URL.revokeObjectURL = () => {};
    },
  });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  const draft = report + '<script>window.reportRan=true;</script>';
  const file = {
    name: 'research.html',
    arrayBuffer: async () => new TextEncoder().encode(draft).buffer,
  };
  const e = new w.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { files: [file] } });
  w.dispatchEvent(e);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(errors, []);
  assert.equal(w.reportRan, undefined);
  assert.equal(d.querySelector('#download').download, 'research-review.html');
  assert.equal(await output.text(), embedReview(draft));
});

test('static • a previously embedded 1.2 report cannot acquire a second reviewer', () => {
  const existing = '<script data-glance-embed="1">/* old reviewer */</script>';
  assert.throws(
    () => embedReview(report.replace('</body></html>', existing + '</body></html>')),
    /already/
  );
  assert.match(embedReview(report), /data-spotcheck-embed="1"/);
});

test('static • a pinned phrase in a local report supports one-tap reactions and a read-only explanation', async (t) => {
  const errors = [];
  const dom = new JSDOM(embedReview(report), {
    url: 'file:///draft.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e)),
    beforeParse(w) {
      w.structuredClone = structuredClone;
      w.fetch = () => {
        errors.push('unexpected request');
        throw Error('offline');
      };
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
      };
      w.Range.prototype.getBoundingClientRect = () => new w.DOMRect(12, 22, 80, 13);
      w.Range.prototype.getClientRects = function () {
        return [this.getBoundingClientRect()];
      };
    },
  });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  const wait = () => new Promise((done) => w.requestAnimationFrame(done));
  await wait();
  d.querySelector('#target').setAttribute(
    'data-spotcheck-explanation',
    'This explanation ships in the HTML.'
  );
  const range = d.createRange();
  range.selectNodeContents(d.querySelector('#target em'));
  w.getSelection().addRange(range);
  d.querySelector('[data-spotcheck-launcher]').shadowRoot.querySelector('button').click();
  const panel = d.querySelector('[data-spotcheck-panel]').shadowRoot;
  assert.equal(panel.querySelector('#quote').textContent, 'short');
  panel.querySelector('[data-key="f"]').click();
  assert.equal(panel.querySelector('article q').textContent, 'short');
  panel.querySelector('#explain').click();
  const host = panel.querySelector('[data-spotcheck-explanation]');
  assert.match(host.shadowRoot.textContent, /This explanation ships in the HTML/);
  host.shadowRoot.querySelector('header button').click();
  const term = d.querySelector('#target em');
  term.dataset.spotcheckExplanation = 'An offline term definition.';
  await new Promise((done) => setTimeout(done, 270));
  panel.querySelector('#explain').click();
  const modal = panel.querySelector('[data-spotcheck-explanation]').shadowRoot;
  assert.equal(modal.querySelector('blockquote').textContent, 'short');
  assert.equal(modal.querySelector('.reply p').textContent, 'An offline term definition.');
  assert.doesNotMatch(modal.textContent, /This explanation ships in the HTML/);
  d.body.classList.add('presenting');
  await wait();
  assert.equal(panel.querySelector('[data-spotcheck-explanation]'), null);
  assert.equal(panel.querySelectorAll('article').length, 1);
  assert.deepEqual(errors, []);
});

test('static • offline key points cover an inline claim and a table without fetching a service', async (t) => {
  const errors = [];
  const source = report.replace('<em>short</em>',
    '<span data-spotcheck-key-point="The claim" data-spotcheck-summary="First stop.">short</span>')
    .replace('</main>', '<table data-spotcheck-key-point="The comparison" data-spotcheck-summary="Second stop.">' +
      '<caption>Review times</caption><tr><td>12</td></tr></table></main>');
  const dom = new JSDOM(embedReview(source), {
    url: 'file:///review.html', runScripts: 'dangerously', pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e)),
    beforeParse(w) {
      w.fetch = () => { throw Error('unexpected fetch'); };
      w.structuredClone = structuredClone;
      w.Range.prototype.getBoundingClientRect = () => new w.DOMRect(10, 45, 130, 20);
      w.Range.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
    },
  });
  const w = dom.window, d = w.document;
  t.after(() => w.close());
  const wait = () => new Promise((done) => w.requestAnimationFrame(done));
  await wait();
  d.querySelector('[data-spotcheck-launcher]').shadowRoot.querySelector('button').click();
  const panel = d.querySelector('[data-spotcheck-panel]').shadowRoot;
  const get = (id) => panel.getElementById(id);
  get('keyPoints').click();
  assert.equal(get('quote').textContent, 'short');
  get('keyNext').click();
  assert.equal(get('quote').textContent, 'Review times');
  assert.equal(get('keySummary').textContent, 'Second stop.');
  get('keyPrev').click();
  panel.querySelector('[data-key="f"]').click();
  assert.equal(panel.querySelector('article q').textContent, 'short');
  get('keyExit').click();
  assert.equal(get('keyCard').hidden, true);
  await wait();
  assert.deepEqual(errors, []);
});
