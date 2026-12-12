import { $, node, button, elapsed, notify, renderJSON } from './ui.mjs';
import { buildTwiML } from './twiml.mjs';

const types = ['all', 'setup', 'prompt', 'text', 'interrupt', 'dtmf', 'end', 'error'];
const hues = { setup: 'amber', text: 'green', prompt: 'cyan', dtmf: 'amber', interrupt: 'red', error: 'red' };

function summary(f) {
  switch (f.type) {
    case 'text': return JSON.stringify(f.token) + (f.last ? ' · last' : '');
    case 'interrupt': return JSON.stringify(f.utteranceUntilInterrupt);
    case 'dtmf': return 'Key ' + f.digit;
    case 'setup': return f.sessionId || f.callSid || 'Session opened';
    case 'prompt': return String(f.voicePrompt) + (f.last === false ? ' · interim' : '');
    case 'error': return f.description || 'Relay error';
    case 'end': return 'Session closed';
    default: return 'View JSON';
  }
}

export function createInspector() {
  const table = $('frameRows');
  let frames = [], selected = null, selectedRow = null, filter = 'all', follow = true;
  const visible = () => !$('view-inspector').hidden;
  const matches = entry => filter === 'all' || entry.type === filter;
  function setFollow(value) {
    follow = value;
    $('follow').setAttribute('aria-pressed', String(value));
  }

  function select(row, entry) {
    selectedRow?.setAttribute('aria-selected', 'false');
    selectedRow = row;
    selected = entry;
    row?.setAttribute('aria-selected', 'true');
    $('frameTitle').textContent = entry ? `#${entry.id} · ${entry.direction}` : '';
    $('copyFrame').disabled = !entry;
    if (entry) renderJSON($('frameJSON'), entry.payload);
    else $('frameJSON').textContent = 'Waiting for a frame…';
  }

  function addRow(entry, followRow = false) {
    const { type, direction, id, payload } = entry;
    const row = node('tr');
    const typeCell = node('td');
    typeCell.append(node('button', hues[type], type));
    row.dataset.id = id;
    row.append(node('td', '', String(id).padStart(3, '0')),
      node('td', '', elapsed(frames[0].ts, entry.ts)),
      node('td', direction === 'IN' ? 'cyan' : 'green', direction),
      typeCell, node('td', '', summary(payload)));
    row.onclick = () => { setFollow(false); select(row, entry); };
    table.prepend(row);
    if (followRow) {
      select(row, entry);
      $('frameScroll').scrollTop = 0;
    }
  }

  function count() {
    $('frameCount').textContent = `${table.childElementCount} / ${frames.length} frames`;
    $('noFrames').hidden = !!table.childElementCount;
  }

  function render() {
    const entries = frames.filter(matches);
    table.replaceChildren();
    for (const entry of entries) addRow(entry);
    const active = (!follow && entries.includes(selected)) ? selected : entries.at(-1);
    select(table.querySelector(`[data-id="${active?.id}"]`), active);
    count();
    if (follow) $('frameScroll').scrollTop = 0;
    else if (active) selectedRow.scrollIntoView({ block: 'nearest' });
    for (const el of $('filters').children) el.setAttribute('aria-pressed', String(el.dataset.type === filter));
  }

  for (const name of types) {
    const el = button(name === 'all' ? 'All' : name, () => {
      filter = name;
      setFollow(true);
      render();
    });
    el.dataset.type = name;
    $('filters').append(el);
  }
  $('follow').onclick = () => {
    setFollow(!follow);
    if (follow) render();
  };
  $('twiml').textContent = buildTwiML('wss://your-host.example/ws');
  for (const [source, control] of [['frameJSON', 'copyFrame'], ['twiml', 'copyXML']]) {
    $(control).onclick = async () => {
      try {
        await navigator.clipboard.writeText($(source).textContent);
        notify('Copied to clipboard.');
      } catch { notify('Select the text and use your browser’s Copy command.'); }
    };
  }

  return {
    render,
    reset(entries, xml) {
      frames = [...entries];
      selected = null;
      filter = 'all';
      setFollow(true);
      if (xml) {
        $('xmlSource').textContent = 'Server configuration';
        $('twiml').textContent = xml;
      }
      if (visible()) render();
    },
    append(entry) {
      frames.push(entry);
      if (visible()) {
        if (matches(entry)) addRow(entry, follow);
        count();
      }
    },
  };
}
