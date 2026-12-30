// The extension ships the browser build and its complete Q8 model locally.
// @ts-expect-error The vendored ESM runtime has no TypeScript declarations.
import { env, pipeline } from './local-v1/transformers.min.js';

type Request = { type: 'load' } | { type: 'transcribe'; id: number; samples: Float32Array };
type Recognizer = (
  audio: Float32Array,
  options: { max_new_tokens: number }
) => Promise<{ text: string }>;
async function load(): Promise<Recognizer> {
  const base = new URL('./local-v1/', import.meta.url);
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = env.useFSCache = false;
  env.localModelPath = base.pathname;
  const wasm = env.backends.onnx.wasm;
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmPaths = base.href;
  const runtime = await fetch(new URL('ort-wasm-simd-threaded.jsep.wasm', base));
  if (!runtime.ok) throw Error('Missing WASM runtime.');
  wasm.wasmBinary = await runtime.arrayBuffer();
  return pipeline('automatic-speech-recognition', 'moonshine', {
    device: 'wasm',
    dtype: 'q8',
    local_files_only: true,
  });
}
let model: Promise<Recognizer> | undefined;
async function handle(data: Request) {
  try {
    const transcribe = await (model ??= load());
    if (data.type === 'load') return postMessage({ type: 'ready' });
    const seconds = data.samples.length / 16000;
    const result = await transcribe(data.samples, {
      max_new_tokens: Math.max(12, Math.ceil(seconds * 7)),
    });
    postMessage({ type: 'result', id: data.id, text: result.text.trim() });
  } catch {
    postMessage({
      type: 'error',
      id: data.type === 'load' ? undefined : data.id,
      message:
        data.type === 'load'
          ? 'Moonshine could not load. Check that the complete extension is installed.'
          : 'Moonshine could not transcribe this comment. Retry or type it.',
    });
  }
}
// A cancelled call may still be running. Never overlap access to one model.
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Request>) => {
  queue = queue.then(() => handle(data));
  return queue;
};
