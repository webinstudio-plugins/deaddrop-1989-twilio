import { buildDossier, canonicalJSON, verifyDossier } from './dossier.mjs';
import { ALL_CLUES, ENDING_INFO } from './persona-engine.mjs';
import { icon } from './icons.mjs';
import { $, node, button, elapsed, showCut, openDialog, renderJSON } from './ui.mjs';

const tones = { setup: 'green', dtmf: 'amber', prompt: 'cyan', interrupt: 'red', clue: 'green',
  blocked: 'red', error: 'red', ending: 'amber' };
const eventNames = { setup: 'Contact', dtmf: 'DTMF', prompt: 'Handler', interrupt: 'Barge-in',
  clue: 'Intel', blocked: 'Rejected', error: 'Relay error', ending: 'Outcome', end: 'End' };

export function createCaseFile(inspectClue) {
  let current, revision = 0;
  const verdict = (text, tone) => {
    $('verdict').textContent = text;
    $('verdict').className = tone;
  };

  async function check(simulate) {
    const data = current;
    if (!data) return;
    const test = simulate ? { ...data, telemetry: { ...data.telemetry, trust: (data.telemetry.trust + 1) % 101 } } : data;
    const ok = await verifyDossier(canonicalJSON(test));
    if (data !== current) return;
    if (simulate) verdict(ok ? 'Unexpected match on edited copy.' : 'Tamper detected. Changed trust on a copy. Original intact.', 'red');
    else verdict(ok ? 'Verified. The checksum matches this dossier.' : 'Checksum mismatch.', ok ? 'green' : 'red');
  }

  $('verify').onclick = () => check(false);
  $('tamper').onclick = () => check(true);
  $('loadFile').onclick = () => $('dossierFile').click();
  $('dossierFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    let message;
    try {
      if (file.size > 4 * 1024 * 1024) message = 'Choose an export under 4 MB.';
      else message = (await verifyDossier(await file.text())) ? 'Verified. This file matches its SHA-256 checksum.'
        : 'Checksum mismatch or invalid dossier file.';
    } catch { message = 'Unable to read the file.'; }
    openDialog('File verification', 'shield', 'verification', node('strong', '', file.name), node('p', '', message),
      node('p', 'muted', 'Checked locally. This did not replace your current mission.'));
  };
  $('export').onclick = () => {
    if (!current) return;
    const a = node('a');
    const url = URL.createObjectURL(new Blob([canonicalJSON(current)], { type: 'application/json' }));
    a.href = url;
    a.download = 'deaddrop-1989-dossier.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('print').onclick = () => window.print();

  function updateBrief(data) {
    const { telemetry: t } = data;
    const lines = [
      node('h2', '', 'Mission record'),
      node('p', '', `Alexanderplatz · East Berlin · 09 November 1989 / ${data.source === 'simulator' ? 'Browser Payphone Simulator' : 'Live Twilio ConversationRelay Server'}`),
      node('p', '', `${data.status} / ${data.outcome} / ${data.callSid || 'Standby'} / ${data.callerParty}`),
      node('p', '', `Trust ${t.trust} • Panic ${t.panic} • Stealth ${t.stealth} • Patrol ${t.patrolMeters} m`),
    ];
    for (const clue of data.discoveredClues) lines.push(node('p', '', `${clue.title} — ${clue.detail}`));
    lines.push(node('h2', '', 'Mission timeline'));
    for (const item of data.timeline) lines.push(node('p', '', `${elapsed(data.startedAt, item.ts)}  ${eventNames[item.type]} / ${item.label}`));
    lines.push(node('h2', '', 'Redacted transcript'));
    for (const row of data.transcript) {
      const name = row.role === 'assistant' ? 'Maren' : 'Handler';
      lines.push(node('p', '', `${elapsed(data.startedAt, row.ts)}  ${name} / ${row.content}${row.interrupted ? ' [INTERRUPTED]' : ''}`));
    }
    $('printReport').replaceChildren(...lines);
  }

  function renderStory(state, meta) {
    $('eventCount').textContent = `${state.events.length} events`;
    $('timeline').replaceChildren(...state.events.map(item => {
      const li = node('li', tones[item.type] || 'muted');
      const title = node('div', 'eyebrow ' + (tones[item.type] || ''), eventNames[item.type]);
      title.prepend(node('time', '', elapsed(meta.startedAt, item.ts)));
      li.append(title);
      if (item.type === 'interrupt') {
        li.append(button('Inspect cut ' + (item.cutId + 1), () => showCut(state.interruptLog[item.cutId]), 'plain'));
      } else li.append(node('p', '', item.label));
      return li;
    }));
    $('intelTotal').textContent = `${state.discoveredClues.length} / 6`;
    $('intelList').replaceChildren(...ALL_CLUES.map(clue => {
      const found = state.discoveredClues.includes(clue.id);
      const el = button(clue.title, () => inspectClue(clue), found ? 'plain found' : 'plain', found ? 'check' : 'lock');
      el.setAttribute('aria-label', clue.title + (found ? ', unlocked' : ', locked'));
      return el;
    }));
    $('endings').replaceChildren(...Object.entries(ENDING_INFO).map(([id, info]) => {
      const div = node('div', 'ending' + (id === state.activeEnding ? ' reached' : ''));
      const copy = node('div');
      div.dataset.ending = id;
      copy.append(node('h3', '', info.title), node('small', '', info.route));
      div.append(icon(info.icon), copy);
      return div;
    }));
  }

  function controls(disabled) {
    for (const id of ['verify', 'tamper', 'export', 'print']) $(id).disabled = disabled;
  }

  return async (state, meta) => {
    const v = ++revision;
    renderStory(state, meta);
    controls(true);
    current = null;
    try {
      const dossier = await buildDossier(state, meta);
      if (v !== revision) return;
      current = dossier;
      $('hash').textContent = dossier.checksum;
      verdict('Compare the export with its stored checksum.', 'muted');
      renderJSONPreview(dossier);
      updateBrief(dossier);
      controls(false);
    } catch {
      if (v !== revision) return;
      $('hash').textContent = 'Unavailable';
      $('dossierPreview').textContent = '';
      verdict('Checksum unavailable. Use HTTPS or localhost for Web Crypto.', 'red');
    }
  };
}

// A readable preview on screen. Only the download uses compact, sorted bytes.
function renderJSONPreview(dossier) {
  const { callerParty, calledParty, callSid, outcome, ...rest } = dossier;
  const preview = { callerParty, calledParty, callSid, outcome, ...rest };
  renderJSON($('dossierPreview'), preview);
}
