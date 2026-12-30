// Only the Chrome extension carries Moonshine. All executable code and weights
// are pinned at build time so an installed copy can run with no network access.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const npm = 'https://registry.npmjs.org/@huggingface/transformers/-/transformers-3.8.1.tgz';
const model =
  'https://huggingface.co/onnx-community/moonshine-base-ONNX/resolve/b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad/';
const ort = 'https://raw.githubusercontent.com/microsoft/onnxruntime/89f8206ba4/';
const license =
  'https://raw.githubusercontent.com/moonshine-ai/moonshine/d8d8fa29d05ca67441a7719e70099f9f48917a93/LICENSE';
const hashes = {
  'transformers.min.js': 'aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa',
  'transformers-LICENSE.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'ort-wasm-simd-threaded.jsep.mjs': '08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9',
  'ort-wasm-simd-threaded.jsep.wasm':
    'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39',
  'onnxruntime-LICENSE.txt': '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
  'onnxruntime-ThirdPartyNotices.txt':
    'e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc',
  'moonshine-LICENSE.txt': 'fa7d1174dd8af6a7cd280be20b80d10095ed4c19b5b20b61a7715c3ad790dc5f',
  'moonshine/config.json': 'fab7241d1e9fc6c2370c4c6dfb5da79bb54d67ed9ab6b507ac51d29d2abe01d1',
  'moonshine/generation_config.json':
    'f9b3f711b57be7def2e50a8942f64f36ee0a55fad5b84ff93a687b6c5bcc1d44',
  'moonshine/preprocessor_config.json':
    'fa43a7017ef85cd1d0fba0d9aae77c8adb16990ae6f11115631f41ec5d8aa679',
  'moonshine/special_tokens_map.json':
    'ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356',
  'moonshine/tokenizer.json': '7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f',
  'moonshine/tokenizer_config.json': 'edaee394565d428ea98a663ae7209cdcfeefc5585c42d7a570ff7c986df2cd15',
  'moonshine/onnx/decoder_model_merged_quantized.onnx':
    'cc9f3cd6698a369c6008b41aa60aa3fb3322e7f03c9bdf19d8e6b7200afca4f3',
  'moonshine/onnx/encoder_model_quantized.onnx':
    '1dd9ab0a7f987113d30affcba5a068d11c8f90fa0223caa3e491ade431ad9751',
};
const maxBuffer = 64 * 1024 * 1024;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function download(url) {
  const { stdout } = await promisify(execFile)(
    'curl',
    ['-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '180', url],
    { encoding: 'buffer', maxBuffer }
  );
  return stdout;
}

export async function stageMoonshine(destination, cache = '.moonshine-cache/v1') {
  let archive;
  async function get(name) {
    if (name.startsWith('moonshine/')) return download(model + name.slice('moonshine/'.length));
    if (name === 'moonshine-LICENSE.txt') return download(license);
    if (name === 'onnxruntime-LICENSE.txt') return download(ort + 'LICENSE');
    if (name === 'onnxruntime-ThirdPartyNotices.txt') return download(ort + 'ThirdPartyNotices.txt');
    archive ??= download(npm).then((bytes) => {
      if (sha(bytes) !== '207714c36765b87accfd9b7b0672c3505805af97140990e0d9f8ac6e3cd5471e')
        throw Error('Transformers.js archive failed its SHA-256 check.');
      return bytes;
    });
    const file = name === 'transformers-LICENSE.txt' ? 'LICENSE' : 'dist/' + name;
    return execFileSync('tar', ['-xzOf', '-', 'package/' + file], { input: await archive, maxBuffer });
  }
  await Promise.all(
    Object.entries(hashes).map(async ([name, expected]) => {
      const source = join(cache, name);
      const target = join(destination, name);
      let bytes = existsSync(source) ? readFileSync(source) : undefined;
      if (!bytes || sha(bytes) !== expected) {
        console.log('Fetching Chrome speech asset', name);
        bytes = await get(name);
        if (sha(bytes) !== expected) throw Error('SHA-256 mismatch for ' + name);
        mkdirSync(dirname(source), { recursive: true });
        writeFileSync(source, bytes);
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    })
  );
}
