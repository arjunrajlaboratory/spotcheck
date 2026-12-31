import { mountKeyPoints } from '../../../packages/web/src/key-points-panel.js';
import * as R from '@arjunrajlaboratory/spotcheck-core';
import type {
  SpotCheckTarget,
  SpotCheckNote,
  SpotCheckDocument,
} from '@arjunrajlaboratory/spotcheck-core';
import {
  SpeechController,
  type SpotCheckVoiceMode,
  type SpotCheckVoiceStatus,
} from '@arjunrajlaboratory/spotcheck-voice';
import type { CommandKey, InlineGuide, PageMessage, PanelMessage } from '@arjunrajlaboratory/spotcheck/page';
import { explainLabel, openExplanation } from '../../../packages/web/src/explain.js';
import { MoonshineController } from './moonshine';
type Engine = SpotCheckVoiceMode | 'moonshine';
interface SpotCheckPrefs {
  engine: Engine | '';
  vocab: string;
  check: boolean;
  clickTalk?: boolean;
}
(() => {
  type DialogId = 'settings' | 'tools' | 'confirm' | 'preview';
  type ButtonId =
    | 'voice'
    | 'more'
    | 'pause'
    | 'all'
    | 'release'
    | 'explain'
    | 'prev'
    | 'next'
    | 'mic'
    | 'cancel'
    | 'save'
    | 'copy'
    | 'include'
    | 'connect'
    | 'permission'
    | 'preferences'
    | 'download'
    | 'clear'
    | 'finishCopy'
    | 'remove';
  type PanelElements = Record<DialogId, HTMLDialogElement> &
    Record<ButtonId, HTMLButtonElement> &
    Record<'local' | 'browser' | 'moonshine' | 'check' | 'clickTalk', HTMLInputElement> &
    Record<'level', HTMLMeterElement> &
    Record<'note' | 'vocab' | 'payload', HTMLTextAreaElement> &
    Record<
      | 'pageTitle'
      | 'source'
      | 'info'
      | 'heading'
      | 'count'
      | 'scroll'
      | 'empty'
      | 'intro'
      | 'instructions'
      | 'tips'
      | 'composer'
      | 'target'
      | 'quote'
      | 'writing'
      | 'micText'
      | 'quick'
      | 'hint'
      | 'capture'
      | 'elapsed'
      | 'localState'
      | 'terms'
      | 'voiceError'
      | 'scope'
      | 'copyStatus'
      | 'toast',
      HTMLElement
    >;
  function $<K extends keyof PanelElements>(id: K): PanelElements[K] {
    const element = document.getElementById(id);
    if (!element) throw Error('Missing SpotCheck panel element ' + id);
    return element as PanelElements[K];
  }

  interface ActiveRequest {
    tabId: number;
    serial: string;
  }
  interface SavedReview {
    notes: SpotCheckNote[];
    pending: { target: SpotCheckTarget; text: string; editing: string | null } | null;
  }
  interface StartupState {
    [key: `open:${number}`]: ActiveRequest | undefined;
    spotCheckVoice?: SpotCheckPrefs;
    glanceVoice?: SpotCheckPrefs; // Read settings from a pre-1.3 session if present.
  }
  type VoiceOwner = 'panel' | 'page' | 'click' | '';
  const chromeSpeech = new SpeechController();
  const moonshine = new MoonshineController();
  let speech: SpeechController | MoonshineController = chromeSpeech;
  const input = $('note'),
    session = chrome.storage.session;
  for (const [key, action] of Object.entries(R.reactions)) {
    const control = document.createElement('button');
    control.dataset.key = key;
    control.setAttribute('aria-keyshortcuts', key.toUpperCase());
    control.title = action.text;
    const badge = document.createElement('kbd');
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = key.toUpperCase();
    control.append(badge, action.label);
    $('quick').append(control);
  }
  const quickButtons = $('quick').querySelectorAll('button');
  let win: number | undefined,
    request: ActiveRequest | null = null;
  let activeTab: number | null = null,
    port: chrome.runtime.Port | null = null;
  let attachId = 0,
    routeId = 0,
    attached = false,
    paused = false;
  let review: SpotCheckDocument = { title: '', notes: [] },
    storeKey = '';
  let target: SpotCheckTarget | null = null,
    inline: InlineGuide | undefined,
    draft: SpotCheckTarget | null = null;
  let editing: string | null = null,
    moving: string | null = null,
    focusId: string | null = null;
  let mode: 'idle' | 'live' | 'waiting' = 'idle',
    hold: VoiceOwner = '',
    before = '',
    voiceRequest = '';
  let options: SpotCheckPrefs = { engine: '', vocab: '', check: false };
  let list = false,
    tops: Record<string, number> = {},
    height = 0,
    raf = 0,
    reveal = '',
    noticeTimer = 0,
    guard = 0,
    opening = false;
  let downloadState: SpotCheckVoiceStatus | 'checking' = 'checking';
  const rows = new Map<string, HTMLElement>();
  let closeExplanation: (() => void) | undefined;
  let readingLive = false;
  let pointsRevision = 0;
  const points = mountKeyPoints($('composer'), (index) =>
    send({ type: 'point', index, revision: pointsRevision })
  );
  const hasDialog = () => !!closeExplanation || !!document.querySelector('dialog[open]');
  const busy = () => !!(draft || editing || mode !== 'idle');
  const anchor = () => draft || target;
  function toast(message: string, delay = 3400) {
    clearTimeout(noticeTimer);
    $('toast').textContent = message;
    $('toast').hidden = false;
    noticeTimer = setTimeout(() => ($('toast').hidden = true), delay);
  }
  function info(message = '') {
    $('info').textContent = message;
    $('info').hidden = !message;
  }
  function send(message: PanelMessage) {
    if (!port) return;
    try {
      port.postMessage(message);
    } catch {
      detach('The page changed. Click SpotCheck again to reconnect.');
    }
  }
  function state() {
    send({
      type: 'state',
      locked: busy() || hasDialog() || !attached,
      voice: speech.ready,
      moving: !!moving,
      clickTalk: speech.ready && !!options.clickTalk,
      clickLive: mode === 'live' && hold === 'click',
    });
  }
  function show(id: DialogId) {
    $('toast').hidden = true;
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
    $(id).showModal();
    state();
  }
  function persist() {
    if (!storeKey) return;
    const body = input.value.trim();
    const pending = body && draft ? { target: draft, text: input.value, editing } : null;
    const write =
      review.notes.length || pending
        ? session.set({ [storeKey]: { notes: review.notes, pending } })
        : session.remove(storeKey);
    write.catch(() =>
      info('Chrome could not keep this review in memory. Copy or export it before leaving.')
    );
  }
  function syncNotes() {
    if (attached)
      send({ type: 'notes', notes: review.notes.map(({ id, target }) => ({ id, target })) });
  }
  function reset() {
    draft = null;
    editing = moving = null;
    before = hold = '';
    input.value = '';
    input.blur();
    mode = 'idle';
  }
  function commit(text: string, to = anchor(), reaction?: R.ReactionKey) {
    if (!text.trim() || !to || !attached || moving || mode !== 'idle') return;
    const old = review.notes.find((n) => n.id === editing);
    const n: SpotCheckNote = old || { id: crypto.randomUUID(), target: to, text: '' };
    n.text = text.trim();
    if (reaction) n.reaction = reaction;
    R.upsertNote(review, n);
    reveal = n.id;
    reset();
    persist();
    renderCards();
    syncNotes();
    render();
  }
  function cancel(release = true) {
    speech.cancel();
    reset();
    if (release) send({ type: 'release' });
    persist();
    render();
  }
  function saveDraft() {
    if (!input.value.trim() || !anchor()) return;
    commit(input.value);
  }
  function edit(n: SpotCheckNote) {
    if (busy() || moving) return toast('Save or cancel the current comment first.');
    editing = n.id;
    draft = n.target;
    input.value = n.text;
    focusId = n.id;
    if (attached) send({ type: 'jump', target: n.target });
    render();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function move(n: SpotCheckNote | undefined) {
    if (!n || busy() || moving) return toast('Save or cancel the current comment first.');
    moving = n.id;
    focusId = n.id;
    render();
  }
  function relocate(to: SpotCheckTarget) {
    const n = review.notes.find((n) => n.id === moving);
    if (!n || !to) return;
    n.target = target = to;
    reveal = n.id;
    moving = null;
    persist();
    renderCards();
    syncNotes();
    render();
    toast('Comment moved.');
  }
  function remove(n: SpotCheckNote) {
    if (busy() || moving) return toast('Save or cancel the current comment first.');
    R.removeNote(review, n.id);
    focusId = null;
    persist();
    renderCards();
    syncNotes();
    render();
  }
  function visit(n: SpotCheckNote) {
    if (!attached) return toast('Return to the original tab to visit this passage.');
    if (busy() || moving) return toast('Save or cancel the current comment first.');
    focusId = reveal = n.id;
    send({ type: 'jump', target: n.target });
    schedule();
  }
  function element<K extends keyof HTMLElementTagNameMap>(
    parent: HTMLElement,
    tag: K,
    cls: string,
    text?: string
  ) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(parent: HTMLElement, text: string, fn: () => void, style: string) {
    const b = element(parent, 'button', style, text);
    b.onclick = fn;
    return b;
  }
  function renderCards() {
    const sc = $('scroll');
    sc.replaceChildren();
    rows.clear();
    for (const n of [...review.notes].reverse()) {
      const card = element(sc, 'article', 'item' + (n.target.span ? ' specific' : ''));
      if (R.isReactionKey(n.reaction)) card.dataset.reaction = n.reaction;
      rows.set(n.id, card);
      const row = element(card, 'div', 'row');
      button(row, R.label(n.target), () => visit(n), 'link').title = 'Go to ' + R.label(n.target);
      element(row, 'span', 'fill');
      const tools = element(row, 'div', 'tools');
      if (attached) {
        button(tools, 'Edit', () => edit(n), 'tool');
        button(tools, 'Move', () => move(n), 'tool');
        button(tools, 'Delete', () => remove(n), 'tool');
      }
      element(card, 'blockquote', '', n.target.quote);
      element(card, 'p', '', n.text);
      if (n.reaction === 'f' && attached) {
        button(
          card,
          'Investigate',
          () =>
            explain(
              n.target,
              'What, if anything, might be wrong here? Check the reasoning and the evidence. Please leave the text unchanged.' +
                (n.text === R.reactions.f.text ? '' : ' My concern is ' + n.text)
            ),
          'link investigate'
        );
      }
      card.onclick = (e) => {
        if (
          e.target instanceof Element &&
          !e.target.closest('button') &&
          window.getSelection()?.isCollapsed !== false
        )
          visit(n);
      };
    }
    $('count').textContent = String(review.notes.length);
    if (!review.notes.length) list = false;
    schedule();
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(layout);
  }
  function layout() {
    raf = 0;
    const sc = $('scroll'),
      all = list || !attached || innerHeight < 535;
    $('all').textContent = all ? 'In margin' : 'Show all';
    $('all').hidden = !rows.size || !attached || innerHeight < 535;
    sc.classList.toggle('margin', !all);
    const visible: { row: HTMLElement; top: number; height: number }[] = [];
    for (const n of review.notes) {
      const row = rows.get(n.id);
      if (!row) continue;
      row.hidden = !all && !Number.isFinite(tops[n.id]);
      const t = anchor(),
        here =
          t &&
          t.path === n.target.path &&
          (!t.span || (t.quote === n.target.quote && t.span.start === n.target.span?.start));
      row.classList.toggle('active', !!(focusId ? focusId === n.id : here));
      row.classList.toggle('expanded', n.id === focusId);
      if (all) row.style.removeProperty('top');
      else if (!row.hidden)
        visible.push({
          row,
          height: 0,
          top:
            tops[n.id] * (height ? innerHeight / height : 1) -
            sc.offsetTop -
            ($('heading').closest('main')?.offsetTop ?? 0),
        });
    }
    if (!all) {
      for (const c of visible) c.height = c.row.offsetHeight;
      for (const c of R.positions(visible, sc.clientHeight)) c.row.style.top = c.y + 'px';
    }
    const card = rows.get(reveal);
    if (card && !card.hidden) {
      if (card.offsetTop < sc.scrollTop || card.offsetHeight > sc.clientHeight)
        sc.scrollTop = Math.max(0, card.offsetTop - 4);
      else if (card.offsetTop + card.offsetHeight > sc.scrollTop + sc.clientHeight)
        sc.scrollTop = card.offsetTop + card.offsetHeight - sc.clientHeight + 6;
      reveal = '';
    }
    $('empty').hidden = !!(all ? rows.size : visible.length);
    $('tips').hidden = !attached || !!rows.size;
    $('intro').textContent = !attached
      ? paused
        ? 'Review paused'
        : 'Choose a page'
      : rows.size
        ? 'No comments here'
        : 'Point to a passage';
    $('instructions').textContent = !attached
      ? 'Click SpotCheck in the toolbar on a normal webpage to turn on review.'
      : rows.size
        ? 'Scroll to a marked passage or choose Show all.'
        : 'Point at a sentence or figure. The outline shows the paragraph. Drag to select your own words.';
  }
  function render() {
    const t = anchor(),
      writing = busy(),
      speaking = mode !== 'idle',
      finishing = mode === 'waiting';
    $('composer').hidden = !attached;
    points.setDisabled(!attached || writing || !!moving || hasDialog());
    $('pageTitle').textContent = review.title || 'Waiting for a page';
    $('pageTitle').title = review.url ? R.link(review.url) : '';
    $('pause').hidden = !attached && !paused;
    $('pause').textContent = paused ? 'Resume' : 'Pause';
    $('voice').disabled = !attached || opening;
    $('voice').textContent = opening
      ? 'Connecting…'
      : speaking
        ? finishing
          ? 'Finishing…'
          : 'Mic live'
        : speech.ready
          ? 'Voice ready'
          : 'Enable voice';
    $('voice').classList.toggle('red', speaking && !!speech.input?.enabled);
    $('voice').title = speech.ready ? 'Disconnect microphone' : 'Set up push-to-talk';
    $('more').disabled = speaking;
    $('preferences').disabled = !attached;
    $('copy').disabled = $('download').disabled = !review.notes.length || speaking;
    $('include').disabled = !review.notes.length || !attached || speaking;
    $('clear').disabled = !attached || (!review.notes.length && !draft);
    $('target').textContent = moving ? 'Choose a new passage' : t ? R.label(t) : 'Point to a passage';
    $('quote').textContent = t ? t.quote : 'Hover over text or a figure on the page.';
    $('quote').title = t?.quote || '';
    $('release').hidden = !t?.span || !!t.sentence || writing || !!moving;
    $('prev').disabled = $('next').disabled = writing || !!moving;
    input.disabled = !t || !!moving;
    input.readOnly = speaking;
    $('writing').classList.toggle('open', writing || !!moving);
    $('cancel').hidden = !(writing || moving);
    $('save').hidden = !writing || speaking;
    $('save').textContent = editing ? 'Update' : 'Save';
    $('save').disabled = !input.value.trim();
    $('mic').disabled = finishing || !t || !!moving;
    $('micText').textContent = finishing ? 'Finishing…' : speaking ? 'Stop' : 'Dictate';
    $('mic').setAttribute('aria-label', $('micText').textContent);
    $('mic').classList.toggle('red', speaking && !finishing);
    $('quick').hidden = writing || !!moving;
    $('explain').hidden = writing || !!moving;
    $('explain').disabled = !t;
    $('explain').title = inline ? explainLabel(inline.quote) : 'Explain without adding a comment';
    for (const b of quickButtons) b.disabled = !t;
    $('hint').classList.toggle('hot', speaking);
    $('capture').hidden = speech !== moonshine || !speaking || !speech.input?.enabled;
    $('hint').textContent = finishing
      ? speech.input?.enabled
        ? 'Catching the last word…'
        : speech === moonshine
          ? 'Transcribing on device…'
          : 'Waiting for final text…'
      : speaking
        ? hold === 'click'
          ? 'Listening · Click again to finish'
          : hold
            ? 'Listening · Release Space to save'
            : 'Listening · Click Stop to finish'
        : moving
          ? 'Click or drag over a new passage. Esc cancels.'
          : writing
            ? '⌘ / Ctrl + Enter to save · Esc to cancel'
            : t?.span && !t.sentence
              ? 'Click the page or press Esc to release.'
              : speech.ready && options.clickTalk
                ? 'Click to talk or hold Space' + (t?.sentence ? ' · ⇧ for paragraph' : '')
                : t?.sentence
                  ? 'Space to talk · Shift + Space for paragraph'
                  : speech.ready
                    ? (speech === moonshine
                        ? 'Moonshine'
                        : speech.mode === 'local'
                          ? 'On device'
                          : 'Chrome') + ' · Hold Space to speak'
                    : '';
    if (inline && !$('explain').hidden) $('hint').textContent = 'E · ' + $('explain').title;
    state();
    schedule();
  }
  $('all').onclick = () => {
    list = !list;
    $('scroll').scrollTop = 0;
    reveal = focusId ?? '';
    schedule();
  };
  $('release').onclick = () => {
    focusId = null;
    send({ type: 'release' });
  };
  $('prev').onclick = () => send({ type: 'step', delta: -1 });
  $('next').onclick = () => send({ type: 'step', delta: 1 });
  $('save').onclick = saveDraft;
  $('cancel').onclick = () => cancel();
  function explain(passage: SpotCheckTarget | InlineGuide | null, question?: string) {
    if (!passage || busy() || hasDialog() || moving || !attached) return;
    // Investigate reads a saved note independently of the current hover.
    readingLive = question === undefined;
    closeExplanation = openExplanation(passage, {
      guide: passage.guide,
      question,
      onClose() {
        closeExplanation = undefined;
        if (attached) render();
      },
    });
    state();
  }
  $('explain').onclick = () => explain(inline ?? target);
  for (const b of quickButtons) {
    const name = b.dataset.key;
    if (R.isReactionKey(name)) b.onclick = () => key(name, 'panel');
  }
  input.onfocus = () => {
    if (!draft && target) {
      draft = target;
      render();
    }
  };
  input.oninput = () => {
    if (!draft) draft = target;
    render();
    persist();
  };
  input.onblur = () => {
    // Keep a clicked control in place through the end of the focus change.
    setTimeout(() => {
      if (document.activeElement !== input && !input.value && !editing && mode === 'idle' && draft) {
        draft = null;
        render();
      }
    }, 100);
  };

  function engineState() {
    const local = $('local').checked;
    const offline = $('moonshine').checked;
    $('terms').hidden = !local;
    $('connect').disabled =
      !(offline ? moonshine.supported : chromeSpeech.supported) ||
      opening ||
      (!offline && downloadState === 'checking') ||
      (local && !['available', 'downloadable'].includes(downloadState));
    $('connect').textContent = opening
      ? offline
        ? 'Preparing Moonshine…'
        : 'Setting up…'
      : local && downloadState === 'downloadable'
        ? 'Install English and enable'
        : speech.ready
          ? 'Save voice settings'
          : 'Enable voice';
  }
  function voiceError(msg: string) {
    $('voiceError').textContent = msg;
    $('voiceError').hidden = !msg;
  }
  async function settings() {
    if (!attached || mode !== 'idle') return;
    $('vocab').value = options.vocab;
    $('check').checked = options.check;
    $('clickTalk').checked = !!options.clickTalk;
    $('permission').hidden = true;
    voiceError('');
    $('moonshine').disabled = !moonshine.supported;
    $('browser').disabled = !chromeSpeech.supported;
    $(options.engine || 'browser').checked = true;
    $('local').disabled = true;
    downloadState = 'checking';
    $('localState').textContent = 'Checking US English…';
    engineState();
    show('settings');
    downloadState = await chromeSpeech.localStatus();
    if (!$('settings').open) return;
    const supported = ['available', 'downloadable'].includes(downloadState);
    $('local').disabled = !supported;
    $('localState').textContent = {
      available: 'US English is ready. Audio stays on this device.',
      downloadable: 'Chrome can install an English speech pack. Audio stays on this device.',
      downloading: 'English is downloading. Reopen settings when it finishes.',
      unavailable: 'Local US English dictation is unavailable on this device.',
    }[downloadState];
    if (supported && !options.engine && !$('moonshine').checked) $('local').checked = true;
    if ($('moonshine').checked && !moonshine.supported)
      voiceError('Moonshine is unavailable. Choose a live option or type your note.');
    else if (!$('moonshine').checked && !chromeSpeech.supported)
      voiceError('Chrome live dictation is unavailable. Choose Moonshine or type your note.');
    else if (!supported && $('local').checked)
      voiceError(
        'Your selected on-device mode is unavailable. Choose Chrome default only if you are comfortable using its speech service.'
      );
    engineState();
  }
  $('local').onchange =
    $('browser').onchange =
    $('moonshine').onchange =
      () => {
        voiceError('');
        $('permission').hidden = true;
        engineState();
      };
  function stopVoice() {
    voiceRequest = '';
    opening = false;
    speech.release();
    clearTimeout(guard);
    mode = 'idle';
    hold = '';
    if (!input.value && !editing) draft = null;
    else persist();
    render();
  }
  async function enable(modeChoice: Engine) {
    if (!attached) return;
    const token = (voiceRequest = crypto.randomUUID());
    opening = true;
    voiceError('');
    engineState();
    render();
    try {
      const next = modeChoice === 'moonshine' ? moonshine : chromeSpeech;
      if (speech !== next) speech.release();
      speech = next;
      if (modeChoice === 'moonshine') await moonshine.connect();
      else await chromeSpeech.connect(modeChoice);
      if (voiceRequest !== token || !attached) return;
      if ($('settings').open) $('settings').close();
      toast(
        options.clickTalk
          ? 'Click a passage to talk. Click again to finish.'
          : 'Voice ready. Point at a passage and hold Space.'
      );
    } catch (error) {
      if (voiceRequest !== token) return;
      const message = error instanceof Error ? error.message : String(error);
      voiceError(message);
      $('permission').hidden =
        modeChoice === 'moonshine' &&
        !(error instanceof DOMException && error.name === 'NotAllowedError');
      if (!$('settings').open) toast(message, 6000);
    } finally {
      if (voiceRequest === token) {
        voiceRequest = '';
        opening = false;
        engineState();
        render();
      }
    }
  }
  async function openMic() {
    const nonce = (voiceRequest = crypto.randomUUID());
    const url = chrome.runtime.getURL('mic.html') + '#' + nonce;
    try {
      await chrome.windows.create({ type: 'popup', url, width: 485, height: 490, focused: true });
      voiceError('Allow SpotCheck to use the microphone in the setup window.');
    } catch {
      voiceError('Chrome could not open microphone setup. Please try again.');
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (
      !voiceRequest ||
      message?.type !== 'voiceGranted' ||
      message.nonce !== voiceRequest ||
      sender.id !== chrome.runtime.id ||
      sender.url?.split('#')[0] !== chrome.runtime.getURL('mic.html')
    )
      return;
    if (!attached || !$('settings').open || !options.engine) return;
    reply({ ok: true });
    enable(options.engine);
  });
  $('connect').onclick = async () => {
    if (opening) return;
    const engine = $('moonshine').checked ? 'moonshine' : $('local').checked ? 'local' : 'browser';
    opening = true;
    engineState();
    voiceError('');
    try {
      if (engine === 'local' && downloadState === 'downloadable') {
        await chromeSpeech.installLocal();
        downloadState = await chromeSpeech.localStatus();
        if (downloadState !== 'available')
          throw Error('The language pack is still installing. Reopen Voice settings when ready.');
      }
      if (!$('settings').open || !attached) return;
      // Disconnect the previous engine before requesting a new permission.
      // A failed switch must never leave an old live service enabled.
      if (speech.ready && speech.mode !== engine) speech.release();
      options = {
        engine,
        vocab: $('vocab').value.trim(),
        check: $('check').checked,
        clickTalk: $('clickTalk').checked,
      };
      await session.set({ spotCheckVoice: options });
      const state = await navigator.permissions
        ?.query({ name: 'microphone' })
        .then((r) => r.state)
        .catch(() => null);
      if (!$('settings').open || !attached) return;
      if (state === 'granted') await enable(engine);
      else await openMic();
    } catch (error) {
      voiceError(error instanceof Error ? error.message : String(error));
    } finally {
      opening = false;
      engineState();
      render();
    }
  };
  $('permission').onclick = openMic;
  $('voice').onclick = () => {
    if (speech.ready) {
      stopVoice();
      toast('Microphone disconnected.');
    } else settings();
  };
  $('preferences').onclick = settings;
  chromeSpeech.onDisconnect = moonshine.onDisconnect = () => {
    stopVoice();
    toast('Voice disconnected. Enable voice again to reconnect.');
  };
  moonshine.onProcessing = () => {
    mode = 'waiting';
    hold = '';
    render();
  };
  moonshine.onLevel = (rms, seconds) => {
    $('level').value = Math.max($('level').value * 0.85, Math.min(1, Math.sqrt(rms * 3.5)));
    const time = '0:' + String(Math.floor(seconds)).padStart(2, '0') + ' / 0:28';
    if ($('elapsed').textContent !== time) $('elapsed').textContent = time;
  };
  function talk(owner: VoiceOwner) {
    if (!attached || hasDialog() || moving) return;
    if (mode === 'waiting') return toast('Still finishing the last comment. Wait for Voice ready.');
    if (mode === 'live') return;
    const current = anchor();
    if (!current) return toast('Point to a passage first.');
    if (!speech.ready) return settings();
    before = input.value.trim();
    draft = current;
    mode = 'live';
    hold = owner;
    $('level').value = 0;
    $('elapsed').textContent = '0:00 / 0:28';
    $('toast').hidden = true;
    const terms = speech.mode === 'local' ? R.hints(draft, options.vocab) : [];
    speech.start((text, final, error) => {
      if (mode === 'idle') return;
      input.value = [before, text].filter(Boolean).join(' ');
      input.scrollTop = input.scrollHeight;
      if (!final) return;
      clearTimeout(guard);
      mode = 'idle';
      hold = '';
      if (error || options.check || !text) {
        if (!input.value && !editing) draft = null;
        persist();
        render();
        if (error) toast(error, 5500);
        if (input.value && options.check && !error) input.focus();
      } else commit(input.value);
    }, terms);
    render();
  }
  function finish(immediate = false) {
    if (mode === 'idle' || (mode === 'waiting' && !immediate)) return;
    mode = 'waiting';
    hold = '';
    speech.finish(immediate ? 0 : 300);
    render();
    clearTimeout(guard);
    if (!immediate) guard = setTimeout(render, 315);
  }
  $('mic').onclick = () => (mode === 'live' ? finish() : talk(''));
  function key(keyName: CommandKey, owner: 'panel' | 'page', immediate = false) {
    if (keyName === 'spaceUp') {
      if (hold === owner || (immediate && mode === 'waiting')) finish(immediate);
      return;
    }
    if (closeExplanation && keyName === 'escape') return closeExplanation();
    if (hasDialog() || !attached) return;
    if (keyName === 'escape') {
      cancel();
      return;
    }
    if (keyName === 'spaceDown') {
      if (mode === 'waiting' || !busy()) talk(owner);
      return;
    }
    if (busy() || moving) return;
    if (keyName === 'm' && review.notes.length) move(review.notes.at(-1));
    if (!target) return;
    if (keyName === 'n') {
      window.focus();
      input.focus();
    }
    if (keyName === 'e') explain(inline ?? target);
    if (R.isReactionKey(keyName)) commit(R.reactions[keyName].text, target, keyName);
  }
  let paragraphKey = false;
  function endParagraphKey(immediate = false) {
    if (!paragraphKey) return;
    paragraphKey = false;
    send({ type: 'paragraphKey', down: false, immediate });
  }
  document.addEventListener('keydown', (e) => {
    if (hasDialog() || !attached || e.isComposing || e.defaultPrevented) return;
    if (e.target === input && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      saveDraft();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
      return;
    }
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      (e.shiftKey && e.key !== ' ' && e.key !== 'Shift') ||
      (e.target instanceof Element && e.target.closest('input,textarea,select,button'))
    )
      return;
    if (e.key === 'Shift') {
      if (!e.repeat) send({ type: 'scope', wide: true });
      return;
    }
    if (e.shiftKey && e.key === ' ') {
      e.preventDefault();
      if (!e.repeat && !busy() && !moving) {
        paragraphKey = true;
        send({ type: 'paragraphKey', down: true });
      }
      return;
    }
    const k = e.key.toLowerCase();
    if (k !== ' ' && k !== 'e' && !R.isReactionKey(k) && k !== 'm' && k !== 'n') return;
    e.preventDefault();
    if (!e.repeat) key(k === ' ' ? 'spaceDown' : k, 'panel');
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') send({ type: 'scope', wide: false });
    if (e.key === ' ' || e.code === 'Space') {
      endParagraphKey();
      key('spaceUp', 'panel');
    }
  });
  window.addEventListener('blur', () => {
    endParagraphKey(true);
    send({ type: 'scope', wide: false });
    if (hold === 'panel' || (mode === 'live' && hold === '') || mode === 'waiting') finish(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopVoice();
  });
  document.addEventListener('click', (e) => {
    if (e.detail > 0 && e.target instanceof Element) e.target.closest('button')?.blur();
  });

  function preview(scope: string, value: string, prompt: string) {
    $('scope').textContent = scope;
    $('payload').value = value;
    $('copyStatus').textContent = prompt;
    $('finishCopy').disabled = !value;
    show('preview');
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      if ($('preview').open) $('preview').close();
      toast('Copied. Paste into your agent.');
    } catch {
      if (!$('preview').open) preview('Copy review', value, '');
      $('copyStatus').textContent =
        'Chrome blocked direct copying. Press ⌘C or Ctrl+C to copy the selected text.';
      $('payload').focus();
      $('payload').select();
    }
  }
  $('copy').onclick = () => copy(R.format(review));
  $('include').onclick = () => {
    preview('Finding the response or article at your pointer…', '', '');
    send({ type: 'readText' });
  };
  $('finishCopy').onclick = () => copy($('payload').value);
  $('download').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([R.format(review)], { type: 'text/markdown;charset=utf-8' }));
    a.download = 'SpotCheck-review.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    $('tools').close();
  };
  $('more').onclick = () => show('tools');
  $('clear').onclick = () => show('confirm');
  $('remove').onclick = () => {
    review.notes = [];
    reset();
    persist();
    syncNotes();
    renderCards();
    $('confirm').close();
    render();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-close]'))
    b.onclick = () => b.closest('dialog')?.close();
  for (const d of document.querySelectorAll('dialog'))
    d.onclose = () => {
      if (d === $('settings') && voiceRequest && !speech.ready) {
        voiceRequest = '';
        speech.release();
        opening = false;
      }
      if (d === $('preview')) $('payload').value = '';
      render();
    };

  function endReview() {
    paragraphKey = false;
    attached = false;
    points.reset();
    closeExplanation?.();
    routeId++;
    if (storeKey && draft) persist();
    storeKey = '';
    speech.release();
    voiceRequest = '';
    opening = false;
    clearTimeout(guard);
    reset();
    target = focusId = null;
    inline = undefined;
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  }
  function detach(reason = '') {
    attachId++;
    const old = port;
    port = null;
    if (old) old.disconnect();
    endReview();
    renderCards();
    info(reason);
    render();
  }
  async function loadReview(msg: Extract<PageMessage, { type: 'hello' }>) {
    if (activeTab === null) return;
    endReview();
    const generation = routeId;
    info();
    list = false;
    tops = {};
    reveal = '';
    $('scroll').scrollTop = 0;
    review = { title: msg.title || R.link(msg.url), url: msg.url, notes: [] };
    renderCards();
    render();
    const id = await R.key(activeTab, msg.url);
    const stored = (await session.get<Record<string, SavedReview | undefined>>(id))[id];
    if (generation !== routeId || !port) return;
    storeKey = id;
    attached = true;
    if (stored) {
      review.notes = stored.notes || [];
      if (stored.pending) {
        draft = stored.pending.target;
        input.value = stored.pending.text;
        editing = stored.pending.editing;
        send({ type: 'jump', target: draft });
      }
    }
    renderCards();
    syncNotes();
    render();
  }
  function receive(msg: PageMessage) {
    switch (msg.type) {
      case 'hello':
        loadReview(msg).catch(() => detach('Could not load the session. Click SpotCheck to retry.'));
        break;
      case 'points':
        pointsRevision = msg.revision;
        points.update(msg.points, msg.current);
        break;
      case 'passageChanged':
        if (readingLive && closeExplanation) {
          closeExplanation();
          toast('The passage changed. Press E again for an updated explanation.');
        }
        break;
      case 'target':
        target = msg.target;
        inline = msg.inline;
        if (focusId) {
          const hit = review.notes.find((n) => n.id === focusId);
          if (
            hit?.target.path !== target?.path ||
            hit?.target.quote !== target?.quote ||
            hit?.target.span?.start !== target?.span?.start
          )
            focusId = null;
        }
        render();
        break;
      case 'positions':
        tops = msg.tops;
        height = msg.height;
        schedule();
        break;
      case 'startClick':
        if (attached && !hasDialog() && !busy() && !moving && speech.ready && options.clickTalk) {
          target = msg.target;
          talk('click');
        } else state();
        break;
      case 'stopClick':
        if (hold === 'click' || (mode === 'waiting' && msg.immediate)) finish(msg.immediate);
        break;
      case 'key':
        if (!busy() && msg.target) target = msg.target;
        key(msg.key, 'page', !!msg.immediate);
        break;
      case 'move':
        relocate(msg.target);
        break;
      case 'missing':
        toast('The page changed. The original quote is still in the comment.');
        break;
      case 'sourceText':
        if (!$('preview').open) break;
        $('scope').textContent = msg.text
          ? msg.scope + (msg.truncated ? ' · first 100,000 characters' : '')
          : 'No readable text was found. Only comments are included.';
        $('payload').value = R.format(review, msg.text);
        $('copyStatus').textContent =
          'Check the scope and remove private details before copying. This preview is editable.';
        $('finishCopy').disabled = false;
        break;
    }
  }
  async function attach(id: number) {
    if (!id || !win || request?.tabId !== id) return;
    paused = false;
    detach();
    activeTab = id;
    const gen = attachId;
    try {
      const result = await chrome.scripting.executeScript({
        target: { tabId: id, frameIds: [0] },
        files: ['page.js'],
        world: 'ISOLATED',
      });
      if (gen !== attachId) return;
      const documentId = result[0]?.documentId;
      const p = (port = chrome.tabs.connect(id, {
        name: 'spotcheck-review',
        ...(documentId ? { documentId } : { frameId: 0 }),
      }));
      p.onMessage.addListener((msg) => {
        if (port === p) receive(msg);
      });
      p.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (port === p) detach('Page changed. Click SpotCheck to start reviewing again.');
      });
    } catch {
      if (gen === attachId)
        detach(
          'SpotCheck can’t read this tab. Try a regular webpage and click the toolbar icon. For local HTML, enable file access in extension details.'
        );
    }
  }
  let switchToken = 0;
  async function refresh(force = false) {
    const n = ++switchToken;
    if (!win) return;
    const [current] = await chrome.tabs.query({ windowId: win, active: true });
    if (n !== switchToken) return;
    if (!current || current.id === undefined || request?.tabId !== current.id) {
      paused = false;
      detach(
        review.notes.length
          ? 'Your previous review is paused. Click SpotCheck to review the current tab.'
          : ''
      );
      return;
    }
    if (!force && (paused || (port && current.id === activeTab))) return;
    await attach(current.id);
  }
  $('pause').onclick = () => {
    if (paused) {
      paused = false;
      refresh(true);
    } else {
      paused = true;
      detach('Hover and voice are off. Your comments are still available.');
    }
  };
  chrome.tabs.onActivated.addListener(({ windowId }) => {
    if (windowId === win) refresh();
  });
  chrome.tabs.onRemoved?.addListener((id) => {
    if (id !== activeTab) return;
    activeTab = null;
    request = null;
    paused = false;
    storeKey = '';
    review = { title: '', notes: [] };
    detach();
  });
  session.onChanged.addListener((changes) => {
    const value = changes['open:' + win]?.newValue;
    if (
      value &&
      typeof value === 'object' &&
      'tabId' in value &&
      typeof value.tabId === 'number' &&
      'serial' in value &&
      typeof value.serial === 'string'
    ) {
      request = { tabId: value.tabId, serial: value.serial };
      refresh(true);
    }
  });
  window.addEventListener('resize', schedule);
  if (window.ResizeObserver) new ResizeObserver(schedule).observe($('scroll'));
  window.addEventListener('pagehide', () => {
    closeExplanation?.();
    if (storeKey && draft) persist();
    speech.release();
    port?.disconnect();
  });
  async function boot() {
    win = (await chrome.windows.getCurrent()).id;
    if (win === undefined) throw Error('No active Chrome window');
    const data = await session.get<StartupState>([`open:${win}`, 'spotCheckVoice', 'glanceVoice']);
    options = data.spotCheckVoice ?? data.glanceVoice ?? options;
    request = request ?? data[`open:${win}`] ?? null;
    render();
    await refresh();
  }
  boot().catch(() => info('Open SpotCheck from the toolbar on the page you want to review.'));
})();
