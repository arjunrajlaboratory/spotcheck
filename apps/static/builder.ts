import { embedReview } from '../../packages/web/src/embed.js';
const pick = document.querySelector<HTMLInputElement>('#file')!;
const drop = document.getElementById('drop')!;
const button = document.querySelector<HTMLButtonElement>('#choose')!;
const link = document.querySelector<HTMLAnchorElement>('#download')!;
const status = document.getElementById('status')!;
const name = document.getElementById('name')!;
const size = document.getElementById('size')!;
let last = '',
  request = 0;
button.onclick = () => pick.click();
pick.onchange = () => {
  if (pick.files?.length) void prepare(pick.files);
  pick.value = '';
};
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('active');
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) drop.classList.remove('active');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('active');
  if (e.dataTransfer) void prepare(e.dataTransfer.files);
});
async function prepare(files: FileList) {
  const token = ++request;
  if (last) URL.revokeObjectURL(last);
  link.removeAttribute('href');
  link.setAttribute('aria-disabled', 'true');
  status.classList.remove('error');
  status.textContent = 'Preparing a review copy…';
  name.textContent = 'Drop your HTML report here';
  size.textContent = 'One UTF-8 file · .html or .htm';
  try {
    if (files.length !== 1 || !/\.html?$/i.test(files[0].name)) throw Error('Choose one HTML file.');
    const file = files[0],
      bytes = await file.arrayBuffer();
    if (token !== request) return;
    const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    // Never execute or preview the input. Only create a downloadable blob.
    const output = embedReview(html);
    const blob = new Blob([output], { type: 'text/html;charset=UTF-8' });
    name.textContent = file.name;
    button.textContent = 'Choose another file';
    size.textContent = 'Review copy · ' + Math.ceil(blob.size / 1024).toLocaleString() + ' KB';
    last = URL.createObjectURL(blob);
    link.href = last;
    link.download = file.name.replace(/\.html?$/i, '-review.html');
    link.setAttribute('aria-disabled', 'false');
    status.textContent = link.download + ' is ready.';
  } catch (error) {
    if (token !== request) return;
    status.classList.add('error');
    status.textContent = error instanceof Error ? error.message : 'Could not read that file.';
  }
}
