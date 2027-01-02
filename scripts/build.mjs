import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { stageMoonshine } from './moonshine-assets.mjs';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const workspaces = ['packages/core', 'packages/voice', 'packages/web', 'apps/chrome'];
const root = json('package.json');
const license = readFileSync('LICENSE', 'utf8').trim();
// Portable scripts and review copies can be shared without the package.
const banner = { js: '/*!\n' + license + '\n*/' };
for (const path of ['.', ...workspaces]) {
  const p = json(path + '/package.json');
  if (p.license !== 'MIT') throw Error('Check license in ' + path);
  // Only the web package is published. It bundles the core and voice code.
  if ((p.private === true) === (path === 'packages/web') || p.version !== root.version)
    throw Error('Check private status and version in ' + path);
}
const chrome = 'apps/chrome';
if (json(chrome + '/static/manifest.json').version !== root.version)
  throw Error('Chrome version mismatch');
rmSync('.types', { force: true, recursive: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], {
  stdio: 'inherit',
});
for (const dir of [...workspaces.map((w) => w + '/dist'), 'apps/static/dist', '.test-build']) {
  rmSync(dir, { force: true, recursive: true });
  mkdirSync(dir, { recursive: true });
  if (dir.endsWith('/dist')) cpSync('LICENSE', join(dir, 'LICENSE'));
}
const defaults = {
  bundle: true,
  target: 'es2022',
  platform: 'browser',
  legalComments: 'none',
  tsconfig: 'tsconfig.json',
  charset: 'utf8',
};
for (const name of ['core', 'voice', 'web']) {
  const dir = 'packages/' + name;
  const entries = name === 'web' ? ['index', 'page'] : ['index'];
  await build({
    ...defaults,
    entryPoints: entries.map((n) => dir + '/src/' + n + '.ts'),
    outdir: dir + '/dist',
    format: 'esm',
  });
  cpSync('.types/' + dir + '/src', dir + '/dist', { recursive: true });
}
// The standalone web tarball must resolve both JS and TS with no registry.
// Include the small local declaration tree for the shared model types.
const web = 'packages/web';
for (const file of readdirSync(web + '/dist').filter((n) => n.endsWith('.d.ts'))) {
  const path = join(web, 'dist', file);
  const text = readFileSync(path, 'utf8')
    .replaceAll('@arjunrajlaboratory/spotcheck-core', './core/index.js')
    .replaceAll('@arjunrajlaboratory/spotcheck-voice', './voice/index.js');
  writeFileSync(path, text);
}
for (const dep of ['core', 'voice'])
  cpSync('.types/packages/' + dep + '/src', web + '/dist/' + dep, { recursive: true });
// Compile the review runtime once, then inline it in both the pure function
// and the offline file picker. Never fetch assets in the recipient's browser.
const embedded = {
  ...defaults,
  banner,
  minify: true,
  charset: 'ascii',
  write: false,
  format: 'iife',
  supported: { 'inline-script': true },
};
const runtime = (await build({ ...embedded, entryPoints: [web + '/src/static.ts'] })).outputFiles[0].text;
if (runtime.toLowerCase().includes('</script')) throw Error('Unexpected script terminator in runtime');
const define = { __SPOTCHECK_RUNTIME__: JSON.stringify(runtime) };
await build({
  ...defaults,
  entryPoints: [web + '/src/embed.ts'],
  format: 'esm',
  define,
  outfile: web + '/dist/embed.js',
});
const builder = (await build({ ...embedded, entryPoints: ['apps/static/builder.ts'], define }))
  .outputFiles[0].text;
if (builder.toLowerCase().includes('</script')) throw Error('Unexpected script terminator in builder');
writeFileSync(
  'apps/static/dist/SpotCheck-Static.html',
  readFileSync('apps/static/index.html', 'utf8').replace('/* SPOTCHECK_BUILDER */', () => builder)
);
await build({
  ...defaults,
  entryPoints: [web + '/src/index.ts'],
  format: 'iife',
  globalName: 'SpotCheck',
  banner,
  outfile: web + '/dist/spotcheck.global.js',
});
cpSync(chrome + '/static', chrome + '/dist', { recursive: true });
cpSync(chrome + '/README.md', chrome + '/dist/README.md');
await build({
  ...defaults,
  entryPoints: ['background', 'page', 'panel', 'mic', 'pcm'].map((n) => chrome + '/src/' + n + '.ts'),
  format: 'iife',
  outdir: chrome + '/dist',
});
await build({
  ...defaults,
  entryPoints: [chrome + '/src/transcriber.worker.ts'],
  format: 'esm',
  bundle: false,
  outfile: chrome + '/dist/transcriber.js',
});
await stageMoonshine(chrome + '/dist/local-v1');
// Old regression suites use these test-only aliases inside sandboxed documents.
for (const [name, contents] of Object.entries({
  voice:
    "import {SpeechController} from '@arjunrajlaboratory/spotcheck-voice'; window.SpotCheckSpeech=SpeechController;",
  sentences:
    "import {createSentenceDetector} from './packages/web/src/sentences.ts'; window.SpotCheckSentences=createSentenceDetector;",
})) {
  await build({
    ...defaults,
    stdin: { contents, resolveDir: process.cwd(), loader: 'ts' },
    format: 'iife',
    outfile: '.test-build/' + name + '.js',
  });
}
console.log('Built private packages, browser script and Chrome extension.');
