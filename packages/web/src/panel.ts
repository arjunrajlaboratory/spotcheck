// Static markup only. Page text, comments and errors are always inserted as text.
const markup = `
<style>
:host{all:initial;position:fixed;inset:18px 18px auto auto;z-index:2147483647;
  width:min(340px,calc(100vw - 36px));font:14px/1.42 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;
  --ink:#142f2a;--sea:#006b58;--muted:#506963;--pale:#e6f4ed;--rule:#dae6df;
  color:var(--ink);color-scheme:light;text-align:left}
:host([data-paused]){width:auto}
*{box-sizing:border-box}
[hidden]{display:none!important}
section{background:#fff;border:1px solid #ceded6;border-radius:17px;box-shadow:0 9px 32px #14362d18,0 2px 6px #14362d0a;max-height:calc(100dvh - 36px);overflow:auto}
header,.row{display:flex;align-items:center;gap:7px}
header{padding:10px 13px;flex-wrap:wrap;gap:6px}
header button{padding:6px 7px}
h2{font:600 21px Georgia,serif;letter-spacing:-.9px;margin:0;flex:1}
svg{display:block;width:25px;height:25px}
button,textarea,input{font:inherit;color:inherit}
button{cursor:pointer;border:1px solid var(--rule);border-radius:8px;padding:6px 10px;font-size:13px;line-height:1.4;font-weight:580;background:white}
button:enabled:hover{background:#eef5f2}
button:disabled{opacity:.43;cursor:default}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--sea);outline-offset:2px}
#voice,.tint{background:var(--pale);border-color:transparent;color:var(--sea)}
#voice.live,#dictate.live{color:#fff;background:#a53928}
button.primary{color:white;background:var(--sea);border-color:var(--sea)}
button.primary:enabled:hover{background:#005345}
#list{padding:0 13px;max-height:min(34vh,330px);overflow:auto;background:#f4f8f6;scrollbar-width:thin}
#list:not(:empty){border-block:1px solid var(--rule);padding-block:11px}
article{padding:10px 12px;background:#fff;border:1px solid var(--rule);border-radius:10px;overflow-wrap:anywhere}
article + article{margin-top:8px}
article p{font-size:15px;margin:5px 0 0;white-space:pre-wrap}
article strong{display:inline-block;color:var(--sea);font-size:13px}
article button{padding:0;background:transparent;border:0;color:var(--muted);font-size:12px}
article button:first-child{text-align:left;flex:1;min-width:0;color:var(--sea);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
article q{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font:15px/1.35 Georgia,serif;color:var(--muted);margin:5px 0}
#compose,#config{padding:14px 15px}
#compose{border-top:1px solid var(--rule)}
#list:not(:empty) + #compose{border:0}
#target{font-weight:650;color:var(--sea);font-size:13px}
blockquote{margin:5px 0 13px;line-height:1.32;font:17px/1.34 Georgia,serif;overflow-wrap:anywhere;max-height:91px;overflow:auto}
textarea{background:white;border:1px solid #c6d9d0;border-radius:9px;width:100%;min-height:43px;resize:vertical;padding:9px 11px;display:block;font-size:15px}
#note::placeholder{font-size:14px}
@media (max-width:350px){header{padding:12px;gap:5px}header svg{display:none}header button{padding:6px}#note:placeholder-shown{min-height:61px}}
#manual{margin-top:9px;min-height:120px}
#hint,#message,small{font-size:12.5px;color:var(--muted);line-height:1.52;display:block}
#hint{margin-top:11px}
#message:not(:empty){padding:9px 15px;background:#eff6f1;color:#225246}
#message.hot{color:#9b311e;background:#fff1e9}
#actions{margin-top:9px}
#quick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:8px}
#quick button,#explain{display:flex;align-items:center;justify-content:center;gap:5px}
#quick button{padding:6px 2px}
kbd{font:600 11px/1.45 system-ui,sans-serif;color:var(--muted);background:#f2f6f4;border-radius:4px;min-width:17px}
@media (pointer:coarse),(max-width:345px){kbd{display:none}#quick button,#explain,#dictate{min-height:42px}}
.fill{flex:1}
footer{padding:12px 15px;border-top:1px solid var(--rule)}
footer button{font-size:14px;padding:9px}
#copy{flex:1}
#contents:has(#keyCard:not([hidden])){display:flex;flex-direction:column}
#contents:has(#keyCard:not([hidden])) #list{order:1}
#contents:has(#keyCard:not([hidden])) footer{order:2}
#compose:has(#keyCard:not([hidden])) blockquote{max-height:4.14em;font:15px/1.38 Georgia,serif;margin-bottom:9px}
#compose:has(#keyCard:not([hidden])) #hint{margin-top:6px}
@media print{:host{display:none!important}}
@media (max-width:760px){
  :host(:not([data-paused])){inset:auto 10px 10px auto;width:calc(100vw - 20px)}
  section{max-height:46dvh}
  section:has(#keyCard:not([hidden])){max-height:54dvh}
  #compose:has(#keyCard:not([hidden])) :is(#target,blockquote){display:none}
  #compose:has(#keyCard:not([hidden])) #keyCard{max-height:clamp(153px,24dvh,230px)}
  #contents{display:flex;flex-direction:column}
  #compose{padding:9px 12px}
  #list{max-height:124px;order:1}
  footer{order:2}
  blockquote{max-height:46px;margin-bottom:8px}
  textarea{font-size:16px}
}
#config{background:#f5f9f7;border-top:1px solid var(--rule)}
#config label{display:block;margin-bottom:10px}
#config small{margin:3px 0 0 23px}
input{accent-color:var(--sea)}
</style>
<section aria-label="SpotCheck review">
<header>
<svg viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#196b59"/><path fill="#f3fbef" d="M2.8 14Q14 -1.3 25.2 14Q14 29.3 2.8 14Z"/><circle cx="14" cy="14" r="5.2" fill="#196b59"/><circle cx="16" cy="12" r="1.8" fill="#f3fbef"/></svg>
<h2 title="Review at the speed of thought.">SpotCheck</h2>
<button id="voice">Enable voice</button><button id="pause" title="Pause shortcuts and disconnect voice">Pause</button>
</header>
<div id="contents">
<div id="config" hidden>
<label><input type="radio" name="engine" id="local" disabled> On-device dictation<small id="language">Checking US English…</small></label>
<label><input type="radio" name="engine" id="browser"> Browser default<small>Your browser may send audio to its speech provider.</small></label>
<label><input type="checkbox" id="clickTalk"> Click a passage to talk<small>Click again to finish or press Esc to cancel.</small></label>
<label><input type="checkbox" id="check"> Review transcripts before saving</label>
<div class="row"><button id="dismiss">Cancel</button><span class="fill"></span><button id="connect" class="primary" disabled>Enable voice</button></div>
</div>
<div id="list" aria-label="Comments"></div>
<div id="compose">
<div id="target">Point to a sentence</div>
<blockquote id="quote">Hover over text or a figure. Drag to select exact words.</blockquote>
<textarea id="note" rows="1" placeholder="More of a comment than a question…" aria-label="Comment"></textarea>
<div class="row" id="actions">
<button id="dictate" class="tint">Dictate</button><button id="explain" aria-keyshortcuts="E" aria-haspopup="dialog">Explain <kbd aria-hidden="true">E</kbd></button><span class="fill"></span>
<button id="cancel" hidden>Cancel</button><button id="save" hidden class="primary">Save</button>
</div>
<div id="quick" role="group" aria-label="Quick reactions"></div>
<div id="hint">Hold Space to talk · N to type · Shift + Space for the paragraph</div>
</div>
<div id="message" role="status"></div>
<footer><div class="row"><button id="copy" class="primary">Copy review</button><button id="download" title="Download comments as Markdown">Save notes</button></div>
<textarea id="manual" hidden readonly aria-label="Review to copy manually"></textarea></footer>
</div>
</section>`;
export function mountPanel() {
  const host = document.createElement('div');
  host.setAttribute('data-spotcheck-panel', '');
  host.setAttribute('data-spotcheck-ignore', '');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = markup;
  document.body.appendChild(host);
  function get<T extends HTMLElement = HTMLElement>(id: string) {
    const item = shadow.getElementById(id);
    if (!item) throw new Error('Missing SpotCheck element ' + id);
    return item as T;
  }
  const btn = (id: string) => get<HTMLButtonElement>(id);
  const check = (id: string) => get<HTMLInputElement>(id);
  return {
    host,
    shadow,
    contents: get('contents'),
    compose: get('compose'),
    voice: btn('voice'),
    pause: btn('pause'),
    config: get('config'),
    local: check('local'),
    browser: check('browser'),
    clickTalk: check('clickTalk'),
    check: check('check'),
    language: get('language'),
    dismiss: btn('dismiss'),
    connect: btn('connect'),
    list: get('list'),
    target: get('target'),
    quote: get('quote'),
    note: get<HTMLTextAreaElement>('note'),
    dictate: btn('dictate'),
    explain: btn('explain'),
    quick: get('quick'),
    cancel: btn('cancel'),
    save: btn('save'),
    hint: get('hint'),
    message: get('message'),
    copy: btn('copy'),
    download: btn('download'),
    manual: get<HTMLTextAreaElement>('manual'),
  };
}
