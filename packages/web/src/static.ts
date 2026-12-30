// Entry point embedded into a single distributable report. Keep the reader
// completely passive until someone chooses Review.
import { enableReview, type ReviewHandle } from './index.js';

function start() {
  if (document.querySelector('[data-spotcheck-launcher],[data-glance-launcher]')) return;
  const body = document.body;
  if (!body) return;
  const sci = !!document.getElementById('sci-report-runtime');
  const root = sci ? (document.querySelector('main#main') ?? body) : body;
  const launcher = document.createElement('div');
  launcher.setAttribute('data-spotcheck-launcher', '');
  launcher.setAttribute('data-spotcheck-ignore', '');
  const shadow = launcher.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>
    :host{all:initial;position:fixed;z-index:2147483646;right:20px;bottom:20px}
    button{display:inline-flex;gap:8px;align-items:center;cursor:pointer;border:1px solid #ffffff60;color:white;background:#126554;
      font:600 14px/1.35 system-ui,sans-serif;padding:11px 18px;border-radius:30px;box-shadow:0 3px 14px #112d2638}
    button:hover{background:#074c3e}button:focus-visible{outline:3px solid #6bd6bb;outline-offset:3px}
    @media print{:host{display:none!important}}
    </style><button type="button" aria-label="Review this report" title="SpotCheck · Review at the speed of thought.">
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4V5a2 2 0 0 1 2-2Z"/><path d="M7 8h10M7 12h6"/></svg>Review</button>`;
  body.appendChild(launcher);
  const button = shadow.querySelector('button')!;
  let handle: ReviewHandle | undefined,
    restore = false;
  let presenting = body.classList.contains('presenting');
  function syncDeck() {
    const next = body.classList.contains('presenting');
    if (next === presenting) return;
    presenting = next;
    if (next) {
      restore = !!handle && !handle.isPaused();
      handle?.pause();
    } else if (restore) {
      handle?.resume();
      restore = false;
    }
    if (!handle) launcher.style.display = next ? 'none' : '';
  }
  const observer = new MutationObserver(syncDeck);
  observer.observe(body, { attributes: true, attributeFilter: ['class'] });
  launcher.style.display = presenting ? 'none' : '';
  button.onclick = () => {
    if (body.classList.contains('presenting')) return;
    handle = enableReview({ root });
    launcher.style.display = 'none';
    // Preserve the report's stylesheet and slide runtime verbatim. Only the
    // live, wide-screen reading layout needs a gutter beside the document.
    if (sci) {
      const style = document.createElement('style');
      style.textContent =
        '@media screen and (min-width:900px){body:not(.presenting):has(> [data-spotcheck-panel]:not([data-paused])){margin-right:370px}}';
      document.head.appendChild(style);
    }
  };
  // The web reviewer releases its resources on pagehide. Re-enable the
  // launcher if the browser later restores this document from its cache.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      handle = undefined;
      restore = false;
      launcher.style.display = body.classList.contains('presenting') ? 'none' : '';
    }
  });
}
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
