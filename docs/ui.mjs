import { icon } from './icons.mjs';

export const $ = id => document.getElementById(id);
export const pad = n => String(n).padStart(2, '0');
export const elapsed = (start, end = Date.now()) => {
  const diff = start ? Math.max(0, new Date(end) - new Date(start)) : 0;
  return `${pad(Math.floor(diff / 60000))}:${pad(Math.floor(diff / 1000) % 60)}`;
};
export function node(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}
export function button(label, fn, className = '', glyph) {
  const el = node('button', className, label);
  if (glyph) el.prepend(icon(glyph));
  el.type = 'button';
  el.addEventListener('click', fn);
  return el;
}
export function label(text, tone = '') { return node('div', 'eyebrow ' + tone, text); }

let toastTimer;
export function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3800);
}

export function openDialog(title, glyph, kind, ...content) {
  const dialog = $('dialog');
  $('dialogTitle').replaceChildren(icon(glyph), title);
  $('dialogBody').replaceChildren(...content);
  dialog.dataset.kind = kind;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('closeDialog').focus({ preventScroll: true });
}

export function showCut(entry) {
  if (!entry) return;
  const { before, after, bargeInAbortMs: ms, durationUntilInterruptMs: duration } = entry;
  const stats = node('div', 'repair-stats');
  const latency = ms === null ? 'N/A' : ms.toFixed(3) + ' ms';
  for (const [name, value, color] of [
    ['Cut latency', latency, 'amber'], ['Speech elapsed', duration == null ? 'Unknown' : Math.round(duration) + ' ms', ''],
    ['Panic shift', `${before.panic} → ${after.panic}`, after.panic > before.panic ? 'red' : 'green'],
  ]) {
    const group = node('div');
    group.append(node('small', '', name), node('b', color, value));
    stats.append(group);
  }
  function snippet(kept, text) {
    const box = node('div', 'cut-box' + (kept ? '' : ' lost'));
    const name = label(kept ? 'Retained prefix' : 'Discarded continuation', kept ? 'green' : 'red');
    name.prepend(icon(kept ? 'check' : 'cut'));
    const content = node('pre', '', text ?? '');
    content.id = kept ? 'retained' : 'discarded';
    box.append(name, content);
    if (text === null) box.append(node('small', 'muted', 'The reported speech differs from the planned line. No exact suffix is available.'));
    else if (!text) box.append(node('small', 'muted', kept ? 'Empty prefix' : 'No remaining words'));
    return box;
  }
  const reaction = node('div', 'reaction');
  const face = node('img');
  face.src = './maren.svg';
  face.alt = '';
  const text = node('div');
  text.append(label('Maren’s reaction'), node('p', '', entry.reaction),
    node('small', '', `Trust ${before.trust} → ${after.trust}   /   Patrol ${before.patrolMeters} → ${after.patrolMeters} m`));
  reaction.append(face, text);
  const note = entry.aborted
    ? (ms === 0 ? 'Cut fell below the browser timer’s resolution. ' : '') +
      'Cut latency measures local AbortController cancellation. Network and voice playback time are excluded.'
    : 'Playback was interrupted after the text was sent. No generator was running to abort.';
  openDialog(`Interruption repair / ${pad(entry.id + 1)}`, 'cut', 'repair', stats,
    snippet(true, entry.utteranceUntilInterrupt), snippet(false, entry.discardedContinuation),
    reaction, node('p', 'repair-note', note));
}

export function renderJSON(target, value) {
  const fragment = document.createDocumentFragment();
  const source = JSON.stringify(value, null, 2);
  let pos = 0;
  for (const token of source.matchAll(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/g)) {
    fragment.append(source.slice(pos, token.index));
    pos = token.index + token[0].length;
    const type = source[pos] === ':' ? 'key' : token[0][0] === '"' ? 'string' : 'primitive';
    fragment.append(node('span', 'json-' + type, token[0]));
  }
  fragment.append(source.slice(pos));
  target.replaceChildren(fragment);
}
