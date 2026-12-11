import { PersonaEngine } from './persona-engine.mjs';

let sessionId = `sim-${Date.now()}`;
let engine = new PersonaEngine(sessionId);
let callActive = false;
let callStatus = 'ACTIVE';
let npcSpeaking = false;
let currentNpcStreamBuffer = '';
let activeAbort = null;
let callSeconds = 0;
let callTimerHandle = null;
let bargeInFlashUntil = 0;

const el = {
  wsStatusPill: document.getElementById('wsStatusPill'),
  stagePill: document.getElementById('stagePill'),
  callTimer: document.getElementById('callTimer'),
  startCallBtn: document.getElementById('startCallBtn'),
  interruptBtn: document.getElementById('interruptBtn'),
  endCallBtn: document.getElementById('endCallBtn'),
  promptForm: document.getElementById('promptForm'),
  promptInput: document.getElementById('promptInput'),
  ttsToggle: document.getElementById('ttsToggle'),
  micBtn: document.getElementById('micBtn'),
  keypadGrid: document.getElementById('keypadGrid'),
  dtmfBufferLabel: document.getElementById('dtmfBufferLabel'),
  valTrust: document.getElementById('valTrust'),
  valPanic: document.getElementById('valPanic'),
  valStealth: document.getElementById('valStealth'),
  valPatrol: document.getElementById('valPatrol'),
  barTrust: document.getElementById('barTrust'),
  barPanic: document.getElementById('barPanic'),
  barStealth: document.getElementById('barStealth'),
  barPatrol: document.getElementById('barPatrol'),
  floodlightCone: document.getElementById('floodlightCone'),
  blastDoorRect: document.getElementById('blastDoorRect'),
  blastDoorText: document.getElementById('blastDoorText'),
  patrolMarker: document.getElementById('patrolMarker'),
  mapStatusBadges: document.getElementById('mapStatusBadges'),
  transcriptFeed: document.getElementById('transcriptFeed'),
  interruptCountLabel: document.getElementById('interruptCountLabel'),
  cluesGrid: document.getElementById('cluesGrid'),
  clueProgressLabel: document.getElementById('clueProgressLabel'),
  endingsGrid: document.getElementById('endingsGrid'),
  endingBanner: document.getElementById('endingBanner'),
  frameInspector: document.getElementById('frameInspector'),
  audioStateLabel: document.getElementById('audioStateLabel'),
  abortLatencyLabel: document.getElementById('abortLatencyLabel'),
  dossierBtn: document.getElementById('dossierBtn'),
  dossierModal: document.getElementById('dossierModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  dossierPreview: document.getElementById('dossierPreview'),
  waveformCanvas: document.getElementById('waveformCanvas'),
};

function redactPII(text) {
  return String(text || '')
    .replace(/\+\d{7,15}/g, '[REDACTED_E164]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/\b(AC|SK)[a-f0-9]{32}\b/gi, '[REDACTED_TWILIO_ID]');
}

// Animated CRT Phosphor Waveform
const ctx = el.waveformCanvas.getContext('2d');
let wavePhase = 0;
function drawWaveform() {
  const w = el.waveformCanvas.width;
  const h = el.waveformCanvas.height;
  ctx.fillStyle = '#060907';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#122118';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  const now = performance.now();
  const isFlash = now < bargeInFlashUntil;
  const amp = isFlash ? 26 : npcSpeaking ? 21 : callActive ? 5 : 2;
  ctx.strokeStyle = isFlash ? '#ef4444' : npcSpeaking ? '#10b981' : '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();

  for (let x = 0; x < w; x += 3) {
    const env = Math.sin((x / w) * Math.PI);
    const y =
      h / 2 +
      Math.sin(x * 0.045 + wavePhase) * amp * env +
      Math.cos(x * 0.11 - wavePhase * 1.7) * (amp * 0.35) * env;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  wavePhase += npcSpeaking ? 0.24 : 0.06;
  requestAnimationFrame(drawWaveform);
}
requestAnimationFrame(drawWaveform);

function speakText(text) {
  if (!el.ttsToggle.checked || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  utt.rate = 1.05;
  utt.pitch = 1.0;
  window.speechSynthesis.speak(utt);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderClues(allClues, discoveredIds) {
  el.cluesGrid.innerHTML = '';
  for (const clue of allClues) {
    const found = discoveredIds.includes(clue.id);
    const div = document.createElement('div');
    div.className = `clue-chip${found ? ' found' : ''}`;
    div.innerHTML = `<strong>${escapeHtml(clue.code)} · ${escapeHtml(clue.title)}</strong><span>${
      escapeHtml(found ? clue.detail : 'SIGNAL ENCRYPTED — PROBE OR SCAN RELAYS')
    }</span>`;
    el.cluesGrid.appendChild(div);
  }
  el.clueProgressLabel.textContent = `${discoveredIds.length} / ${allClues.length} CLUES`;
}

function renderState(state, streamingOverride = null) {
  if (!state) return;
  el.valTrust.textContent = `${state.trust}%`;
  el.barTrust.style.width = `${state.trust}%`;

  el.valPanic.textContent = `${state.panic}%`;
  el.barPanic.style.width = `${state.panic}%`;

  el.valStealth.textContent = `${state.stealth}%`;
  el.barStealth.style.width = `${state.stealth}%`;

  el.valPatrol.textContent = `${state.patrolMeters}m`;
  el.barPatrol.style.width = `${Math.round((state.patrolMeters / 60) * 100)}%`;

  el.stagePill.textContent = state.stageLabel.toUpperCase();
  el.dtmfBufferLabel.textContent = `SEQ: ${state.dtmfBuffer || '---'}`;
  el.interruptCountLabel.textContent = `INTERRUPTS: ${state.interruptLog.length}`;

  // Update U-Bahn Tactical SVG
  el.floodlightCone.setAttribute(
    'fill',
    state.lightsOut ? 'rgba(245, 158, 11, 0.02)' : 'rgba(245, 158, 11, 0.16)'
  );
  el.blastDoorRect.setAttribute('fill', state.gateUnlocked ? '#0b3526' : '#3a1212');
  el.blastDoorRect.setAttribute('stroke', state.gateUnlocked ? '#10b981' : '#ef4444');
  el.blastDoorText.setAttribute('fill', state.gateUnlocked ? '#10b981' : '#ef4444');
  el.blastDoorText.textContent = state.gateUnlocked ? 'DOOR OPEN' : 'DOOR LOCKED';

  const patrolX = Math.round(145 + (state.patrolMeters / 60) * 375);
  el.patrolMarker.setAttribute('transform', `translate(${patrolX}, 107)`);

  el.mapStatusBadges.textContent = `FLOODLIGHTS: ${
    state.lightsOut ? 'OUT' : 'ON'
  } · BLAST DOOR: ${state.gateUnlocked ? 'OPEN' : 'LOCKED'}`;

  renderClues(state.allClues || [], state.discoveredClues || []);

  // Endings
  el.endingBanner.textContent =
    state.activeEnding === 'NONE' ? 'ACTIVE MISSION' : `OUTCOME: ${state.activeEnding}`;
  for (const card of el.endingsGrid.querySelectorAll('.ending-card')) {
    card.classList.toggle('active', card.dataset.ending === state.activeEnding);
  }

  // Transcript
  el.transcriptFeed.innerHTML = '';
  const items = state.history || [];
  items.forEach((item, idx) => {
    const isStreamingLast =
      streamingOverride !== null && idx === items.length - 1 && item.role === 'assistant';
    const content = isStreamingLast ? streamingOverride : item.content;
    const div = document.createElement('div');
    div.className = `msg ${item.role}${item.interrupted ? ' interrupted' : ''}`;
    const who = item.role === 'user' ? 'HANDLER (YOU)' : 'MAREN VOSS';
    div.innerHTML = `<div class="msg-meta">${who}${
      item.interrupted ? ' · <span class="interrupt-badge">BARGE-IN TRUNCATED</span>' : ''
    }</div><div>${escapeHtml(content)}</div>`;
    el.transcriptFeed.appendChild(div);
  });
  el.transcriptFeed.scrollTop = el.transcriptFeed.scrollHeight;
}

function appendFrame(direction, frame) {
  const row = document.createElement('div');
  row.className = 'frame-row';
  const cls = direction === 'IN' ? 'dir-in' : 'dir-out';
  row.innerHTML = `<span class="${cls}">[${direction}]</span> <strong>${escapeHtml(
    frame?.type || 'unknown'
  )}</strong> ${escapeHtml(JSON.stringify(frame))}`;
  el.frameInspector.prepend(row);
  while (el.frameInspector.children.length > 40) {
    el.frameInspector.lastElementChild.remove();
  }
}

function abortActiveStream() {
  if (activeAbort) {
    activeAbort.abort('barge-in');
    activeAbort = null;
  }
}

function startCall() {
  abortActiveStream();
  sessionId = `sim-${Date.now()}`;
  engine = new PersonaEngine(sessionId);
  callActive = true;
  callStatus = 'LIVE';
  npcSpeaking = false;
  currentNpcStreamBuffer = '';
  callSeconds = 0;

  clearInterval(callTimerHandle);
  callTimerHandle = setInterval(() => {
    callSeconds += 1;
    const mm = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const ss = String(callSeconds % 60).padStart(2, '0');
    el.callTimer.textContent = `${mm}:${ss}`;
  }, 1000);

  el.wsStatusPill.textContent = 'RELAY: LIVE (BROWSER)';
  el.startCallBtn.disabled = true;
  el.endCallBtn.disabled = false;
  el.interruptBtn.disabled = false;
  el.audioStateLabel.textContent = 'CARRIER OPEN // AWAITING HANDLER';
  el.abortLatencyLabel.textContent = 'BARGE-IN: READY';

  appendFrame('IN', { type: 'setup', callSid: sessionId, reset: true });
  renderState(engine.snapshot());
}

function endCall() {
  if (!callActive) return;
  abortActiveStream();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  appendFrame('IN', { type: 'end' });
  callActive = false;
  callStatus = 'ENDED';
  npcSpeaking = false;
  clearInterval(callTimerHandle);
  el.wsStatusPill.textContent = 'RELAY: STANDBY';
  el.startCallBtn.disabled = false;
  el.endCallBtn.disabled = true;
  el.interruptBtn.disabled = true;
  el.audioStateLabel.textContent = 'CARRIER IDLE // 300-3400 HZ';
}

function ensureCallReady() {
  if (!callActive) startCall();
}

async function sendVoicePrompt(text) {
  const cleaned = text.trim();
  if (!cleaned) return;
  ensureCallReady();
  abortActiveStream();

  const frame = {
    type: 'prompt',
    voicePrompt: cleaned,
    tokenDelayMs: 32,
  };
  appendFrame('IN', frame);

  const ac = new AbortController();
  activeAbort = ac;
  currentNpcStreamBuffer = '';

  const res = engine.processTurn(cleaned);
  const tokens = res.text.split(/(\s+)/).filter(Boolean);

  npcSpeaking = true;
  el.interruptBtn.disabled = false;
  el.audioStateLabel.textContent = 'MAREN TRANSMITTING // VOICE STREAM';

  for (const token of tokens) {
    if (ac.signal.aborted) return;
    currentNpcStreamBuffer += token;
    appendFrame('OUT', { type: 'text', token, last: false });
    renderState(engine.snapshot(), currentNpcStreamBuffer);
    await new Promise((resolve) => {
      const t = setTimeout(resolve, frame.tokenDelayMs);
      ac.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true }
      );
    });
  }

  if (ac.signal.aborted || activeAbort !== ac) return;
  activeAbort = null;
  npcSpeaking = false;
  appendFrame('OUT', { type: 'text', token: '', last: true });
  el.audioStateLabel.textContent = 'CARRIER OPEN // AWAITING HANDLER';
  renderState(engine.snapshot());
  speakText(currentNpcStreamBuffer);
  currentNpcStreamBuffer = '';
}

function triggerInterrupt() {
  if (!callActive) return;
  const t0 = performance.now();
  const frame = {
    type: 'interrupt',
    utteranceUntilInterrupt: currentNpcStreamBuffer.trim(),
  };
  appendFrame('IN', frame);
  abortActiveStream();
  const abortElapsed = Math.max(0.05, performance.now() - t0);
  const entry = engine.handleInterrupt({
    utteranceUntilInterrupt: frame.utteranceUntilInterrupt,
    bargeInAbortMs: abortElapsed,
  });
  currentNpcStreamBuffer = '';
  npcSpeaking = false;
  bargeInFlashUntil = performance.now() + 700;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  el.abortLatencyLabel.textContent = `BARGE-IN: ${entry.bargeInAbortMs}ms`;
  el.audioStateLabel.textContent = `INTERRUPTED: "${entry.reaction}"`;
  renderState(engine.snapshot());
}

function sendDtmf(digit) {
  ensureCallReady();
  abortActiveStream();
  appendFrame('IN', { type: 'dtmf', digit });
  const result = engine.handleDtmf(digit);
  appendFrame('OUT', { type: 'text', token: result.text, last: true });
  npcSpeaking = false;
  el.audioStateLabel.textContent = 'CARRIER OPEN // AWAITING HANDLER';
  renderState(result.state);
  speakText(result.text);
}

function buildDossier() {
  const snap = engine.snapshot();
  return {
    classification: 'TOP SECRET // STASI-WIRETAP-1989',
    operation: 'DEAD-DROP-ALEXANDERPLATZ',
    generatedAt: new Date().toISOString(),
    sessionId: redactPII(sessionId),
    callSid: callActive || snap.turnCount > 0 ? redactPII(sessionId) : 'SIMULATOR-LOCAL',
    callerParty: '[REDACTED_E164]',
    calledParty: '[REDACTED_E164]',
    status: callStatus,
    outcome: snap.activeEnding,
    telemetry: {
      trust: snap.trust,
      panic: snap.panic,
      stealth: snap.stealth,
      patrolMeters: snap.patrolMeters,
      stage: snap.stage,
      stageLabel: snap.stageLabel,
      turnCount: snap.turnCount,
      contradictionsCaught: snap.contradictionsCaught,
      lightsOut: snap.lightsOut,
      gateUnlocked: snap.gateUnlocked,
    },
    discoveredClues: snap.allClues.filter((c) => snap.discoveredClues.includes(c.id)),
    interruptTelemetry: snap.interruptLog.map((item) => ({
      ...item,
      utteranceUntilInterrupt: redactPII(item.utteranceUntilInterrupt),
    })),
    transcript: snap.history.map((msg) => ({
      role: msg.role,
      interrupted: Boolean(msg.interrupted),
      content: redactPII(msg.content),
    })),
  };
}

el.startCallBtn.addEventListener('click', startCall);
el.endCallBtn.addEventListener('click', endCall);
el.interruptBtn.addEventListener('click', triggerInterrupt);

el.promptForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = el.promptInput.value;
  el.promptInput.value = '';
  void sendVoicePrompt(val);
});

document.querySelectorAll('.quick-btn').forEach((btn) => {
  btn.addEventListener('click', () => void sendVoicePrompt(btn.dataset.prompt));
});

el.keypadGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.dtmf-key');
  if (!btn) return;
  sendDtmf(btn.dataset.digit);
});

// Web Speech API Push-to-Talk Mic
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRec) {
  const rec = new SpeechRec();
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    void sendVoicePrompt(transcript);
    el.micBtn.textContent = 'MIC: PUSH TO TALK';
  };
  rec.onerror = () => {
    el.micBtn.textContent = 'MIC: PUSH TO TALK';
  };
  el.micBtn.addEventListener('click', () => {
    el.micBtn.textContent = 'LISTENING...';
    rec.start();
  });
} else {
  el.micBtn.disabled = true;
  el.micBtn.textContent = 'MIC UNAVAILABLE';
}

// Dossier Modal
el.dossierBtn.addEventListener('click', () => {
  el.dossierPreview.textContent = JSON.stringify(buildDossier(), null, 2);
  el.dossierModal.showModal();
});
el.closeModalBtn.addEventListener('click', () => el.dossierModal.close());

// Initial hydration without any network calls
renderState(engine.snapshot());
