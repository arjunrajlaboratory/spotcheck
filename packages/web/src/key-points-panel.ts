import type { KeyPoint } from './messages.js';

// Shared by the embedded reviewer and the extension. Only this static shell is HTML.
const markup = `
<style>
#keyMode{margin:0 0 10px;font-size:13px;color:#80520e}
#keyMode .keyRow,#keyNav{display:flex;align-items:center;gap:5px}
#keyMode button,#keyAudience{font:600 13px/1.3 system-ui,sans-serif;border-radius:8px;min-height:31px;padding:5px 8px;color:inherit;white-space:nowrap}
#keyPoints,#keyNav button{background:#fff8eb;border:1px solid #ebd6b0}
#keyMode button:hover:enabled{background:#ffefce}
#keyNav button{font-size:16px;padding:3px;min-width:30px}
#keyProgress{font-variant-numeric:tabular-nums;white-space:nowrap}
#keyAudience,#keyReader{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#keyAudience{color:#334e46;border:1px solid #d5e1dc;background:white;cursor:pointer;padding-inline:5px}
#keyReader{color:#526962;text-align:center}
#keyExit{margin-left:auto;border-color:transparent}
#keyCard{background:#fff8eb;border-left:3px solid #dbab56;border-radius:3px 9px 9px 3px;padding:9px 11px;margin-top:6px;color:#203831;overflow:auto;overflow-wrap:anywhere;max-height:clamp(160px,34dvh,300px);line-height:1.43;scrollbar-width:thin}
#keyCard strong{color:#764b09;font-size:14px}
#keyCard p{margin:4px 0 0}
#keyWhy{color:#52615b}
#keyQuestion{font-weight:600}
#keyMode :focus-visible{outline:2px solid #906017;outline-offset:1px}
@media (pointer:coarse){#keyMode button,#keyAudience{min-height:40px}#keyNav button{min-width:36px}#keyAudience{font-size:16px}}
</style>
<div class="keyRow">
  <button id="keyPoints" type="button" aria-controls="keyCard"></button>
  <div id="keyNav" role="group" aria-label="Key points" hidden>
    <button id="keyPrev" type="button" title="Previous key point" aria-label="Previous key point">←</button>
    <span id="keyProgress"></span>
    <button id="keyNext" type="button" title="Next key point" aria-label="Next key point">→</button>
  </div>
  <select id="keyAudience" aria-label="Reader perspective" hidden></select>
  <span id="keyReader" hidden></span>
  <button id="keyExit" type="button" aria-label="Exit key points" hidden>Exit</button>
</div>
<div id="keyCard" role="region" aria-label="Key point" aria-live="polite" aria-atomic="true" tabindex="0" hidden>
  <strong id="keyTitle"></strong>
  <p id="keySummary"></p>
  <p id="keyWhy" hidden></p>
  <p id="keyQuestion" hidden></p>
</div>`;

export function mountKeyPoints(container: HTMLElement, select: (index: number) => void) {
  const root = document.createElement('div');
  root.id = 'keyMode';
  root.hidden = true;
  root.innerHTML = markup;
  container.prepend(root);
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const enter = get<HTMLButtonElement>('keyPoints');
  const prev = get<HTMLButtonElement>('keyPrev');
  const next = get<HTMLButtonElement>('keyNext');
  const exit = get<HTMLButtonElement>('keyExit');
  const audience = get<HTMLSelectElement>('keyAudience');
  const card = get('keyCard');
  let points: readonly KeyPoint[] = [];
  let current = -1, disabled = false;
  // Keep the page's original indexes across reader filters.
  let indexes: number[] = [];
  const matching = () => points.flatMap((p, i) => !p.audience || p.audience === audience.value ? [i] : []);
  function setDisabled(value: boolean) {
    disabled = value;
    const at = indexes.indexOf(current);
    enter.disabled = audience.disabled = value || !points.length;
    exit.disabled = value || at < 0;
    prev.disabled = value || at <= 0;
    next.disabled = value || at < 0 || at + 1 >= indexes.length;
  }
  function render() {
    indexes = matching();
    const point = points[current];
    root.hidden = !points.length;
    enter.hidden = !!point;
    enter.textContent = 'Key points · ' + indexes.length;
    get('keyNav').hidden = exit.hidden = card.hidden = !point;
    get('keyProgress').textContent = point ? (indexes.indexOf(current) + 1) + ' of ' + indexes.length : '';
    get('keyTitle').textContent = point?.title ?? '';
    get('keySummary').textContent = point?.summary ?? '';
    get('keyWhy').textContent = point?.why ?? '';
    get('keyQuestion').textContent = point?.question ?? '';
    get('keyWhy').hidden = !point?.why;
    get('keyQuestion').hidden = !point?.question;
    card.scrollTop = 0;
    setDisabled(disabled);
  }
  function update(list: readonly KeyPoint[], index: number) {
    points = list;
    current = index;
    const roles = new Set(list.map((p) => p.audience));
    const role = list[index]?.audience || audience.value;
    const choices = [...roles].filter(Boolean);
    if (roles.has('')) choices.unshift('');
    audience.replaceChildren(...choices.map((name) => new Option(name || 'General', name)));
    if (roles.has(role)) audience.value = role;
    audience.hidden = choices.length < 2;
    const reader = get('keyReader');
    reader.hidden = !audience.hidden || !audience.value;
    reader.textContent = reader.title = audience.value;
    render();
  }
  // Native select typeahead and keyboard scrolling should never trigger reactions.
  audience.onkeydown = (e) => e.stopPropagation();
  card.onkeydown = (e) => { if (e.key === ' ') e.stopPropagation(); };
  audience.onchange = () => {
    audience.blur();
    const first = matching()[0];
    if (current < 0 || current === first) render();
    else select(first);
  };
  enter.onclick = () => select(indexes[0]);
  prev.onclick = () => select(indexes[indexes.indexOf(current) - 1]);
  next.onclick = () => select(indexes[indexes.indexOf(current) + 1]);
  exit.onclick = () => select(-1);
  return { update, setDisabled, reset: () => update([], -1) };
}
