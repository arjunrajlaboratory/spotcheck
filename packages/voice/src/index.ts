/** Web Speech dictation. Only an explicit connect() call opens the microphone. */
export type SpotCheckVoiceMode = 'local' | 'browser';
export type SpotCheckVoiceStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';
export type SpotCheckVoiceUpdate = (text: string, final: boolean, error: string | null) => void;

export interface SpotCheckSpeech {
  readonly mode: SpotCheckVoiceMode | null;
  readonly input: MediaStreamTrack | null;
  readonly supported: boolean;
  readonly ready: boolean;
  onDisconnect: (() => void) | null;
  localStatus(): Promise<SpotCheckVoiceStatus>;
  installLocal(): Promise<boolean>;
  connect(mode: SpotCheckVoiceMode): Promise<void>;
  start(update: SpotCheckVoiceUpdate, hints?: readonly string[]): boolean;
  finish(tailMs?: number): void;
  cancel(): void;
  release(): void;
}

// Chrome exposes Web Speech features incrementally. Keep the optional pieces
// local to this adapter so every use has an explicit capability check.
interface LocalOptions {
  langs: string[];
  processLocally: true;
  quality?: 'dictation';
}
interface Phrase {
  phrase: string;
  boost: number;
}
interface RecognitionResult {
  readonly 0?: { transcript: string };
  readonly isFinal: boolean;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  quality?: string;
  phrases?: Phrase[];
  unspokenPunctuation?: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
}
interface RecognitionConstructor {
  new (): Recognition;
  readonly prototype: Recognition;
  available?(options: LocalOptions): Promise<string>;
  install?(options: LocalOptions): Promise<boolean>;
}
interface WebSpeech {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
  SpeechRecognitionPhrase?: new (phrase: string, boost: number) => Phrase;
}
interface Connection {
  mode: SpotCheckVoiceMode;
  promise?: Promise<void>;
}
type Timer = ReturnType<typeof setTimeout>;
interface Session {
  recognition: Recognition;
  update: SpotCheckVoiceUpdate;
  text: string;
  interim: boolean;
  stopping: boolean;
  ended: boolean;
  tail?: Timer;
  watchdog?: Timer;
  deadline?: Timer;
  complete(error?: string | null): void;
  stop(): void;
}

// Resolve browser capabilities at use time so importing this module in a build
// tool or server-rendered app does not depend on a browser environment.
function speechApi(): WebSpeech | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & WebSpeech);
}

function recognizer(): RecognitionConstructor | undefined {
  const api = speechApi();
  return api?.SpeechRecognition ?? api?.webkitSpeechRecognition;
}

const language = 'en-US';
const unavailable = 'Speech recognition is unavailable here. Try desktop Chrome or type your note.';
const localMissing =
  'On-device English dictation is unavailable. Check the language pack or type your note.';
const partial = 'Chrome returned a partial transcript. Check it before saving.';
const failures = {
  'audio-capture': 'No microphone is available. Check your audio input or type your note.',
  'not-allowed': 'Microphone access was denied. Check Chrome and system permissions for the microphone.',
  'service-not-allowed': 'Chrome blocked the speech service. Check permissions or type your note.',
  'language-not-supported': 'US English speech recognition is unavailable here.',
  'no-speech': 'No speech detected. Try again or type your note.',
  'phrases-not-supported': 'This speech model does not accept vocabulary hints. Try again without hints.',
  network: 'Chrome could not reach its speech service. Check your connection or type your note.',
  aborted: 'Speech recognition was interrupted. Try again or type your note.',
};

function errorName(error: unknown): string {
  return error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
    ? error.name
    : '';
}

function localOptions(Recognizer: RecognitionConstructor): LocalOptions {
  const options: LocalOptions = { langs: [language], processLocally: true };
  if ('quality' in Recognizer.prototype) options.quality = 'dictation';
  return options;
}

function addHints(recognition: Recognition, hints: readonly string[]): void {
  const Phrase = speechApi()?.SpeechRecognitionPhrase;
  if (!Array.isArray(hints) || !('phrases' in recognition) || typeof Phrase !== 'function') return;
  const seen = new Set<string>(),
    phrases: Phrase[] = [];
  for (const hint of hints) {
    if (typeof hint !== 'string') continue;
    const term = hint.replace(/\s+/g, ' ').trim(),
      key = term.toLowerCase();
    if (!term || term.length > 80 || seen.has(key)) continue;
    seen.add(key);
    phrases.push(new Phrase(term, 3));
    if (phrases.length === 40) break;
  }
  if (phrases.length) recognition.phrases = phrases;
}

/** One controller owns one muted input stream and at most one active utterance.
 * Call release() when the review surface closes to stop the input stream.
 */
export class SpeechController implements SpotCheckSpeech {
  mode: SpotCheckVoiceMode | null = null;
  input: MediaStreamTrack | null = null;
  onDisconnect: (() => void) | null = null;
  private session: Session | null = null;
  private pending: Connection | null = null;
  private stream: MediaStream | null = null;
  private hintsEnabled = true;

  get supported(): boolean {
    return (
      typeof recognizer() === 'function' &&
      typeof window.navigator.mediaDevices?.getUserMedia === 'function'
    );
  }

  get ready(): boolean {
    return this.input?.readyState === 'live';
  }

  async localStatus(): Promise<SpotCheckVoiceStatus> {
    const Recognizer = recognizer();
    if (
      !this.supported ||
      !Recognizer ||
      !('processLocally' in Recognizer.prototype) ||
      typeof Recognizer.available !== 'function'
    )
      return 'unavailable';
    try {
      const status = await Recognizer.available(localOptions(Recognizer));
      if (status === 'downloadable' && !Recognizer.install) return 'unavailable';
      return status === 'available' || status === 'downloadable' || status === 'downloading'
        ? status
        : 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async installLocal(): Promise<boolean> {
    const Recognizer = recognizer();
    // Keep the install call inside the user's click, before any other await.
    if (typeof Recognizer?.install !== 'function' || !('processLocally' in Recognizer.prototype))
      throw Error(localMissing);
    let installed = false;
    try {
      installed = await Recognizer.install(localOptions(Recognizer));
    } catch (error) {
      if (errorName(error) === 'NotAllowedError')
        throw Error(
          'Chrome blocked the speech pack download. Check permissions and click to install again.'
        );
    }
    if (!installed)
      throw Error('English speech pack installation failed. Check your connection and retry.');
    return true;
  }

  async connect(mode: SpotCheckVoiceMode): Promise<void> {
    if (!this.supported) throw Error(unavailable);
    if (mode !== 'browser' && mode !== 'local') throw Error('Choose a voice mode first.');
    if (this.ready && this.mode === mode) return;
    if (this.pending?.mode === mode) return this.pending.promise;
    this.release();
    const req: Connection = { mode };
    this.pending = req;
    try {
      req.promise = this.acquire(req);
      await req.promise;
    } finally {
      if (this.pending === req) this.pending = null;
    }
  }

  private async acquire(req: Connection): Promise<void> {
    if (req.mode === 'local' && (await this.localStatus()) !== 'available') throw Error(localMissing);
    if (this.pending !== req) throw Error('Voice setup canceled.');
    let stream: MediaStream;
    try {
      stream = await window.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (error) {
      const name = errorName(error);
      if (['NotAllowedError', 'SecurityError'].includes(name)) throw Error(failures['not-allowed']);
      if (name === 'NotReadableError')
        throw Error('The microphone is busy. Check the input device and retry.');
      throw Error(failures['audio-capture']);
    }
    const track = stream.getAudioTracks()[0];
    if (track) track.enabled = false;
    if (this.pending !== req || track?.readyState !== 'live' || track.kind !== 'audio') {
      stream.getTracks().forEach((t) => t.stop());
      throw Error(this.pending !== req ? 'Voice setup canceled.' : failures['audio-capture']);
    }
    this.stream = stream;
    this.input = track;
    this.mode = req.mode;
    track.onended = () => {
      if (track !== this.input) return;
      const pending = this.session;
      this.release();
      pending?.update(pending.text, true, 'Microphone disconnected. Review any partial transcript.');
      this.onDisconnect?.();
    };
  }

  start(update: SpotCheckVoiceUpdate, hints: readonly string[] = []): boolean {
    const Recognizer = recognizer();
    // A second keydown must never flush or discard a still-finalizing comment.
    if (this.session) return false;
    const input = this.input;
    if (!Recognizer || input?.readyState !== 'live') {
      update('', true, this.supported ? 'Enable voice to connect the microphone.' : unavailable);
      return false;
    }
    const local = this.mode === 'local';
    let r: Recognition;
    try {
      r = new Recognizer();
      r.lang = language;
      r.continuous = true;
      r.interimResults = true;
      if ('unspokenPunctuation' in r) r.unspokenPunctuation = true;
      if (local) {
        // Never substitute a browser-selected (potentially remote) service.
        if (!('processLocally' in r)) throw Error(localMissing);
        r.processLocally = true;
        if (r.processLocally !== true) throw Error(localMissing);
        if ('quality' in r) r.quality = 'dictation';
        if (this.hintsEnabled) {
          try {
            addHints(r, hints);
          } catch {
            this.hintsEnabled = false;
          }
        }
      }
    } catch {
      update('', true, local ? localMissing : unavailable);
      return false;
    }

    const s: Session = {
      recognition: r,
      update,
      text: '',
      interim: false,
      stopping: false,
      ended: false,
      complete: (error = null) => {
        if (this.session !== s) return;
        this.cancel();
        if (!error && !s.text) error = failures['no-speech'];
        if (!error && s.interim) error = partial;
        update(s.text, true, error);
      },
      stop: () => {
        if (this.session !== s) return;
        try {
          r.stop();
        } catch {
          /* The finish deadline remains active. */
        }
      },
    };
    this.session = s;
    // A very short press may release before Chrome starts recognition.
    // Only retry stop() if we already requested it, never during the tail.
    r.onstart = () => {
      if (s.stopping) s.stop();
    };
    r.onresult = (event) => {
      if (this.session !== s) return;
      // Chrome sends the complete set of stable and replaceable phrases.
      const results = Array.from(event.results);
      const text = results
        .map((result) => result[0]?.transcript || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return;
      s.interim = results.some((result) => !result.isFinal);
      if (text === s.text) return;
      s.text = text;
      update(text, false, null);
    };
    r.onerror = ({ error }) => {
      if (this.session !== s) return;
      if (local && error === 'phrases-not-supported') this.hintsEnabled = false;
      s.complete(
        Object.hasOwn(failures, error)
          ? failures[error as keyof typeof failures]
          : 'Speech recognition failed. Try again or type your note.'
      );
    };
    r.onend = () => {
      if (this.session !== s) return;
      s.ended = true;
      input.enabled = false;
      // Keep the comment locked until the release window has elapsed, even
      // if Chrome ends the session and still has trailing results queued.
      if (s.tail === undefined) s.complete();
    };
    try {
      // Hard backstop for a lost keyup, a stalled page or a forgotten toggle.
      s.watchdog = setTimeout(() => {
        if (this.session === s) this.finish(0);
      }, 90000);
      input.enabled = true;
      r.start(input);
      return true;
    } catch (error) {
      const blocked = ['NotAllowedError', 'SecurityError'].includes(errorName(error));
      s.complete(blocked ? failures['not-allowed'] : local ? localMissing : unavailable);
      return false;
    }
  }

  finish(tailMs = 300): void {
    const s = this.session;
    if (!s || s.stopping) return;
    // Carry the last syllables through the input buffer after Space is
    // released. Repeated releases never extend this window. Blur passes 0.
    if (tailMs > 0 && Number.isFinite(tailMs)) {
      if (s.tail === undefined)
        s.tail = setTimeout(() => {
          if (this.session === s) this.finish(0);
        }, tailMs);
      return;
    }
    if (this.input) this.input.enabled = false;
    clearTimeout(s.watchdog);
    clearTimeout(s.tail);
    s.tail = undefined;
    s.stopping = true;
    if (s.ended) return s.complete();
    // The 5-second budget for final corrections starts when capture ends.
    s.deadline = setTimeout(() => s.complete(), 5000);
    s.stop();
  }

  cancel(): void {
    if (this.input) this.input.enabled = false;
    const s = this.session;
    if (!s) return;
    this.session = null;
    clearTimeout(s.watchdog);
    clearTimeout(s.tail);
    clearTimeout(s.deadline);
    const r = s.recognition;
    r.onstart = r.onresult = r.onerror = r.onend = null;
    try {
      r.abort();
    } catch {
      /* Already ended. */
    }
  }

  release(): void {
    this.pending = null;
    this.cancel();
    if (this.input) this.input.onended = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = this.input = this.mode = null;
  }
}
