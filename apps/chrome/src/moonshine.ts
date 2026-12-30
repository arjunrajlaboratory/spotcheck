import type { SpotCheckVoiceUpdate } from '@arjunrajlaboratory/spotcheck-voice';

type CaptureNode = AudioWorkletNode | ScriptProcessorNode;
interface Note {
  id: number;
  update: SpotCheckVoiceUpdate;
  buffer: Float32Array;
  count: number;
  signal: boolean;
  node?: CaptureNode;
  tail?: number;
  deadline?: number;
  submitted: boolean;
}

// A single muted microphone is reused between gestures. The worker is only
// created when the user explicitly chooses Moonshine and enables voice.
export class MoonshineController {
  readonly mode = 'moonshine';
  input: MediaStreamTrack | null = null;
  onDisconnect: (() => void) | null = null;
  onProcessing: (() => void) | null = null;
  onLevel: ((level: number, seconds: number) => void) | null = null;
  private serial = 0;
  private worker?: Worker;
  private stream?: MediaStream;
  private audio?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private worklet = false;
  private note?: Note;
  private rejectSetup?: (err: Error) => void;
  get supported() {
    return (
      typeof Worker === 'function' &&
      typeof AudioContext === 'function' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function'
    );
  }
  get ready() {
    return !!this.source && this.input?.readyState === 'live';
  }

  async connect() {
    if (this.ready) return;
    this.release();
    if (!this.supported) throw Error('On-device recording is unavailable.');
    const worker = (this.worker = new Worker(chrome.runtime.getURL('transcriber.js'), {
      type: 'module',
    }));
    try {
      await new Promise<void>((resolve, reject) => {
        const done = (err?: Error) => {
          clearTimeout(timeout);
          this.rejectSetup = undefined;
          if (err) reject(err);
          else resolve();
        };
        const timeout = window.setTimeout(() => done(Error('Moonshine setup timed out.')), 45000);
        this.rejectSetup = done;
        worker.onerror = worker.onmessageerror = () => {
          if (this.worker !== worker) return;
          if (this.rejectSetup)
            this.rejectSetup(Error('Moonshine could not start. Reopen voice settings to retry.'));
          else {
            this.release();
            this.onDisconnect?.();
          }
        };
        worker.onmessage = ({ data }) => {
          if (this.worker !== worker) return;
          if (this.rejectSetup) {
            if (data.type === 'ready') done();
            else if (data.type === 'error') done(Error(data.message));
            return;
          }
          const note = this.note;
          if (!note?.submitted || data.id !== note.id) return;
          if (data.type === 'error') this.complete(note, '', data.message);
          if (data.type === 'result') this.complete(note, data.text.trim());
        };
        worker.postMessage({ type: 'load' });
      });
      if (this.worker !== worker) throw Error('Voice setup cancelled.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const input = stream.getAudioTracks()[0];
      if (input) input.enabled = false;
      if (this.worker !== worker || !input || input.readyState !== 'live') {
        stream.getTracks().forEach((t) => t.stop());
        throw Error('The microphone is unavailable.');
      }
      this.stream = stream;
      this.input = input;
      input.onended = () => {
        if (this.input !== input) return;
        this.release();
        this.onDisconnect?.();
      };
      const audio = (this.audio = new AudioContext({ sampleRate: 16000 }));
      if (audio.audioWorklet && typeof AudioWorkletNode === 'function') {
        try {
          await audio.audioWorklet.addModule(chrome.runtime.getURL('pcm.js'));
          if (this.worker === worker) this.worklet = true;
        } catch {
          /* Use the main-thread PCM fallback when a worklet cannot load. */
        }
      }
      if (this.worker !== worker) throw Error('Voice setup cancelled.');
      this.source = audio.createMediaStreamSource(stream);
    } catch (error) {
      if (this.worker === worker) this.release();
      throw error;
    }
  }

  start(update: SpotCheckVoiceUpdate) {
    if (this.note) return false;
    const { audio, source, input } = this;
    if (!audio || !source || !input || !this.ready) {
      update('', true, 'Enable Moonshine to connect the microphone.');
      return false;
    }
    const note: Note = {
      id: ++this.serial,
      update,
      buffer: new Float32Array(audio.sampleRate * 28),
      count: 0,
      signal: false,
      submitted: false,
    };
    this.note = note;
    const fail = () => this.complete(note, '', 'Could not capture audio. Check your microphone.');
    const receive = (samples: Float32Array) => {
      if (this.note !== note || note.submitted || !samples.length) return;
      const n = Math.min(samples.length, note.buffer.length - note.count);
      note.buffer.set(samples.subarray(0, n), note.count);
      note.count += n;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += samples[i] ** 2;
      const rms = Math.sqrt(sum / n);
      note.signal ||= rms > 0.0001;
      this.onLevel?.(rms, note.count / audio.sampleRate);
      if (note.count === note.buffer.length) this.finish(0);
    };
    try {
      if (audio.state !== 'running') void audio.resume().catch(fail);
      if (this.worklet) {
        const node = new AudioWorkletNode(audio, 'spotcheck-pcm', {
          channelCount: 1,
          channelCountMode: 'explicit',
        });
        note.node = node;
        node.port.onmessage = (e) => receive(e.data);
        node.onprocessorerror = fail;
      } else {
        const node = audio.createScriptProcessor(1024, 1, 1);
        note.node = node;
        node.onaudioprocess = (e) => {
          e.outputBuffer?.getChannelData(0).fill(0);
          receive(e.inputBuffer.getChannelData(0));
        };
      }
      input.enabled = true;
      source.connect(note.node);
      note.node.connect(audio.destination);
      note.deadline = window.setTimeout(() => this.finish(0), 28000);
      return true;
    } catch {
      fail();
      return false;
    }
  }

  finish(tailMs = 300) {
    const note = this.note;
    if (!note || note.submitted) return;
    if (tailMs > 0) {
      note.tail ??= window.setTimeout(() => this.finish(0), tailMs);
      return;
    }
    this.stopInput(note);
    if (!note.signal || !note.count)
      return this.complete(note, '', 'No microphone signal. Check the input and try again.');
    note.submitted = true;
    this.onProcessing?.();
    const data = note.buffer.subarray(0, note.count);
    const samples = mono16k(data, this.audio!.sampleRate);
    note.buffer = new Float32Array(0);
    note.deadline = window.setTimeout(() => {
      if (this.note !== note) return;
      this.complete(note, '', 'Moonshine timed out. Enable voice again.');
      this.release();
      this.onDisconnect?.();
    }, 45000);
    try {
      this.worker!.postMessage({ type: 'transcribe', id: note.id, samples }, [samples.buffer]);
    } catch {
      this.complete(note, '', 'Could not transcribe this note. Try again.');
    }
  }
  private stopInput(note: Note) {
    if (this.input) this.input.enabled = false;
    clearTimeout(note.tail);
    clearTimeout(note.deadline);
    const node = note.node;
    if (!node) return;
    if ('port' in node) {
      node.port.onmessage = null;
      node.onprocessorerror = null;
      node.port.postMessage('stop');
      node.port.close();
    } else node.onaudioprocess = null;
    this.source?.disconnect();
    node.disconnect();
    note.node = undefined;
  }
  private complete(note: Note, text: string, error?: string) {
    if (this.note !== note) return;
    this.cancel();
    note.update(
      text,
      true,
      error || (text ? null : 'No words detected. Try again or type your comment.')
    );
  }
  cancel() {
    if (this.note) this.stopInput(this.note);
    this.note = undefined;
  }
  release() {
    this.cancel();
    this.rejectSetup?.(Error('Voice setup cancelled.'));
    this.worker?.terminate();
    this.worker = undefined;
    if (this.input) this.input.onended = null;
    this.input = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    this.source = undefined;
    if (this.audio && this.audio.state !== 'closed') void this.audio.close().catch(() => {});
    this.audio = undefined;
    this.worklet = false;
  }
}

function mono16k(data: Float32Array, rate: number) {
  if (rate === 16000) return data.slice();
  const ratio = rate / 16000;
  const output = new Float32Array(Math.floor(data.length / ratio));
  let pos = 0;
  for (let i = 0; i < output.length; i++) {
    const end = Math.min(data.length, (i + 1) * ratio);
    let sum = 0;
    while (pos < end) {
      const ix = Math.floor(pos);
      const next = Math.min(end, ix + 1);
      sum += data[ix] * (next - pos);
      pos = next;
    }
    output[i] = sum / ratio;
  }
  return output;
}
