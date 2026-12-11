(() => {
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let relayWs = null;
  let wiretapWs = null;
  let sessionId = `sim-${Date.now()}`;
  let callActive = false;
  let npcSpeaking = false;
  let currentNpcStreamBuffer = '';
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

  function renderClues(allClues, discoveredIds) {
    el.cluesGrid.innerHTML = '';
    for (const clue of allClues) {
      const found = discoveredIds.includes(clue.id);
      const div = document.createElement('div');
      div.className = `clue-chip${found ? ' found' : ''}`;
      div.innerHTML = `<strong>${clue.code} · ${clue.title}</strong><span>${
        found ? clue.detail : 'SIGNAL ENCRYPTED — PROBE OR SCAN RELAYS'
      }</span>`;
      el.cluesGrid.appendChild(div);
    }
    el.clueProgressLabel.textContent = `${discoveredIds.length} / ${allClues.length} CLUES`;
  }

  function renderState(state) {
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
    for (const item of state.history || []) {
      const div = document.createElement('div');
      div.className = `msg ${item.role}${item.interrupted ? ' interrupted' : ''}`;
      const who = item.role === 'user' ? 'HANDLER (YOU)' : 'MAREN VOSS';
      div.innerHTML = `<div class="msg-meta">${who}${
        item.interrupted ? ' · <span class="interrupt-badge">BARGE-IN TRUNCATED</span>' : ''
      }</div><div>${escapeHtml(item.content)}</div>`;
      el.transcriptFeed.appendChild(div);
    }
    el.transcriptFeed.scrollTop = el.transcriptFeed.scrollHeight;
  }

  function appendFrame(entry) {
    const row = document.createElement('div');
    row.className = 'frame-row';
    const cls = entry.direction === 'IN' ? 'dir-in' : 'dir-out';
    row.innerHTML = `<span class="${cls}">[${entry.direction}]</span> <strong>${escapeHtml(
      entry.type
    )}</strong> ${escapeHtml(JSON.stringify(entry.payload))}`;
    el.frameInspector.prepend(row);
    while (el.frameInspector.children.length > 40) {
      el.frameInspector.lastElementChild.remove();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function connectWiretap() {
    wiretapWs = new WebSocket(`${wsProto}//${location.host}/ws/wiretap`);
    wiretapWs.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.kind === 'init') {
        renderState(msg.state);
        (msg.frames || []).forEach(appendFrame);
      } else if (msg.kind === 'protocol_frame') {
        appendFrame(msg.entry);
      } else if (msg.kind === 'setup' || msg.kind === 'state_update') {
        renderState(msg.state);
      } else if (msg.kind === 'npc_token') {
        npcSpeaking = true;
        el.interruptBtn.disabled = false;
        el.audioStateLabel.textContent = 'MAREN TRANSMITTING // VOICE STREAM';
      } else if (msg.kind === 'npc_done') {
        npcSpeaking = false;
        el.audioStateLabel.textContent = 'CARRIER OPEN // AWAITING HANDLER';
        renderState(msg.state);
      } else if (msg.kind === 'interrupt') {
        npcSpeaking = false;
        bargeInFlashUntil = performance.now() + 700;
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        el.abortLatencyLabel.textContent = `BARGE-IN: ${msg.entry.bargeInAbortMs}ms`;
        el.audioStateLabel.textContent = `INTERRUPTED: "${msg.entry.reaction}"`;
        renderState(msg.state);
      }
    });
    wiretapWs.addEventListener('close', () => setTimeout(connectWiretap, 1500));
  }

  function startCall() {
    sessionId = `sim-${Date.now()}`;
    relayWs = new WebSocket(`${wsProto}//${location.host}/ws`);
    relayWs.addEventListener('open', () => {
      callActive = true;
      callSeconds = 0;
      clearInterval(callTimerHandle);
      callTimerHandle = setInterval(() => {
        callSeconds += 1;
        const mm = String(Math.floor(callSeconds / 60)).padStart(2, '0');
        const ss = String(callSeconds % 60).padStart(2, '0');
        el.callTimer.textContent = `${mm}:${ss}`;
      }, 1000);

      el.wsStatusPill.textContent = 'RELAY: LIVE';
      el.startCallBtn.disabled = true;
      el.endCallBtn.disabled = false;
      el.interruptBtn.disabled = false;

      relayWs.send(JSON.stringify({ type: 'setup', callSid: sessionId, reset: true }));
    });

    relayWs.addEventListener('message', (ev) => {
      const frame = JSON.parse(ev.data);
      if (frame.type === 'text') {
        currentNpcStreamBuffer += frame.token || '';
        if (frame.last) {
          speakText(currentNpcStreamBuffer);
          currentNpcStreamBuffer = '';
        }
      }
    });

    relayWs.addEventListener('close', () => {
      callActive = false;
      clearInterval(callTimerHandle);
      el.wsStatusPill.textContent = 'RELAY: STANDBY';
      el.startCallBtn.disabled = false;
      el.endCallBtn.disabled = true;
      el.interruptBtn.disabled = true;
    });
  }

  function ensureCallReady(cb) {
    if (relayWs && relayWs.readyState === WebSocket.OPEN) return cb();
    startCall();
    relayWs.addEventListener('open', () => cb(), { once: true });
  }

  function sendVoicePrompt(text) {
    if (!text.trim()) return;
    ensureCallReady(() => {
      currentNpcStreamBuffer = '';
      relayWs.send(
        JSON.stringify({
          type: 'prompt',
          voicePrompt: text.trim(),
          tokenDelayMs: 32,
        })
      );
    });
  }

  el.startCallBtn.addEventListener('click', startCall);

  el.endCallBtn.addEventListener('click', () => {
    if (relayWs && relayWs.readyState === WebSocket.OPEN) {
      relayWs.send(JSON.stringify({ type: 'end' }));
      relayWs.close();
    }
  });

  el.interruptBtn.addEventListener('click', () => {
    if (!relayWs || relayWs.readyState !== WebSocket.OPEN) return;
    relayWs.send(
      JSON.stringify({
        type: 'interrupt',
        utteranceUntilInterrupt: currentNpcStreamBuffer.trim(),
      })
    );
    currentNpcStreamBuffer = '';
  });

  el.promptForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = el.promptInput.value;
    el.promptInput.value = '';
    sendVoicePrompt(val);
  });

  document.querySelectorAll('.quick-btn').forEach((btn) => {
    btn.addEventListener('click', () => sendVoicePrompt(btn.dataset.prompt));
  });

  el.keypadGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('.dtmf-key');
    if (!btn) return;
    const digit = btn.dataset.digit;
    ensureCallReady(() => {
      relayWs.send(JSON.stringify({ type: 'dtmf', digit }));
    });
  });

  // Web Speech API Push-to-Talk Mic
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      sendVoicePrompt(transcript);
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
  el.dossierBtn.addEventListener('click', async () => {
    const res = await fetch('/api/dossier');
    const data = await res.json();
    el.dossierPreview.textContent = JSON.stringify(data, null, 2);
    el.dossierModal.showModal();
  });
  el.closeModalBtn.addEventListener('click', () => el.dossierModal.close());

  connectWiretap();
})();
