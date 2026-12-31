import { mountKeyPoints } from './key-points-panel.js';
import {
  format,
  isReactionKey,
  label,
  hints,
  reactions,
  removeNote,
  upsertNote,
  link,
  type ReactionKey,
  type SpotCheckDocument,
  type SpotCheckNote,
  type SpotCheckTarget,
} from '@arjunrajlaboratory/spotcheck-core';
import { SpeechController } from '@arjunrajlaboratory/spotcheck-voice';
import { attachPage, type InlineGuide, type PageAdapter, type PageMessage } from './page.js';
import { mountPanel } from './panel.js';
import { explainLabel, openExplanation } from './explain.js';

export type {
  ReactionKey,
  SpotCheckDocument,
  SpotCheckNote,
  SpotCheckTarget,
  SpotCheckSpan,
} from '@arjunrajlaboratory/spotcheck-core';
export interface ReviewOptions {
  /** Limit picking, context and selection to this container. Defaults to document.body. */
  root?: Element;
  title?: string;
  /** Receive a detached snapshot after each saved change. Nothing is transmitted automatically. */
  onChange?: (review: SpotCheckDocument) => void;
  initialNotes?: readonly SpotCheckNote[];
  /** Initial voice preferences. Microphone activation always requires a separate user action. */
  clickToTalk?: boolean;
  reviewTranscripts?: boolean;
  terms?: readonly string[];
}
export interface ReviewHandle {
  getReview(): SpotCheckDocument;
  toMarkdown(): string;
  isPaused(): boolean;
  pause(): void;
  resume(): void;
  destroy(): void;
}
type Mode = 'idle' | 'space' | 'click' | 'button' | 'finishing';
let current: { root: Element; handle: ReviewHandle } | undefined;

/** Call after mounting the article. Imports alone never touch the host page. */
export function enableReview(options: ReviewOptions = {}): ReviewHandle {
  if (typeof document === 'undefined' || !document.body)
    throw Error('Call enableReview after the page has mounted.');
  const root = options.root === undefined ? document.body : options.root;
  if (!(root instanceof Element) || !document.body.contains(root))
    throw Error('Choose an element in the current page body.');
  if (current) {
    if (current.root === root) return current.handle;
    throw Error('Destroy the active SpotCheck review before selecting another root.');
  }
  const ui = mountPanel();
  let pointsRevision = 0;
  const points = mountKeyPoints(ui.compose, (index) =>
    page?.send({ type: 'point', index, revision: pointsRevision })
  );
  const buttons = Object.keys(reactions)
    .filter(isReactionKey)
    .map((key) => {
      const button = document.createElement('button');
      const shortcut = document.createElement('kbd');
      shortcut.textContent = key.toUpperCase();
      shortcut.setAttribute('aria-hidden', 'true');
      button.setAttribute('aria-keyshortcuts', key.toUpperCase());
      button.dataset.key = key;
      button.title = reactions[key].text;
      button.append(shortcut, reactions[key].label);
      button.onclick = () => react(key);
      ui.quick.append(button);
      return button;
    });
  const speech = new SpeechController();
  const life = new AbortController();
  let page: PageAdapter | undefined,
    inline: InlineGuide | undefined,
    target: SpotCheckTarget | null = null,
    draft: SpotCheckTarget | null = null;
  let editing: string | undefined,
    mode: Mode = 'idle',
    paused = false,
    disposed = false,
    setup = 0;
  let clickTalk = !!options.clickToTalk,
    check = !!options.reviewTranscripts;
  const documents = new Map<string, SpotCheckDocument>();
  let doc: SpotCheckDocument = { title: options.title ?? document.title, notes: [] };
  let route = '';
  let notice = 0;
  let closeExplanation: (() => void) | undefined;
  const snapshot = () => structuredClone(doc);
  const locked = () => !!draft || mode !== 'idle' || !ui.config.hidden || !!closeExplanation;
  const anchor = () => draft || target;
  const actions = {
    getReview: snapshot,
    toMarkdown: () => format(doc),
    isPaused: () => paused,
    pause,
    resume,
    destroy,
  };
  function say(text = '', isError = false) {
    clearTimeout(notice);
    ui.message.classList.toggle('hot', isError);
    ui.message.textContent = text;
    if (text && !isError) notice = window.setTimeout(() => say(), 3100);
  }
  function render() {
    if (disposed) return;
    const active = anchor(),
      live = mode !== 'idle',
      waiting = mode === 'finishing';
    points.setDisabled(locked() || paused);
    ui.pause.textContent = paused ? 'Resume' : 'Pause';
    ui.contents.hidden = ui.voice.hidden = paused;
    ui.host.toggleAttribute('data-paused', paused);
    ui.voice.disabled = live;
    ui.voice.textContent = live
      ? waiting
        ? 'Finishing…'
        : 'Mic live'
      : speech.ready
        ? 'Voice ready'
        : 'Enable voice';
    ui.voice.title = speech.ready ? 'Disconnect microphone' : 'Choose a speech engine';
    ui.voice.classList.toggle('live', live);
    ui.target.textContent = active ? label(active) : 'Point to a sentence';
    ui.quote.textContent = active?.quote || 'Hover over text or a figure. Drag to select exact words.';
    ui.note.disabled = !active;
    ui.note.readOnly = live;
    ui.note.rows = draft ? 3 : 1;
    ui.cancel.hidden = !draft;
    ui.save.hidden = !draft || live;
    ui.save.disabled = !ui.note.value.trim();
    ui.save.textContent = editing ? 'Update' : 'Save';
    ui.dictate.disabled = !active || waiting || !ui.config.hidden;
    ui.dictate.textContent = waiting ? 'Finishing…' : live ? 'Stop' : 'Dictate';
    ui.dictate.classList.toggle('live', live);
    ui.quick.hidden = ui.explain.hidden = !!draft || live || !ui.config.hidden;
    ui.explain.disabled = !active;
    ui.explain.title = inline ? explainLabel(inline.quote) : 'Explain without adding a comment';
    for (const button of buttons) button.disabled = !active;
    const n = doc.notes.length;
    ui.download.disabled = ui.copy.disabled = !n || live;
    ui.copy.textContent = n ? 'Copy review · ' + n : 'Copy review';
    ui.hint.textContent = waiting
      ? 'Waiting for the last word…'
      : mode === 'space'
        ? 'Listening · Release Space to finish'
        : mode === 'click'
          ? 'Listening · Click again to finish'
          : mode === 'button'
            ? 'Listening · Press Stop to finish'
            : draft
              ? '⌘ / Ctrl + Enter to save · Esc to cancel'
              : active?.span && !active.sentence
                ? 'Selection pinned · Esc to release'
                : speech.ready && clickTalk
                  ? 'Click to talk or hold Space · Shift + Space for the paragraph'
                  : 'Hold Space to talk · N to type · Shift + Space for the paragraph';
    if (inline && !ui.explain.hidden) ui.hint.textContent = 'E · ' + ui.explain.title;
    page?.send({
      type: 'state',
      locked: locked(),
      voice: speech.ready,
      moving: false,
      clickTalk: speech.ready && clickTalk,
      clickLive: mode === 'click',
    });
  }
  function renderCards() {
    ui.manual.hidden = true;
    ui.list.replaceChildren();
    for (const note of [...doc.notes].reverse()) {
      const card = document.createElement('article'),
        row = document.createElement('div');
      row.className = 'row';
      function action(name: string, fn: () => void) {
        const button = document.createElement('button');
        button.textContent = name;
        button.onclick = () => (locked() ? say('Finish the current comment first.') : fn());
        row.appendChild(button);
        return button;
      }
      const jump = () => page?.send({ type: 'jump', target: note.target });
      action(label(note.target), jump).title = 'Go to passage';
      action('Edit', () => {
        jump();
        draft = note.target;
        editing = note.id;
        ui.note.value = note.text;
        render();
        ui.note.focus();
      });
      action('Delete', () => {
        removeNote(doc, note.id);
        changed();
      });
      const quote = document.createElement('q'),
        text = document.createElement('p');
      quote.textContent = note.target.quote;
      text.textContent = note.text;
      card.append(row, quote);
      if (note.reaction && isReactionKey(note.reaction)) {
        const tag = document.createElement('strong');
        tag.textContent = reactions[note.reaction].label;
        card.appendChild(tag);
      }
      card.appendChild(text);
      ui.list.appendChild(card);
    }
    page?.send({ type: 'notes', notes: doc.notes.map(({ id, target }) => ({ id, target })) });
  }
  function changed() {
    renderCards();
    ui.list.scrollTop = 0;
    render();
    options.onChange?.(snapshot());
  }
  function reset() {
    mode = 'idle';
    draft = null;
    editing = undefined;
    ui.note.value = '';
    ui.note.blur();
  }
  function save(text: string, key?: ReactionKey) {
    const at = anchor();
    if (!at || !text.trim() || mode !== 'idle') return;
    const reaction = editing ? doc.notes.find((note) => note.id === editing)?.reaction : key;
    upsertNote(doc, {
      id: editing ?? crypto.randomUUID(),
      target: at,
      text: text.trim(),
      ...(reaction ? { reaction } : {}),
    });
    reset();
    say();
    changed();
  }
  function react(key: ReactionKey) {
    if (locked() || paused || !target) return;
    save(reactions[key].text, key);
  }
  function explain() {
    if (locked() || paused || !target) return;
    const passage = inline ?? target;
    closeExplanation = openExplanation(passage, {
      guide: passage.guide,
      host: ui.shadow,
      onClose() {
        closeExplanation = undefined;
        render();
      },
    });
    render();
  }
  function cancel() {
    speech.cancel();
    reset();
    say();
    page?.send({ type: 'release' });
    render();
  }
  function disconnect() {
    setup++;
    speech.release();
    mode = 'idle';
    ui.config.hidden = true;
    if (!ui.note.value.trim() && !editing) draft = null;
  }
  async function settings() {
    if (!ui.config.hidden) {
      setup++;
      ui.config.hidden = true;
      render();
      return;
    }
    if (!speech.supported) {
      say('Speech is unavailable. Use N to type or try desktop Chrome on HTTPS.', true);
      return;
    }
    const token = ++setup;
    ui.config.hidden = false;
    ui.connect.disabled = true;
    ui.local.disabled = true;
    ui.local.checked = ui.browser.checked = false;
    ui.check.checked = check;
    ui.clickTalk.checked = clickTalk;
    ui.language.textContent = 'Checking US English…';
    say();
    render();
    const availability = await speech.localStatus();
    if (token !== setup) return;
    const possible = availability === 'available' || availability === 'downloadable';
    ui.local.disabled = !possible;
    ui.local.checked = possible;
    ui.browser.checked = !possible;
    ui.language.textContent =
      availability === 'available'
        ? 'English is ready. Audio stays on this device.'
        : availability === 'downloadable'
          ? 'Install the English speech pack to keep audio on this device.'
          : 'On-device English unavailable.';
    const engine = () => {
      ui.connect.textContent =
        ui.local.checked && availability === 'downloadable' ? 'Install and enable' : 'Enable voice';
    };
    ui.local.onchange = ui.browser.onchange = engine;
    engine();
    ui.connect.disabled = false;
    ui.connect.onclick = async () => {
      if (ui.connect.disabled) return;
      ui.connect.disabled = true;
      const local = ui.local.checked;
      try {
        if (local && availability === 'downloadable') await speech.installLocal();
        if (token !== setup) return;
        await speech.connect(local ? 'local' : 'browser');
        if (token !== setup) return;
        check = ui.check.checked;
        clickTalk = ui.clickTalk.checked;
        ui.config.hidden = true;
        say('Voice ready. Point at a passage and hold Space.');
      } catch (err) {
        if (token === setup) say(err instanceof Error ? err.message : 'Could not enable voice.', true);
      } finally {
        if (token === setup) {
          ui.connect.disabled = false;
          render();
        }
      }
    };
  }
  function talk(owner: 'click' | 'space' | 'button') {
    const at = anchor();
    if (!at || mode !== 'idle' || !ui.config.hidden || paused || closeExplanation) return;
    if (!speech.ready) {
      void settings();
      return;
    }
    draft = at;
    mode = owner;
    say();
    render();
    const before = ui.note.value.trim();
    speech.start(
      (text, final, error) => {
        if (disposed || mode === 'idle') return;
        ui.note.value = [before, text].filter(Boolean).join(' ');
        if (!final) return;
        mode = 'idle';
        if (!error && !check && text.trim()) {
          save(ui.note.value);
          return;
        }
        if (error) say(error, true);
        if (!ui.note.value.trim() && !editing) draft = null;
        render();
        if (draft) ui.note.focus();
      },
      speech.mode === 'local' ? hints(at, options.terms?.join(',') || '') : []
    );
  }
  function finish(immediate = false) {
    if (mode === 'idle' || (mode === 'finishing' && !immediate)) return;
    mode = 'finishing';
    render();
    speech.finish(immediate ? 0 : 300);
  }
  function receive(msg: PageMessage) {
    if (disposed || paused) return;
    switch (msg.type) {
      case 'points':
        pointsRevision = msg.revision;
        points.update(msg.points, msg.current);
        break;
      case 'hello': {
        points.reset();
        const url = new URL(msg.url);
        if (!/^#(?:!|\/)/.test(url.hash)) url.hash = '';
        if (route && route !== url.href) {
          closeExplanation?.();
          disconnect();
          reset();
          target = null;
          inline = undefined;
          say();
        }
        if (!documents.has(url.href))
          documents.set(url.href, {
            title: options.title ?? msg.title,
            url: url.protocol === 'file:' ? 'file:///' : link(msg.url),
            notes: documents.size === 0 ? structuredClone([...(options.initialNotes ?? [])]) : [],
          });
        route = url.href;
        doc = documents.get(route)!;
        if (page) {
          renderCards();
          render();
        }
        break;
      }
      case 'passageChanged':
        if (closeExplanation) {
          closeExplanation();
          say('The passage changed. Press E again for an updated explanation.');
        }
        break;
      case 'target':
        target = msg.target;
        inline = msg.inline;
        render();
        break;
      case 'key':
        if (closeExplanation) {
          if (msg.key === 'escape') closeExplanation();
          return;
        }
        if (!locked() && msg.target) target = msg.target;
        if (msg.key === 'escape') {
          cancel();
          return;
        }
        if (msg.key === 'spaceUp') {
          if (mode === 'space' || (msg.immediate && mode === 'finishing')) finish(msg.immediate);
          return;
        }
        if (locked() || !target) return;
        if (msg.key === 'spaceDown') talk('space');
        else if (msg.key === 'n') {
          draft = target;
          render();
          ui.note.focus();
        } else if (msg.key === 'm') say('Move is available in the Chrome extension.');
        else if (msg.key === 'e') explain();
        else if (isReactionKey(msg.key)) react(msg.key);
        break;
      case 'startClick':
        if (!locked() && clickTalk && speech.ready) {
          target = msg.target;
          talk('click');
        }
        break;
      case 'stopClick':
        if (mode === 'click') finish(msg.immediate);
        break;
      case 'missing':
        say('The passage changed. The original quote is still in the card.');
        break;
    }
  }
  function connect() {
    page = attachPage(receive, root, () => {
      if (!paused) destroy();
    });
    renderCards();
    render();
  }
  function pause() {
    if (paused || disposed) return;
    paused = true;
    points.reset();
    closeExplanation?.();
    disconnect();
    say();
    page?.destroy();
    page = undefined;
    target = null;
    inline = undefined;
    render();
  }
  function resume() {
    if (!paused || disposed) return;
    paused = false;
    connect();
  }
  function destroy() {
    if (disposed) return;
    disposed = true;
    closeExplanation?.();
    clearTimeout(notice);
    life.abort();
    disconnect();
    page?.destroy();
    page = undefined;
    ui.host.remove();
    documents.clear();
    if (current?.handle === actions) current = undefined;
  }
  ui.note.onfocus = () => {
    if (!draft && target) {
      draft = target;
      render();
    }
  };
  ui.note.oninput = () => {
    if (!draft) draft = target;
    render();
  };
  ui.note.onblur = () => {
    if (!editing && !ui.note.value && mode === 'idle' && draft) {
      window.setTimeout(() => {
        if (
          !disposed &&
          ui.shadow.activeElement !== ui.note &&
          !editing &&
          !ui.note.value &&
          mode === 'idle'
        ) {
          draft = null;
          render();
        }
      }, 130);
    }
  };
  ui.shadow.addEventListener('keydown', (event) => {
    if (!(event instanceof KeyboardEvent) || closeExplanation || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!ui.config.hidden) ui.dismiss.click();
      else cancel();
    } else if (event.target === ui.note && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save(ui.note.value);
    }
  });
  ui.shadow.addEventListener('click', (event) => {
    if (event.target instanceof HTMLButtonElement) event.target.blur();
  });
  ui.save.onclick = () => save(ui.note.value);
  ui.explain.onclick = explain;
  ui.cancel.onclick = cancel;
  ui.pause.onclick = () => (paused ? resume() : pause());
  ui.voice.onclick = () => {
    if (speech.ready) {
      disconnect();
      say('Voice disconnected.');
      render();
    } else if (ui.config.hidden) void settings();
    else ui.dismiss.click();
  };
  ui.dismiss.onclick = () => {
    disconnect();
    say();
    render();
  };
  ui.dictate.onclick = () => (mode === 'idle' ? talk('button') : finish());
  speech.onDisconnect = () => {
    disconnect();
    render();
    say('The microphone disconnected.', true);
  };
  ui.download.onclick = () => {
    const a = document.createElement('a');
    const href = URL.createObjectURL(new Blob([format(doc)], { type: 'text/markdown;charset=utf-8' }));
    a.href = href;
    a.download = 'SpotCheck-review.md';
    ui.shadow.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 15000);
  };
  ui.copy.onclick = async () => {
    const feedback = format(doc);
    try {
      await navigator.clipboard.writeText(feedback);
      if (!disposed) say('Copied. Paste into your agent.');
    } catch {
      if (disposed) return;
      ui.manual.value = feedback;
      ui.manual.hidden = false;
      ui.manual.focus();
      ui.manual.select();
      say('Press ⌘C or Ctrl+C to copy the selected review.');
    }
  };
  window.addEventListener('blur', () => finish(true), { signal: life.signal });
  window.addEventListener('pagehide', destroy, { signal: life.signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        disconnect();
        render();
      }
    },
    { signal: life.signal }
  );
  current = { root, handle: actions };
  try {
    connect();
  } catch (e) {
    destroy();
    throw e;
  }
  return actions;
}
