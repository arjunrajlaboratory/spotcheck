import type { SpotCheckSpan, SpotCheckTarget, SpotCheckNote } from '@arjunrajlaboratory/spotcheck-core';
import { addedPoint, collectPoints, pointAttributes } from './key-points.js';
import { createSentenceDetector } from './sentences.js';
import { excerpt, isReactionKey } from '@arjunrajlaboratory/spotcheck-core';
import type { CommandKey, InlineGuide, PanelMessage, PageMessage } from './messages.js';
export type { CommandKey, InlineGuide, PanelMessage, PageMessage } from './messages.js';

export interface PageAdapter {
  send(message: PanelMessage): void;
  destroy(): void;
}

/** Shared DOM adapter. The host supplies a local callback or a Chrome port. */
export function attachPage(
  emit: (message: PageMessage) => void,
  scopeRoot: Element = document.body,
  onExit?: () => void
): PageAdapter {
  const life = new AbortController();
  function listen<K extends keyof WindowEventMap>(
    where: EventTarget,
    name: K,
    fn: (event: WindowEventMap[K]) => void
  ) {
    where.addEventListener(name, fn as EventListener, { capture: true, signal: life.signal });
  }
  interface Item {
    el: Element;
    range: Range | null;
    target: SpotCheckTarget;
    id?: string;
    heading?: Element;
  }
  interface Pointer {
    node: EventTarget | null;
    x: number;
    y: number;
  }
  interface Catalog {
    list: Element[];
    headings: Element[];
    numbered: Map<Element, { label: string; heading?: Element }>;
  }
  let host: HTMLElement, shadow: ShadowRoot, layers: HTMLElement, speechFlag: HTMLElement;
  let mutations: MutationObserver, resizes: ResizeObserver;
  let timer = 0,
    poll = 0,
    frame = 0;
  let active: Item | null = null,
    inline: { el: Element; detail: InlineGuide } | undefined,
    pointer: Pointer | null = null;
  let pinned = false,
    visited = false,
    dragging = false,
    wide = false;
  let held = false,
    locked = false,
    dirty = false,
    moving = false,
    pageKey: string | undefined;
  let marks: Item[] = [],
    notes: Pick<SpotCheckNote, 'id' | 'target'>[] = [];
  let index: Catalog | null = null,
    lastPositions = '',
    lastTarget = '';
  let points: ReturnType<typeof collectPoints> = [];
  let focused: Element | null = null;
  let pointsRevision = 0;
  let hasPointMarkup = false;
  let pointBadge: HTMLElement;
  let clickTalk = false,
    clickLive = false,
    pendingClick = 0;
  let press: { x: number; y: number; el: Element } | null = null;
  let clickItem: Item | null = null;
  function dispose() {
    if (life.signal.aborted) return;
    life.abort();
    clearTimeout(pendingClick);

    clearTimeout(timer);
    clearInterval(poll);
    cancelAnimationFrame(frame);
    mutations?.disconnect();
    resizes?.disconnect();
    host?.remove();
    onExit?.();
  }
  function post(message: PageMessage) {
    if (!life.signal.aborted) emit(message);
  }
  const inside = (node: EventTarget | null): node is Node =>
    node instanceof Node && scopeRoot.contains(node);
  const panelEvent = (event: Event) =>
    event
      .composedPath()
      .some((n) => n instanceof Element && n.matches('[data-spotcheck-panel],[data-glance-panel]'));

  const clean = (text?: string | null) => (text || '').replace(/\s+/g, ' ').trim();
  const cut = (text: string, n: number) => {
    if (text.length <= n) return text;
    const end = /[\uD800-\uDBFF]/.test(text[n - 2]) ? n - 2 : n - 1;
    return text.slice(0, end).trim() + '…';
  };
  const guideAttribute = 'data-spotcheck-explanation';
  const guideFor = (el: Element) => cut(el.getAttribute(guideAttribute)?.trim() || '', 2400);
  const controls =
    'a[href],button,input,textarea,select,option,summary,form,audio,video,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="searchbox"],[role="button"],[role="combobox"],[role="slider"],[role="menuitem"],[role="link"],[role="switch"],[role="checkbox"],[role="application"]';
  const ignore =
    'script,style,template,noscript,[hidden],[aria-hidden="true"],[inert],input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[data-spotcheck-ignore],[data-spotcheck-panel],[data-glance-ignore],[data-glance-panel]';
  const sentences = createSentenceDetector(ignore);
  const prose = 'p,[role="paragraph"],li,blockquote,dd,div,section,article,main,aside';
  // Keep targeting and exclusions intact for reports generated before the rename.
  const customBlock = '[data-spotcheck-block],[data-glance-block]';
  const atomic = customBlock + ',figure,table,pre,picture,[role="img"]';
  const semantic =
    atomic +
    ',h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,img,svg,canvas,video,[role="heading"],[role="paragraph"]';
  const fallback = 'div,section,article,main,aside,header,footer,figcaption';
  const names: Record<string, string> = {
    figure: 'Figure',
    table: 'Table',
    pre: 'Code',
    img: 'Image',
    picture: 'Image',
    svg: 'Figure',
    canvas: 'Chart',
    video: 'Video',
    p: 'Paragraph',
    li: 'List item',
    blockquote: 'Quote',
    dt: 'Term',
    dd: 'Definition',
  };
  const heading = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const parent = (node: EventTarget | null) =>
    node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  function inControl(event: Event) {
    return (
      document.designMode === 'on' ||
      event
        .composedPath()
        .some(
          (el) =>
            el instanceof Element &&
            ((el instanceof HTMLElement && el.isContentEditable) || el.matches(controls))
        )
    );
  }
  function block(node: EventTarget | null) {
    const el = parent(node);
    if (!el || !inside(el) || el.closest(ignore)) return null;
    const found =
      el.closest(customBlock) ||
      el.closest('figure,table,pre') ||
      el.closest(atomic) ||
      el.closest(semantic) ||
      el.closest('a[href]');
    if (found && inside(found)) return found;
    // Support sites that render prose in generic containers. Never outline
    // a whole app shell just because the pointer is in its left margin.
    const box = el.closest(fallback);
    if (
      !box ||
      !inside(box) ||
      box === host ||
      box.querySelector(semantic + ',div,article,section,main')
    )
      return null;
    return clean(box.textContent) ? box : null;
  }
  function readable(el: Element) {
    if (!el.isConnected || !inside(el) || el.closest(ignore)) return false;
    for (let p: Element | null = el; p; p = p.parentElement) {
      if (invisible(p)) return false;
    }
    return true;
  }
  function textOf(el?: Element | null) {
    if (!el) return '';
    const range = document.createRange();
    range.selectNodeContents(el);
    return rangeText(range);
  }
  function quoteFor(el: Element) {
    const image = el.querySelector<HTMLImageElement>('img[alt]');
    const description =
      textOf(el.querySelector('figcaption,caption')) ||
      el.getAttribute('alt') ||
      (image && readable(image) && image.alt) ||
      el.getAttribute('aria-label') ||
      textOf(el.querySelector('svg title'));
    const quote = clean(description) || textOf(el);
    return cut(quote || (el.matches(prose) ? '' : el.id || el.localName), 480);
  }
  function path(el: Element | null) {
    const parts = [];
    while (el && el !== document.documentElement) {
      if (el.id && window.CSS && document.getElementById(el.id) === el) {
        parts.unshift('#' + CSS.escape(el.id));
        break;
      }
      let ordinal = 1;
      for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling)
        if (prev.localName === el.localName) ordinal++;
      const tag = window.CSS ? CSS.escape(el.localName) : el.localName;
      parts.unshift(tag + ':nth-of-type(' + ordinal + ')');
      el = el.parentElement;
    }
    return parts.join(' > ');
  }
  function find(selector: string) {
    try {
      const el = document.querySelector(selector);
      return el && el !== host && readable(el) ? el : null;
    } catch {
      return null;
    }
  }
  // No document-wide geometry reads on hover. Only build a semantic index
  // when a label or a keyboard step is needed, and invalidate it on edits.
  function catalog(): Catalog {
    if (index) return index;
    const numbered: Catalog['numbered'] = new Map(),
      counts = new Map<string, number>();
    const list: Element[] = [],
      headings: Element[] = [];
    for (const el of scopeRoot.querySelectorAll(semantic)) {
      if (el.closest(ignore) || el.parentElement?.closest(atomic)) continue;
      const isHeading = el.matches(heading);
      if (isHeading) headings.push(el);
      const kind =
        cut(
          clean(el.getAttribute('data-spotcheck-block') ?? el.getAttribute('data-glance-block')),
          60
        ) || (isHeading ? 'Heading' : names[el.localName] || 'Passage');
      const n = (counts.get(kind) || 0) + 1;
      counts.set(kind, n);
      numbered.set(el, { label: kind + ' ' + n, heading: headings.at(-1) });
      list.push(el);
    }
    if (!list.length)
      for (const el of scopeRoot.querySelectorAll('div,section,article,main')) {
        if (block(el) === el) list.push(el);
      }
    return (index = { list, numbered, headings });
  }
  function describe(el: Element | null, span?: SpotCheckSpan, range: Range | null = null): Item | null {
    if (!el || !readable(el)) return null;
    const { numbered, headings } = catalog(),
      info = numbered.get(el);
    const h = info ? info.heading : headings.findLast((node) => node.compareDocumentPosition(el) & 4);
    const target: SpotCheckTarget = {
      label: info?.label || 'Passage',
      section: cut(textOf(h), 115),
      path: path(el),
      quote: range ? rangeText(range) : quoteFor(el),
    };
    const guide = guideFor(el);
    if (guide && !span?.endPath) target.guide = guide;
    if (span) target.span = span;
    return target.quote ? { el, target, range, heading: h } : null;
  }

  // Store character offsets within start and end blocks, independent of
  // formatting spans. Read text without cloning or changing the live page.
  function rangeText(r: Range) {
    const root = r.commonAncestorContainer;
    // The traversal below skips the common ancestor, including single-node pins.
    const container = parent(root);
    if (!container || !readable(container)) return '';
    if (root.nodeType === 3) return clean(r.toString());
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    const parts = [];
    let lastBlock = null;
    for (let node = it.nextNode(); node; node = it.nextNode()) {
      if (!r.intersectsNode(node)) continue;
      if (node instanceof Element) {
        if (node.localName === 'br') parts.push(' ');
        continue;
      }
      if (!(node instanceof Text)) continue;
      const el = node.parentElement;
      if (!el || el.closest(ignore)) continue;
      let hidden = false;
      for (let p: Element | null = el; p && p !== root; p = p.parentElement) {
        if (invisible(p)) {
          hidden = true;
          break;
        }
      }
      if (hidden) continue;
      const container = el.closest(
        'p,li,h1,h2,h3,h4,h5,h6,div,section,td,th,figcaption,pre,blockquote'
      );
      if (lastBlock !== container) parts.push(' ');
      lastBlock = container;
      parts.push(
        node.data.slice(
          node === r.startContainer ? r.startOffset : 0,
          node === r.endContainer ? r.endOffset : node.length
        )
      );
    }
    return clean(parts.join(''));
  }
  // A term is a second, read-only focus within the ordinary comment anchor.
  // Use DOM ancestry so two occurrences of a word can mean different things.
  function inlineOwner(item: Item | null, hover: boolean) {
    if (!item || item.target.span?.endPath) return null;
    const selection = item.target.sentence ? null : item.range;
    const hit = hover && !wide ? pointer?.node : null;
    let el = parent(selection?.commonAncestorContainer ?? hit ?? null);
    if (!el || el === item.el || !item.el.contains(el) || el.closest(ignore)) return null;
    for (; el && el !== item.el; el = el.parentElement) {
      if (guideFor(el)) return el;
    }
    return null;
  }
  // Measure the visible prefix up to this occurrence. The sentence excerpt
  // may end hundreds of characters before the term, or contain a homonym.
  function contextFor(container: Element, focus: Range, quote: string) {
    const range = document.createRange();
    range.selectNodeContents(container);
    const text = rangeText(range);
    if (text.length <= 600) return text;
    range.setEnd(focus.startContainer, focus.startOffset);
    const start = rangeText(range).length;
    return excerpt(text, start, start + quote.length);
  }
  function readInline(item: Item, el: Element) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const quote = cut(rangeText(range), 480);
    if (!quote) return;
    const near = el.parentElement?.closest('td,th,caption,figcaption,p');
    const context = contextFor(near && item.el.contains(near) ? near : item.el, range, quote);
    return { el, detail: { quote, context, guide: guideFor(el) } };
  }
  function point(el: Element | null, offset: number, end: boolean): [Text, number] | null {
    if (!el || !Number.isSafeInteger(offset) || offset < 0) return null;
    const it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let text = it.nextNode(); text; text = it.nextNode()) {
      if (!(text instanceof Text)) continue;
      if (offset < text.length || (end && offset === text.length)) return [text, offset];
      offset -= text.length;
    }
    return null;
  }
  function restore(el: Element, span: SpotCheckSpan) {
    const last = span.endPath ? find(span.endPath) : el;
    const a = point(el, span.start, false),
      b = point(last, span.end, true);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(...a);
    r.setEnd(...b);
    return r.collapsed ? null : r;
  }
  function capture() {
    const sel = document.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return null;
    return selectedRange(sel.getRangeAt(0));
  }
  function selectedRange(r: Range) {
    if (r.startContainer.getRootNode() !== document || r.endContainer.getRootNode() !== document)
      return null;
    if (
      !inside(r.startContainer) ||
      !inside(r.endContainer) ||
      parent(r.startContainer)?.closest(ignore) ||
      parent(r.endContainer)?.closest(ignore)
    )
      return null;
    const start = block(r.startContainer),
      end = block(r.endContainer);
    const candidates =
      start && end
        ? start === end
          ? [start]
          : [start, end]
        : catalog().list.filter((el) => r.intersectsNode(el));
    const segments = [];
    for (const el of candidates) {
      const segment = document.createRange();
      segment.selectNodeContents(el);
      if (el.contains(r.startContainer)) segment.setStart(r.startContainer, r.startOffset);
      if (el.contains(r.endContainer)) segment.setEnd(r.endContainer, r.endOffset);
      const text = segment.toString();
      if (!text.trim()) continue;
      const prefix = document.createRange();
      prefix.selectNodeContents(el);
      prefix.setEnd(segment.startContainer, segment.startOffset);
      const offset = prefix.toString().length;
      segments.push({
        el,
        start: offset + text.length - text.trimStart().length,
        end: offset + text.trimEnd().length,
      });
    }
    if (!segments.length) return null;
    const a = segments[0],
      z = segments[segments.length - 1],
      span: SpotCheckSpan = { start: a.start, end: z.end };
    if (a.el !== z.el) span.endPath = path(z.el);
    const range = restore(a.el, span);
    return range ? describe(a.el, span, range) : null;
  }
  function resolve(target: SpotCheckTarget) {
    if (!target?.path) return null;
    const el = find(target.path);
    if (!el) return null;
    const range = target.span ? restore(el, target.span) : null;
    if (target.span && !range) return null;
    if ((range ? rangeText(range) : quoteFor(el)) !== target.quote) return null;
    return { el, range, target };
  }
  // Reuse the anchor only if its quote still matches. Descriptive fields
  // belong to the live page, never to the previously saved snapshot.
  function reread(target: SpotCheckTarget) {
    const hit = resolve(target);
    if (!hit) return null;
    const item = describe(hit.el, target.span, hit.range);
    if (item?.range && target.sentence) {
      item.target.sentence = target.sentence;
      item.target.context = contextFor(hit.el, item.range, item.target.quote);
    }
    return item;
  }
  function pointItem(el: Element) {
    if (!readable(el)) return null;
    const owner = block(el);
    if (!owner) return null;
    if (owner === el) return describe(owner);
    const r = document.createRange();
    r.selectNodeContents(el);
    return selectedRange(r);
  }
  function publishPoints() {
    post({
      type: 'points',
      points: points.map(({ info }) => info),
      current: points.findIndex(({ el }) => el === focused),
      revision: ++pointsRevision,
    });
    redraw();
  }
  function syncPoints() {
    hasPointMarkup = !!scopeRoot.querySelector('[data-spotcheck-key-point]');
    const next = hasPointMarkup ? collectPoints(scopeRoot, (el) => !!pointItem(el)) : [];
    if (next.length === points.length && next.every(({ el, info }, i) =>
      el === points[i].el && JSON.stringify(info) === JSON.stringify(points[i].info)
    )) return;
    points = next;
    if (focused && !points.some(({ el }) => el === focused)) {
      focused = null;
      visited = false;
      if (!held && !locked) choose(null);
    }
    publishPoints();
  }
  function refreshMarks() {
    marks = [];
    for (const { id, target } of notes) {
      const item = resolve(target);
      if (item) marks.push({ ...item, id: String(id) });
    }
    lastPositions = '';
    redraw();
  }

  const visible = (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.right > 0 &&
    r.bottom > 0 &&
    r.top < innerHeight &&
    r.left < innerWidth;
  const colors = {
    phrase: 'background:#ffca4845;box-shadow:inset 0 -2px #b97812;border-radius:3px',
    point: 'background:#ffca4826;outline:2px solid #b97812;border-radius:5px',
    active:
      'background:#12ad880c;border:2px solid #0d987e;border-radius:8px;box-shadow:0 0 0 1px #fff8',
    context: 'background:#12ad880a;border:1.5px solid #239b838c;border-radius:8px',
    selected: 'background:#22b69738;box-shadow:inset 0 -2px #04866f;border-radius:3px',
    term: 'background:#ffcc5738;box-shadow:inset 0 -3px #aa6200;border-radius:3px',
    saved: 'background:#f8cc4547;box-shadow:inset 0 -1px #e3b73378;border-radius:3px',
    edge: 'background:#65b2a1;border-radius:3px',
  };
  function paint() {
    frame = 0;
    if (life.signal.aborted) return;
    if (!host.isConnected) document.documentElement.append(host);
    const shapes: [keyof typeof colors, number, number, number, number][] = [];
    const tops: Record<string, number> = Object.create(null);
    function draw(item: Item | null, current: boolean) {
      if (!item?.el.isConnected) return;
      const box = (item.range || item.el).getBoundingClientRect();
      if (!visible(box)) return;
      if (!current && item.id) tops[item.id] = Math.round(Math.max(0, box.top));
      if (item.range) {
        if (
          !current &&
          active?.range &&
          item.target.path === active.target.path &&
          JSON.stringify(item.target.span) === JSON.stringify(active.target.span)
        )
          return;
        if (current && item.target.sentence) {
          const b = item.el.getBoundingClientRect();
          shapes.push(['context', b.left - 7, b.top - 5, b.width + 14, b.height + 10]);
        }
        // A Range around formatted text can return both an inline wrapper
        // and its glyph runs. Paint matching rectangles only once.
        const painted = new Set<string>();
        for (const r of item.range.getClientRects()) {
          const id = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
          if (painted.has(id)) continue;
          painted.add(id);
          if (visible(r))
            shapes.push([current ? 'selected' : 'saved', r.left, r.top - 1, r.width, r.height + 2]);
        }
      } else if (current)
        shapes.push(['active', box.left - 7, box.top - 5, box.width + 14, box.height + 10]);
      else shapes.push(['edge', Math.min(innerWidth - 4, box.right + 9), box.top, 3, box.height]);
    }
    for (const m of marks) draw(m, false);
    pointBadge.hidden = true;
    if (focused && active) {
      const anchor = active.range || active.el;
      const box = anchor.getBoundingClientRect();
      if (visible(box)) {
        if (active.range) {
          // The inline wrapper has one box per line. A range would paint its
          // nested definitions a second time.
          for (const r of focused.getClientRects())
            if (visible(r)) shapes.push(['phrase', r.left, r.top, r.width, r.height + 1]);
        } else shapes.push(['point', box.left - 6, box.top - 4, box.width + 12, box.height + 8]);
        // Keep the label in the margin so it never covers preceding lines.
        const left = Math.min(box.left, active.el.getBoundingClientRect().left);
        pointBadge.hidden = left < 96;
        pointBadge.style.left = left - 90 + 'px';
        pointBadge.style.top = Math.max(4, box.top) + 'px';
      }
    } else draw(active, true);
    if (!focused && inline?.el.isConnected) {
      for (const r of inline.el.getClientRects()) {
        if (visible(r)) shapes.push(['term', r.left, r.top, r.width, r.height + 1]);
      }
    }
    while (layers.childElementCount > shapes.length) layers.lastChild?.remove();
    shapes.forEach(([style, x, y, w, h], i) => {
      const node =
        (layers.children[i] as HTMLElement | undefined) ||
        layers.appendChild(document.createElement('i'));
      node.style.cssText =
        'position:absolute;pointer-events:none;box-sizing:border-box;' +
        colors[style] +
        ';left:' +
        x +
        'px;top:' +
        y +
        'px;width:' +
        w +
        'px;height:' +
        h +
        'px';
    });
    const key = JSON.stringify([tops, innerHeight]);
    if (key !== lastPositions) {
      lastPositions = key;
      post({ type: 'positions', tops, height: innerHeight });
    }
  }
  function redraw() {
    if (!frame && !life.signal.aborted) frame = requestAnimationFrame(paint);
  }

  function invisible(el: Element) {
    const style = getComputedStyle(el);
    return (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0' ||
      style.contentVisibility === 'hidden'
    );
  }
  // Only called in response to the panel's explicit "include text" command.
  function readText() {
    const response = active?.el.closest('[data-message-author-role="assistant"]');
    const article = active?.el.closest('article');
    const choices = [
      response,
      article,
      active?.el.closest('main,[role="main"]'),
      scopeRoot.querySelector('main,[role="main"]'),
    ];
    const root = choices.find((el): el is Element => !!el && inside(el)) || scopeRoot;
    const scope = root === response ? 'AI response' : root === article ? 'Article' : 'Page text';
    const exclude =
      ignore +
      ',nav,[role="navigation"],form,option,iframe,object,embed,canvas,svg,audio,video,[role="button"],[role="menu"],[role="toolbar"],[role="combobox"],[role="searchbox"],[role="slider"],[role="switch"]';
    const line =
      'p,div,li,h1,h2,h3,h4,h5,h6,figcaption,article,section,blockquote,pre,dd,dt,tr,header,footer';
    let text = '',
      prior = null;
    let allowed = root && !root.closest(exclude);
    for (let el: Element | null = root; el && allowed; el = el.parentElement) allowed = !invisible(el);
    if (allowed) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(el) {
          if (!(el instanceof Element)) return NodeFilter.FILTER_ACCEPT;
          if (el === host || el.matches(exclude) || invisible(el)) return NodeFilter.FILTER_REJECT;
          return el.matches('br,td,th') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
      });
      for (let node = walk.nextNode(); node && text.length <= 100000; node = walk.nextNode()) {
        if (node instanceof Element) {
          text += node.localName === 'br' ? '\n' : '\t';
          continue;
        }
        if (!(node instanceof Text) || !node.parentElement) continue;
        const parent = node.parentElement;
        const container = parent.closest(line);
        const pre = container?.localName === 'pre';
        if (!pre && !node.data.trim()) {
          if (prior === container && text && !/\s$/.test(text)) text += ' ';
          continue;
        }
        if (container !== prior && text) text += '\n\n';
        prior = container;
        text += pre ? node.data : node.data.replace(/\s+/g, ' ');
      }
    }
    post({
      type: 'sourceText',
      scope,
      text: text.slice(0, 100000).trim(),
      truncated: text.length > 100000,
    });
  }

  function choose(item: Item | null, hover = false) {
    const owner = inlineOwner(item, hover);
    if (
      item === active && lastTarget && owner === (inline?.el ?? null) &&
      (!owner || guideFor(owner) === inline?.detail.guide)
    ) return;
    inline = item && owner ? readInline(item, owner) : undefined;
    dirty = false;
    active = item;
    const target = item?.target || null;
    const key = JSON.stringify([target, inline?.detail]);
    if (key !== lastTarget) {
      lastTarget = key;
      post({ type: 'target', target, ...(inline && { inline: inline.detail }) });
    }
    redraw();
  }
  function clearSelection(point: Element | null = null) {
    if (focused !== point) {
      focused = point;
      publishPoints();
    }
    if (pinned) document.getSelection()?.removeAllRanges();
    pinned = visited = false;
  }
  // A sentence is a transient range. A dragged range is pinned until release.
  function underPointer(el: Element | null): Item | null {
    if (!el || !pointer) return null;
    const hit =
      !wide && el.matches(prose) && !el.matches(atomic) ? sentences.at(el, pointer.x, pointer.y) : null;
    if (hit) {
      if (
        !dirty &&
        el === active?.el &&
        active.target.sentence === hit.index &&
        active.target.span?.start === hit.start &&
        active.target.span?.end === hit.end &&
        active.target.context === hit.context &&
        !active.range?.collapsed
      )
        return active;
      const span = { start: hit.start, end: hit.end };
      const range = restore(el, span);
      const item = range && describe(el, span, range);
      if (item) {
        item.target.sentence = hit.index;
        item.target.context = hit.context;
        return item;
      }
    }
    return !dirty && el === active?.el && !active.range ? active : describe(el);
  }
  function follow(fresh = false) {
    if (locked || held || pinned || focused || dragging || visited || pendingClick || !pointer) return;
    if (fresh && document.elementFromPoint)
      pointer.node = document.elementFromPoint(pointer.x, pointer.y);
    const el = block(pointer.node);
    if (!el) {
      // Keep the passage across the gutter, but leave a term when entering excluded content.
      if (inline && parent(pointer.node)?.closest(ignore)) choose(active);
      return;
    }
    choose(underPointer(el), true);
  }
  function release() {
    const leavingPoint = !!focused;
    clearSelection();
    if (leavingPoint) choose(null);
    else if (active?.range) choose(describe(active.el));
    follow(true);
  }
  function visit(item: Item | null, point: Element | null = null) {
    if (!item) {
      post({ type: 'missing' });
      return;
    }
    clearSelection(point);
    visited = true;
    choose(item);
    const box = (item.range || item.el).getBoundingClientRect();
    if (point || box.top < 8 || box.bottom > innerHeight - 8 || !visible(box)) {
      (point || item.el).scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
      if (point && innerWidth <= 760 && document.querySelector('[data-spotcheck-panel]')) {
        // The embedded reviewer is a bottom sheet on narrow screens.
        const r = (item.range || item.el).getBoundingClientRect();
        if (r.bottom > innerHeight * 0.42)
          window.scrollBy({ top: r.top - innerHeight * 0.1, behavior: 'instant' });
      } else if (item.range) {
        const r = item.range.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight)
          window.scrollBy({ top: r.top - innerHeight * 0.35, behavior: 'instant' });
      }
    }
  }
  function step(delta: number) {
    const { list } = catalog();
    let i = active ? list.indexOf(active.el) : -1;
    if (i < 0 && delta === -1) i = list.length;
    for (i += delta; i >= 0 && i < list.length; i += delta) {
      const el = list[i],
        box = el.getBoundingClientRect();
      if (box.width < 8 || box.height < 6 || getComputedStyle(el).visibility === 'hidden') continue;
      const item = describe(el);
      if (item) {
        visit(item);
        return;
      }
    }
  }
  function receive(msg: PanelMessage) {
    if (!msg || life.signal.aborted) return;
    switch (msg.type) {
      case 'notes':
        notes = Array.isArray(msg.notes) ? msg.notes : [];
        refreshMarks();
        break;
      case 'state': {
        const old = locked;
        locked = !!msg.locked;
        clickTalk = !!(msg.voice && msg.clickTalk);
        clickLive = !!msg.clickLive;
        speechFlag.hidden = !clickLive;
        if (!clickTalk || locked || msg.moving) dropClick();
        if (msg.moving && !moving) release();
        moving = !!msg.moving;
        if (old && !locked) {
          refreshActive();
          if (!pinned) {
            visited = false;
            follow(true);
          }
        }
        break;
      }
      case 'scope':
        wide = msg.wide;
        follow();
        break;
      case 'paragraphKey':
        // The native side panel can keep keyboard focus after voice setup.
        // Resolve the range here so the preview and saved anchor always agree.
        if (!msg.down) finishKey(msg.immediate);
        else if (!held && !moving && !locked && !dragging) {
          if (!pinned && active?.target.sentence) choose(describe(active.el));
          held = true;
          sendKey('spaceDown');
        }
        break;
      case 'point': {
        if (locked || held || moving || dragging || msg.revision !== pointsRevision) break;
        dropClick();
        if (msg.index === -1) release();
        else {
          const el = points[msg.index]?.el;
          if (el) visit(pointItem(el), el);
        }
        break;
      }
      case 'jump':
        visit(reread(msg.target));
        break;
      case 'release':
        release();
        break;
      case 'step':
        if (!locked) step(msg.delta < 0 ? -1 : 1);
        break;
      case 'readText':
        readText();
        break;
    }
  }

  const remember = (e: MouseEvent) => {
    pointer = { node: e.target, x: e.clientX, y: e.clientY };
  };
  const modified = (e: MouseEvent) => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;
  const interactive = (e: MouseEvent) =>
    inControl(e) ||
    !!parent(e.target)?.closest(
      'label,[data-sci-interactive],[onclick],[draggable="true"],[tabindex]:not([tabindex="-1"]),[role="tab"],[role="option"],[role="treeitem"],[role="radio"],[role="listbox"],[role="dialog"]'
    );
  function dropClick() {
    clearTimeout(pendingClick);
    pendingClick = 0;
    press = clickItem = null;
  }
  function down(e: PointerEvent) {
    if (!e.isTrusted || panelEvent(e)) return;
    dropClick();
    if (clickLive) {
      if (e.button === 0) post({ type: 'stopClick', immediate: interactive(e) });
      return;
    }
    if (!inside(e.target) || e.button !== 0 || locked || held || inControl(e)) return;
    const el = block(e.target);
    // A click that clears a manual selection, repositions a note or activates
    // an interactive control can never double as a microphone command.
    if (
      clickTalk &&
      el &&
      !moving &&
      !pinned && !focused &&
      !modified(e) &&
      !interactive(e) &&
      e.pointerType !== 'touch' &&
      document.getSelection()?.isCollapsed !== false &&
      getComputedStyle(parent(e.target) || el).cursor !== 'pointer'
    ) {
      press = { x: e.clientX, y: e.clientY, el };
    }
    clearSelection();
    dragging = true;
    remember(e);
  }
  function up(e: PointerEvent) {
    if (!e.isTrusted || !dragging || e.button !== 0) return;
    dragging = false;
    if (!inside(e.target) || panelEvent(e) || locked || held || inControl(e)) return;
    remember(e);
    const selection = capture();
    const item = selection || underPointer(block(e.target));
    pinned = !!selection;
    choose(item, true);
    if (moving && item) {
      moving = false;
      post({ type: 'move', target: item.target });
    } else if (
      press &&
      item &&
      !pinned &&
      item.el === press.el &&
      !modified(e) &&
      Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5
    )
      clickItem = item;
    press = null;
  }
  function click(e: MouseEvent) {
    if (!e.isTrusted || !clickItem) return;
    const item = clickItem;
    clickItem = null;
    if (
      locked ||
      held ||
      moving ||
      pinned ||
      !clickTalk ||
      modified(e) ||
      e.detail !== 1 ||
      e.button !== 0 ||
      interactive(e) ||
      block(e.target) !== item.el
    )
      return;
    // Only a completed, unhandled single click counts. A second press cancels
    // this window before native double-click word selection occurs.
    pendingClick = setTimeout(() => {
      pendingClick = 0;
      if (
        e.defaultPrevented ||
        document.hidden ||
        locked ||
        held ||
        !clickTalk ||
        document.getSelection()?.isCollapsed === false ||
        !item.el.isConnected ||
        !resolve(item.target)
      ) {
        follow(true);
        return;
      }
      post({ type: 'startClick', target: item.target });
    }, 275);
  }
  function hover(e: PointerEvent) {
    if (!e.isTrusted || e.pointerType === 'touch' || panelEvent(e)) return;
    if (!inside(e.target)) {
      pointer = null;
      // Keep the quote visible while the pointer crosses the gap to the panel.
      return;
    }
    remember(e);
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 5) press = null;
    if (e.buttons) return;
    dragging = false;
    if (focused) return;
    visited = false;
    wide = e.shiftKey;
    if (!inControl(e) || parent(e.target)?.closest('a[href]')) follow();
  }
  function sendKey(key: CommandKey, immediate = false) {
    post({
      type: 'key',
      key,
      target: active?.target || null,
      ...(immediate ? { immediate: true } : {}),
    });
  }
  function suppress(e: KeyboardEvent) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function keydown(e: KeyboardEvent) {
    if (!e.isTrusted || e.isComposing || panelEvent(e)) return;
    if (!active && !held && !locked && !moving) return;
    if (
      (!active || (!pointer && !pinned && !focused && !visited)) &&
      !held &&
      !locked &&
      !moving &&
      scopeRoot !== document.body
    )
      return;
    if (scopeRoot !== document.body && e.target !== document.body && !inside(e.target) && !held) return;
    const key = e.key.toLowerCase();
    if (pendingClick) {
      dropClick();
      if (key === 'escape') {
        follow(true);
        return;
      }
    }
    if (key === 'escape' && clickLive) {
      suppress(e);
      sendKey('escape');
      return;
    }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || inControl(e)) return;
    if (key === 'shift') {
      wide = true;
      follow();
      return;
    }
    if (key === 'escape') {
      if (pinned || focused || visited || locked || moving || held) {
        suppress(e);
        held = dragging = false;
        const dismissing = locked;
        sendKey('escape');
        if (!dismissing) release();
      }
      return;
    }
    if (e.shiftKey && key !== ' ') return;
    if (key === ' ' && held) {
      suppress(e);
      return;
    }
    if (
      (locked && key !== ' ') ||
      held ||
      moving ||
      dragging ||
      (key !== ' ' && key !== 'n' && key !== 'e' && !isReactionKey(key) && key !== 'm')
    )
      return;
    suppress(e);
    if (e.repeat) return;
    if (key === ' ') {
      if (e.shiftKey && !pinned && !locked && active?.target.sentence) choose(describe(active.el));
      held = true;
      sendKey('spaceDown');
    } else sendKey(key);
  }
  function finishKey(immediate = false) {
    if (immediate) {
      dropClick();
      wide = dragging = false;
      if (clickLive) post({ type: 'stopClick', immediate: true });
    }
    if (held) {
      held = false;
      sendKey('spaceUp', immediate);
      refreshActive();
      follow(true);
    } else if (immediate && locked) sendKey('spaceUp', true);
  }
  function keyup(e: KeyboardEvent) {
    if (!e.isTrusted) return;
    if (e.key === 'Shift') {
      wide = false;
      follow();
      return;
    }
    if (!held || (e.key !== ' ' && e.code !== 'Space')) return;
    suppress(e);
    finishKey();
  }

  function route() {
    const key =
      location.origin +
      location.pathname +
      location.search +
      (/^#(?:!|\/)/.test(location.hash) ? location.hash : '');
    if (pageKey === key) return false;
    const initial = pageKey === undefined;
    dropClick();
    sentences.reset();
    wide = clickLive = clickTalk = false;
    speechFlag.hidden = true;
    pageKey = key;
    index = active = pointer = null;
    inline = undefined;
    notes = [];
    marks = [];
    lastPositions = lastTarget = '';
    points = [];
    focused = null;
    dirty = locked = held = pinned = visited = moving = dragging = false;
    post({ type: 'hello', url: location.href, title: document.title });
    const current = document.activeElement;
    const existing = !initial || current?.closest?.(controls) ? null : capture();
    pinned = !!existing;
    choose(existing);
    syncPoints();
    return true;
  }
  function refreshActive() {
    if (!dirty || !active || locked || held) return;
    if (focused || pinned || visited || dragging || !pointer) {
      const item = focused ? pointItem(focused) : reread(active.target);
      if (!item) clearSelection();
      choose(item);
      return;
    }
    // A framework may have replaced the node without a pointermove.
    if (document.elementFromPoint)
      pointer.node = document.elementFromPoint(pointer.x, pointer.y);
    choose(underPointer(block(pointer.node)), true);
  }
  function stillCurrent(item: Item) {
    if (!item.el.isConnected) return false;
    const next = reread(item.target);
    if (!next || next.el !== item.el) return false;
    const term = inline && next.el.contains(inline.el) ? readInline(next, inline.el) : undefined;
    return JSON.stringify([next.target, term?.detail]) === lastTarget;
  }
  function changed(records: MutationRecord[]) {
    if (life.signal.aborted || !window.document) return;
    sentences.reset();
    const item = active;
    if (item) {
      const affects = (el: Element) =>
        !el.isConnected || !inside(el) ||
        records.some(({ target, type, removedNodes }) =>
          el.contains(target) ||
          (type === 'attributes' && target.contains(el)) ||
          Array.from(removedNodes).some((removed) => removed.contains(el))
        );
      if (
        affects(item.el) ||
        (item.heading && affects(item.heading)) ||
        (item.target.span?.endPath && records.some(({ target }) => item.range?.intersectsNode(target)))
      ) {
        // Invalidate a live reader immediately, even during a panel lock.
        // A draft or held microphone keeps its original anchor until unlock.
        dirty = true;
        index = null;
        if (locked && !stillCurrent(item)) post({ type: 'passageChanged' });
        refreshActive();
      }
    }
    if (hasPointMarkup || addedPoint(records)) syncPoints();
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      index = null;
      if (route()) return;
      refreshMarks();
    }, 200);
  }
  function mount() {
    host = document.createElement('div');
    host.setAttribute('data-spotcheck-overlay', '');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'all:initial!important;display:block!important;position:fixed!important;inset:0!important;overflow:hidden!important;contain:strict!important;pointer-events:none!important;z-index:2147483646!important';
    shadow = host.attachShadow({ mode: 'closed' });
    const printStyle = shadow.appendChild(document.createElement('style'));
    printStyle.textContent = '@media print{div{display:none!important}}';
    layers = shadow.appendChild(document.createElement('div'));
    pointBadge = shadow.appendChild(document.createElement('div'));
    pointBadge.hidden = true;
    pointBadge.textContent = 'Key point';
    pointBadge.style.cssText =
      'position:absolute;padding:3px 9px;border-radius:5px;font:650 12px/1.3 system-ui;' +
      'color:#fff;background:#80520e;box-shadow:0 1px 3px #40260422';
    speechFlag = shadow.appendChild(document.createElement('div'));
    speechFlag.style.cssText =
      'position:absolute;left:50%;bottom:18px;transform:translateX(-50%);' +
      'white-space:nowrap;color:white;background:#8d3025;border-radius:25px;padding:9px 18px;' +
      'box-shadow:0 3px 14px #0002;font:550 14px/1.4 system-ui,sans-serif;pointer-events:none';
    speechFlag.textContent = '●  Listening   ·   Click to finish   ·   Esc cancels';
    speechFlag.hidden = true;
    document.documentElement.append(host);
    listen(window, 'pagehide', dispose);
    listen(window, 'pointermove', hover);
    listen(window, 'pointerdown', down);
    listen(window, 'pointerup', up);
    listen(window, 'pointercancel', () => {
      dragging = false;
      dropClick();
    });
    listen(window, 'click', click);
    listen(window, 'keydown', keydown);
    listen(window, 'keyup', keyup);
    listen(window, 'blur', (e) => {
      if (e.target === window && e.isTrusted) {
        dragging = false;
        finishKey(true);
      }
    });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) finishKey(true);
      },
      { signal: life.signal }
    );
    listen(window, 'scroll', () => {
      follow(true);
      redraw();
    });
    listen(window, 'resize', redraw);
    listen(window, 'popstate', route);
    listen(window, 'hashchange', route);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    if (navigation) navigation.addEventListener('currententrychange', route, { signal: life.signal });
    else poll = setInterval(route, 900);
    mutations = new MutationObserver(changed);
    const attributeFilter = [
      'hidden', 'open', 'aria-hidden', 'inert', 'contenteditable', 'role', 'style', 'class',
      guideAttribute, 'data-spotcheck-ignore', 'data-glance-ignore', ...pointAttributes,
    ];
    mutations.observe(scopeRoot, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter,
    });
    // A scoped report can itself be moved or hidden by a surrounding viewer.
    for (let p = scopeRoot.parentElement; p; p = p.parentElement)
      mutations.observe(p, { childList: true, attributes: true, attributeFilter });
    if (window.ResizeObserver) {
      resizes = new ResizeObserver(redraw);
      resizes.observe(document.documentElement);
      if (document.body) resizes.observe(document.body);
    }
    route();
  }
  mount();
  return { send: receive, destroy: dispose };
}
