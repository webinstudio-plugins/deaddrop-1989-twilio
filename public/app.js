import { RelaySession } from './relay.mjs';
import { PersonaEngine, ALL_CLUES, QUICK_LINES, ENDING_INFO } from './persona-engine.mjs';
import { PayphoneAudio, waveform } from './audio.mjs';
import { icon } from './icons.mjs';
import { $, node, label, button, elapsed, pad, openDialog, showCut, notify } from './ui.mjs';
import { mountMap } from './platform.mjs';
import { createInspector } from './inspector.mjs';
import { createCaseFile } from './case-file.mjs';

// Only Node serves /live. An ordinary page load, including a project subpath,
// requires static files alone. Never probe a Pages host for APIs or sockets.
const live = location.pathname === '/live';
const serverHere = live || performance.getEntriesByType('navigation')[0]?.serverTiming?.some(t => t.name === 'deaddrop');
const audio = new PayphoneAudio(text => { updateAudioIcon(); notify(text); });
const inspector = createInspector();
const dossier = createCaseFile(inspectClue);
const map = $('map');
const renderMap = mountMap(map, inspectPoint);
let state = new PersonaEngine('standby').snapshot();
let meta = { mode: live ? 'server' : 'simulator', status: 'STANDBY', startedAt: null, endedAt: null, callSid: null };
let session, view, demo, tokenTarget, monitor;
let toneUntil = 0, cutUntil = 0;
const canPlay = () => !live && meta.status === 'LIVE' && state.activeEnding === 'NONE';

for (const el of document.querySelectorAll('[data-icon]')) el.replaceWith(icon(el.dataset.icon));
$('closeDialog').onclick = () => $('dialog').close();
$('dialog').addEventListener('click', e => {
  const r = $('dialog').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('dialog').close();
});
$('dialog').addEventListener('close', () => {
  if ($('mapHome')) $('mapHome').replaceWith(map);
});

function navigate() {
  const key = location.hash.slice(1);
  view = ['inspector', 'dossier'].includes(key) ? key : 'console';
  if ($('dialog').open) $('dialog').close();
  for (const link of document.querySelectorAll('[data-view]')) {
    const active = link.dataset.view === view;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    $('view-' + link.dataset.view).hidden = !active;
  }
  if (view === 'inspector') inspector.render();
  if (view === 'dossier') dossier(state, meta);
  if (view === 'console') scrollToLatest();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', navigate);

function inspectClue(clue) {
  const found = state.discoveredClues.includes(clue.id);
  openDialog(clue.title, clue.icon, 'intel', label(found ? 'Intel recovered' : 'Lead · Locked', found ? 'green' : 'amber'),
    node('p', '', found ? clue.detail : clue.hint));
}

function inspectPoint(point) {
  if ($('mapHome')) $('mapHome').replaceWith(map);
  if (point === 'exit') return inspectClue(ALL_CLUES.find(c => c.id === 'SIGNAL_FLARE'));
  if (point === 'gate') return inspectClue(ALL_CLUES.find(c => c.id === 'PLATFORM_GATE'));
  if (point === 'maren') {
    const atExit = ['EXTRACTED', 'GHOST_PROTOCOL'].includes(state.activeEnding);
    const where = atExit ? 'At the Spree exit' : state.gateUnlocked ? 'At the service door' : 'At the payphone behind the kiosk';
    return openDialog('Maren Voss', 'phone', 'contact', label(where),
      node('p', '', 'Courier, East Berlin. She carries a stolen microfiche reel with the names of border informants. Her contact is missing. You have the only open line.'));
  }
  openDialog('Stasi patrol', 'target', 'patrol', label(`${state.patrolMeters} meters from Maren`, 'red'),
    node('p', '', 'Loud orders and wrong tones draw the patrol closer. Kill the lights with 7 or press 0 to hold your breath. If the patrol reaches Maren, the line goes dead.'));
}

$('expandMap').onclick = () => {
  const home = node('div');
  home.id = 'mapHome';
  $('map').before(home);
  openDialog('Alexanderplatz · Platform B', 'target', 'map', $('map'));
};
$('lock').onclick = () => inspectPoint('gate');
$('lights').onclick = () => dial('7');
$('cuts').onclick = () => showCut(state.interruptLog.at(-1));
$('jumpKeys').onclick = () => {
  document.querySelector('.telemetry').scrollIntoView({ block: 'start' });
  $('keypad').firstElementChild.focus({ preventScroll: true });
};
$('jumpVoice').onclick = () => {
  document.querySelector('.voice-panel').scrollIntoView({ block: 'center' });
  $('transcript').focus({ preventScroll: true });
};

const gauges = [
  ['trust', 'Trust', '--green'], ['panic', 'Panic', '--red'],
  ['stealth', 'Stealth', '--gold'], ['patrolMeters', 'Stasi patrol', '--cyan'],
].map(([key, name, tone]) => {
  const meter = node('div', 'meter');
  meter.style.setProperty('--tone', `var(${tone})`);
  const heading = node('div', 'meter-label', name);
  const value = node('b');
  value.id = key;
  heading.append(value);
  const track = node('div', 'track');
  const fill = node('i');
  track.append(fill);
  meter.append(heading, track);
  $('meters').append(meter);
  return () => {
    const distance = key === 'patrolMeters';
    value.textContent = state[key] + (distance ? ' m' : '');
    fill.style.width = state[key] / (distance ? 60 : 100) * 100 + '%';
    if (distance) meter.style.setProperty('--tone', state[key] < 15 ? 'var(--red)' : 'var(--cyan)');
  };
});

const clueKeys = ALL_CLUES.map(clue => {
  const el = button(clue.title, () => inspectClue(clue), '', clue.icon);
  el.dataset.clue = clue.id;
  el.append(icon('lock'));
  $('clues').append(el);
  return () => {
    const found = state.discoveredClues.includes(clue.id);
    el.classList.toggle('found', found);
    el.lastElementChild.replaceWith(icon(found ? 'check' : 'lock'));
    el.setAttribute('aria-label', clue.title + (found ? ', unlocked' : ', locked'));
  };
});

function updateTimer() {
  $('timer').textContent = elapsed(meta.startedAt, meta.endedAt || Date.now());
}
setInterval(updateTimer, 1000);

function renderState() {
  updateTimer();
  const ending = ENDING_INFO[state.activeEnding];
  const ended = meta.status === 'ENDED';
  const status = $('lineStatus');
  status.textContent = ended ? 'Closed' : meta.status === 'LIVE' ? (meta.speaking ? 'Speaking' : 'Connected') : 'Standby';
  status.classList.toggle('green', meta.status === 'LIVE');
  $('stage').textContent = ending ? 'Outcome' : `Stage ${pad(state.stage)} / 04`;
  $('mission').textContent = ending?.title || state.stageLabel;
  [...document.querySelector('.stage-bars').children].forEach((el, i) => el.classList.toggle('active', i < state.stage));
  $('emotion').textContent = state.panic >= 60 ? 'Panicked' : state.trust >= 65 ? 'Resolute' : state.panic < 30 ? 'Steady' : 'Guarded';
  $('emotion').classList.toggle('red', state.panic >= 60);
  $('frequency').textContent = ['148.9 MHz', '143.1 MHz', '146.2 MHz', '151.3 MHz'][state.activeRelayFreq || 0];
  for (const update of [...gauges, ...clueKeys]) update();
  $('clueCount').textContent = `${state.discoveredClues.length} / 6 clues`;
  renderMap(state);
  $('lights').setAttribute('aria-pressed', String(state.lightsOut));
  $('lights').disabled = !canPlay();
  $('lightState').textContent = state.lightsOut ? 'OFF' : 'ON';
  $('lightState').className = state.lightsOut ? 'green' : 'amber';
  $('gateState').textContent = state.gateUnlocked ? 'OPEN' : 'LOCKED';
  $('gateState').className = state.gateUnlocked ? 'green' : 'red';
  $('lock').querySelector('svg').replaceWith(icon(state.gateUnlocked ? 'open' : 'lock'));
  [...$('cipherKeys').querySelectorAll('kbd')].forEach((el, i) => {
    el.classList.toggle('active', state.gateUnlocked || i < state.dtmfBuffer.length);
  });
  for (const key of $('keypad').children) key.disabled = !canPlay();
  $('cuts').disabled = !state.interruptLog.length;
  $('cutCount').textContent = state.interruptLog.length + (state.interruptLog.length === 1 ? ' cut' : ' cuts');
  $('hangup').hidden = live || ended;
  $('orderSlip').hidden = live || ended || state.history.length !== 1;
  $('jumpKeys').hidden = live || ended;
  $('lastReply').textContent = state.history.at(-1)?.content || 'Waiting for a call.';
  $('lastSpeaker').textContent = ending?.title || (ended ? 'Line closed' : 'Maren Voss');
  $('lastReply').parentElement.scrollTop = 0;
  $('actions').hidden = live || ended;
  $('conclusion').hidden = live || !ended;
  $('monitorInfo').hidden = !live;
  if (ended) {
    $('outcome').textContent = ending?.title || 'Mission suspended';
    $('outcomeLabel').textContent = ending ? 'Mission outcome' : 'Line closed';
    stopListening();
  }
  if (live && meta.status !== 'STANDBY') {
    $('monitorStatus').textContent = ended ? 'The call has ended. Waiting for another signed session.'
      : 'Receiving redacted activity from a signed relay session. Payphone controls belong to the caller.';
  }
  if (view === 'dossier') dossier(state, meta);
}

let following = true;
const feed = $('transcript');
const messages = $('messages');
let lastBottom = 0;
let resizeFrame = 0;
const bottom = () => feed.scrollHeight - feed.clientHeight;
function scrollToLatest() {
  following = true;
  lastBottom = bottom();
  feed.scrollTop = lastBottom;
}
feed.addEventListener('scroll', () => {
  if (!feed.clientWidth || resizeFrame) return;
  // While a resize is in flight the scroll range can change before the
  // browser delivers its resize notification. Keep the previous intent.
  if (following && lastBottom !== bottom()) return scrollToLatest();
  following = bottom() - feed.scrollTop < 30;
}, { passive: true });
function maintainPosition() {
  if (following && view === 'console') scrollToLatest();
}
const reflow = new ResizeObserver(maintainPosition);
reflow.observe(feed);
reflow.observe(messages);
window.addEventListener('resize', () => {
  // The layout viewport and its scroll offsets can settle in separate frames.
  // Restore the tail only if the reader was already following it.
  if (!following || view !== 'console') return;
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    maintainPosition();
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      maintainPosition();
    });
  });
});

function createMessage(row) {
  const user = row.role === 'user';
  const el = node('article', 'msg ' + row.role + (row.interrupted ? ' cut' : ''));
  el.dataset.row = row.id;
  const header = node('div', 'msg-head');
  header.append(node('b', '', user ? (live ? 'Caller' : 'You · Handler') : 'Maren Voss'),
    node('time', '', elapsed(meta.startedAt, row.ts)));
  if (row.interrupted) {
    header.append(button('[INTERRUPTED]', () => showCut(state.interruptLog[row.cutId]), 'inspect'));
  }
  if (row.superseded) header.append(node('small', 'muted', 'Stopped'));
  const p = node('p', '', row.content);
  el.append(header, p);
  return el;
}

function renderTranscript(force = false) {
  const atEnd = following;
  if (force) messages.replaceChildren();
  const existing = messages.childElementCount;
  const start = Math.max(0, existing - 1);
  if (existing > 0) messages.lastElementChild.remove();
  for (const item of state.history.slice(start)) messages.append(createMessage(item));
  tokenTarget = messages.lastElementChild?.querySelector('p');
  if (tokenTarget && meta.speaking) tokenTarget.classList.add('cursor');
  if (atEnd || force) scrollToLatest();
}

function observe(event) {
  if (event.kind === 'protocol_frame') {
    inspector.append(event.entry);
    return;
  }
  if (event.kind === 'npc_token') {
    const row = state.history.at(-1);
    if (row?.id !== event.id) return;
    const atEnd = following;
    row.content += event.token;
    tokenTarget.textContent = row.content;
    $('lastReply').textContent = row.content;
    if (atEnd) scrollToLatest();
    if (demo && !live && session.active === demo && row.content.length >= 23 && event.speaking) {
      const target = demo;
      demo = null;
      queueMicrotask(() => { if (session.active === target) interruptDemo(); });
    }
    return;
  }
  if (!event.state) return;
  const initializing = event.kind === 'setup' || event.kind === 'init';
  if (event.frames) inspector.reset(event.frames, event.xml);
  state = event.state;
  const { mode, status, startedAt, endedAt, callSid, speaking } = event;
  meta = { mode, status, startedAt, endedAt, callSid, speaking };
  if (event.kind === 'interrupt') {
    cutUntil = performance.now() + 610;
    audio.cancel();
  }
  if (event.kind === 'relay_error') notify('Relay reported an error. See the wire inspector.');
  if (event.kind === 'init') {
    $('monitorStatus').textContent = event.configured
      ? 'Monitor connected. Waiting for a signed Twilio session.'
      : 'Monitor connected. No live Twilio origin configured. Waiting for a signed test session.';
  }
  renderState();
  renderTranscript(initializing);
  if (!live && meta.status === 'ENDED' && view === 'console' && !$('dialog').open) {
    $('conclusion').scrollIntoView({ block: 'nearest' });
    $('restart').focus({ preventScroll: true });
  }
  if (!live && meta.speaking && session.active) {
    audio.speak(session.active.planned, session.active.row.id);
  }
  if (event.kind === 'npc_done' || initializing) {
    $('spoken').textContent = state.history.at(-1)?.content || '';
  }
}

function begin() {
  demo = null;
  stopListening();
  audio.cancel();
  session = new RelaySession({ observe, tokenDelayMs: 83 });
  inspector.reset([]);
  $('promptInput').value = '';
  const id = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
  session.receive({ type: 'setup', sessionId: 'sim-' + id });
  const first = state.history[0];
  if (audio.voiceOn) audio.speak(first.content, first.id);
}

function interrupt() {
  if (!canPlay()) return;
  const pending = session.active;
  const speech = audio.playing;
  if (!pending && !speech) return;
  const start = speech?.start ?? pending.start;
  const prefix = speech?.prefix ?? pending?.row.content ?? speech.text;
  return session.receive({ type: 'interrupt', utteranceUntilInterrupt: prefix,
    durationUntilInterruptMs: Math.max(0, Math.round(performance.now() - start)) });
}

function transmit(text) {
  if (!canPlay() || !text.trim()) return;
  if (audio.recognition) stopListening();
  demo = null;
  interrupt();
  if (!canPlay()) return;
  session.receive({ type: 'prompt', voicePrompt: text.trim().slice(0, 600), lang: 'en-US', last: true });
  scrollToLatest();
}
function interruptDemo() {
  if (!canPlay()) return;
  demo = null;
  const entry = interrupt();
  if (!entry) {
    // The operator has pressed B while idle. Generate a real turn, then let
    // the token observer fire a protocol interrupt on that specific job.
    transmit('Maren, what can you see from the platform?');
    demo = session.active;
    return;
  }
  transmit('Wait. How close is the patrol?');
  showCut(entry);
}
function dial(digit) {
  if (!canPlay()) return;
  if (audio.recognition) stopListening();
  demo = null;
  interrupt();
  if (!canPlay()) return;
  audio.tone(digit);
  toneUntil = performance.now() + 230;
  session.receive({ type: 'dtmf', digit });
  const key = $('keypad').querySelector(`[data-digit="${digit}"]`);
  key.classList.add('pressed');
  setTimeout(() => key.classList.remove('pressed'), 180);
  scrollToLatest();
}
const names = ['Freq 1','Freq 2','Freq 3','Cipher','JKL','MNO','Lights','TUV','WXYZ','Bell','Silence','Status'];
const letters = ['', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ', '', '+', ''];
[...'123456789*0#'].forEach((digit, i) => {
  const key = button('', () => dial(digit));
  key.dataset.digit = digit;
  key.title = names[i];
  key.setAttribute('aria-label', digit + ' ' + names[i]);
  key.append(node('strong', '', digit));
  if (letters[i]) key.append(node('small', '', letters[i]));
  $('keypad').append(key);
});
for (const line of QUICK_LINES) {
  const el = button(line.label, () => transmit(line.prompt));
  el.title = line.prompt;
  $('quick').append(el);
}
$('promptForm').onsubmit = e => {
  e.preventDefault();
  transmit($('promptInput').value);
  $('promptInput').value = '';
};
$('barge').onclick = interruptDemo;
$('hangup').onclick = () => {
  audio.cancel();
  session.end();
};
$('restart').onclick = begin;
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || view !== 'console' || !canPlay() ||
    $('dialog').open || e.target.matches('input,textarea,[contenteditable]')) return;
  if (e.key.toLowerCase() === 'b') interruptDemo();
  else if (/^[0-9*#]$/.test(e.key)) dial(e.key);
  else return;
  e.preventDefault();
});

function micStatus(active) {
  $('mic').setAttribute('aria-pressed', String(active));
  $('promptInput').placeholder = active ? 'Listening…' : 'Type a message to Maren…';
}
function stopListening() {
  audio.stop();
  micStatus(false);
}
$('mic').disabled = !audio.Recognition;
if (!audio.Recognition) $('mic').title = 'Speech recognition unavailable in this browser';
$('mic').onclick = () => {
  if (audio.recognition) return stopListening();
  interrupt();
  if (canPlay()) audio.listen(transmit, micStatus);
};

function updateAudioIcon() {
  const enabled = audio.voiceOn || audio.tonesOn;
  $('audioButton').replaceChildren(icon(enabled ? 'sound' : 'muted'));
  $('audioButton').classList.toggle('amber', enabled);
}

function soundSettings() {
  function toggle(text, id, checked, available, change) {
    const el = node('label', 'switch', text + (available ? '' : ' · Unavailable'));
    const input = node('input');
    input.type = 'checkbox';
    input.id = id;
    input.checked = checked;
    input.disabled = !available;
    input.onchange = async () => {
      await change(input.checked);
      input.checked = id === 'tts' ? audio.voiceOn : audio.tonesOn;
      updateAudioIcon();
    };
    el.append(input);
    return el;
  }
  openDialog('Sound settings', 'sound', 'sound',
    toggle('Maren’s voice · Browser TTS', 'tts', audio.voiceOn, audio.hasVoice, enabled => {
      audio.voiceOn = enabled;
      if (!enabled) return audio.cancel();
      const row = state.history.findLast(row => row.role === 'assistant');
      if (row) audio.speak(session.active?.planned || row.content, row.id);
    }),
    toggle('Payphone touch tones', 'tones', audio.tonesOn, audio.Context, async enabled => {
      await audio.enableTones(enabled);
      audio.tone('7');
    }),
    node('p', 'muted', 'Sound starts off. The mic uses your browser’s recognition service, which may process audio online. You can always type instead.'));
}
$('audioButton').onclick = soundSettings;
waveform($('waveform'), now => ({ cut: now < cutUntil, tone: now < toneUntil,
  speaking: meta.speaking || audio.playing, ended: meta.status === 'ENDED' }));

function link(text, href) {
  const el = node('a', 'button', text);
  el.href = href;
  if (href.startsWith('#')) el.addEventListener('click', () => $('dialog').close());
  return el;
}
$('mode').onclick = () => {
  const route = live ? link('Open browser simulator', './') : serverHere ? link('Open server monitor', './live')
    : link('Server setup on GitHub', 'https://github.com/webinstudio-plugins/deaddrop-1989-twilio#live-twilio-conversationrelay-server');
  openDialog('Connection mode', 'radio', 'mode',
    label('Browser Payphone Simulator', !live ? 'green' : 'muted'),
    node('p', '', 'Play a local call in this tab. The simulator runs the same relay engine and creates its own frames. It does not dial a phone.'),
    label('Live Twilio ConversationRelay Server', live ? 'green' : 'muted'),
    node('p', '', 'The Node deployment can receive signed Twilio sessions. Its read-only monitor shows redacted activity while a caller speaks or presses keys.'),
    route);
};
function briefing() {
  const hints = [
    'Use Verify cover or say “Sparrow sent me.” Ask about the seal on the reel.',
    'Ask Maren for the cipher. Use keys 1, 2 and 3 to listen in on the underground relays.',
    'Press 4, 7, 2 on the keypad. The middle 7 belongs to the cipher. Press 7 separately to cut the lights.',
    state.trust < 50 ? 'The door is open. Use Verify cover to build trust before giving the order.'
      : 'Order extraction for the Spree route. Try a silent exit or expose the mole for a different outcome.',
  ];
  const outcome = ENDING_INFO[state.activeEnding];
  openDialog('Operation DeadDrop', 'folder', 'brief',
    label('East Berlin · 09 November 1989'),
    node('p', '', 'You’re Maren’s handler. A Stasi patrol is closing on her payphone at Alexanderplatz. Get her and a stolen reel of microfiche through the blast door to the Spree.'),
    label(outcome?.title || 'Your next move', 'green'), node('p', '', outcome?.line || hints[state.stage - 1]),
    label('Voice and keypad'),
    node('p', '', 'Talk, type, or pick a quick reply. Press B to cut Maren off. If she’s quiet, B starts a short exchange and interrupts it. Inspect any [INTERRUPTED] line to see the repair.'),
    node('p', '', 'Use 0 for silence or # for status. The patrol advances on loud orders and bad tones. Time alone won’t hurt you.'),
    link('See all four endings', '#dossier'));
}
$('helpButton').onclick = briefing;
$('objective').onclick = briefing;

async function connectMonitor() {
  $('monitorForm').hidden = true;
  $('monitorStatus').textContent = 'Connecting to the wiretap…';
  try {
    const response = await fetch('./api/health', { cache: 'no-store' });
    if (!response.ok) throw Error();
    if (!(await response.json()).monitorAccess) {
      $('monitorForm').hidden = false;
      $('monitorStatus').textContent = 'Enter the server’s wiretap secret to view the redacted call feed.';
      return;
    }
    const url = new URL('/ws/wiretap', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    monitor = new WebSocket(url);
    monitor.onmessage = event => observe(JSON.parse(event.data));
    monitor.onclose = () => {
      $('lineStatus').textContent = 'Offline';
      $('lineStatus').classList.remove('green');
      $('monitorStatus').textContent = 'Monitor disconnected. Reconnecting…';
      setTimeout(connectMonitor, 3000);
    };
  } catch {
    $('monitorStatus').textContent = 'Monitor unavailable. Check the server and reload.';
  }
}

$('monitorForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const access = $('monitorKey').value;
    $('monitorKey').value = '';
    const res = await fetch('./api/monitor', { method: 'POST', headers: { 'X-Wiretap-Secret': access } });
    if (!res.ok) throw Error();
    await connectMonitor();
  } catch { $('monitorStatus').textContent = 'Monitor access denied. Check the server configuration and key.'; }
};

if (live) {
  $('modeName').textContent = 'Live Twilio ConversationRelay Server';
  $('footerMode').textContent = 'Read-only monitor · Redacted feed';
  $('audioButton').hidden = true;
  renderState();
  connectMonitor();
} else begin();
navigate();
