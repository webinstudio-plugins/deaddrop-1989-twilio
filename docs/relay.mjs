import { PersonaEngine } from './persona-engine.mjs';
import { GREETING } from './twiml.mjs';
import { redact, redactPII, redactSnapshot, buildDossier } from './dossier.mjs';

const date = () => new Date().toISOString();
const isText = (s, max) => typeof s === 'string' && s.length <= max;
const safeId = id => isText(id, 96) && /^[\w.-]+$/.test(id) ? id : null;

// Keep a single listener while a delay is outstanding. Cancellation resolves it
// synchronously, then the ownership check suppresses the pending continuation.
function wait(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancelled);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancelled, { once: true });
    function cancelled() {
      clearTimeout(timer);
      resolve();
    }
  });
}

export class RelaySession {
  constructor({ mode = 'simulator', greeting = GREETING, send = () => {}, observe = () => {},
    tokenDelayMs = 32, generate = null } = {}) {
    Object.assign(this, { mode, greeting, send, observe, tokenDelayMs, generate });
    this.engine = new PersonaEngine('standby');
    this.status = 'STANDBY';
    this.active = this.playback = this.startedAt = this.endedAt = this.callSid = null;
    this.frames = [];
    this.serial = 0;
  }

  metadata() {
    const { mode, status, startedAt, endedAt, callSid } = this;
    return { mode, status, startedAt, endedAt, callSid: redactPII(callSid), speaking: !!this.active };
  }

  dossier() {
    return buildDossier(this.engine.snapshot(), this.metadata());
  }

  snapshot(kind = 'state_update', extra = {}) {
    return { kind, ...this.metadata(), state: redactSnapshot(this.engine.snapshot()), ...extra };
  }

  record(direction, frame) {
    const payload = redact(frame);
    // Outgoing handoff data is generated here and contains just our outcome.
    // Arbitrary handoff data from a caller remains private.
    if (direction === 'OUT' && frame.type === 'end') payload.handoffData = JSON.stringify({ outcome: this.engine.activeEnding });
    const entry = { id: ++this.serial, ts: date(), direction, type: redactPII(frame.type), payload };
    this.frames.push(entry);
    this.observe({ kind: 'protocol_frame', entry });
  }

  transmit(frame) {
    this.send(frame);
    this.record('OUT', frame);
  }

  cancel(reason) {
    const job = this.active;
    if (!job) return null;
    this.active = null;
    const t0 = performance.now();
    job.controller.abort(reason);
    return performance.now() - t0;
  }

  interrupt(frame) {
    // No logging, rendering, clock floor or network wait in the measured interval.
    const latency = this.cancel('barge-in');
    const cut = this.playback;
    this.playback = null;
    const playing = this.engine.activeEnding === 'NONE';
    const entry = cut && this.engine.handleInterrupt({
      row: cut.row, planned: cut.planned,
      utteranceUntilInterrupt: frame.utteranceUntilInterrupt,
      durationUntilInterruptMs: frame.durationUntilInterruptMs,
      bargeInAbortMs: latency, aborted: latency !== null,
    });
    // Commit the repair before notifying any wire observers. An observer may
    // synchronously request the current snapshot while recording this frame.
    this.record('IN', frame);
    if (!cut) return;
    if (entry) {
      const snapshot = this.snapshot('interrupt');
      this.observe({ ...snapshot, entry: snapshot.state.interruptLog.at(-1) });
    }
    if (playing && this.engine.activeEnding === 'COMPROMISED') {
      // The cut itself can bring the patrol to the kiosk. Finish the story
      // audibly even when the caller never sends another prompt.
      this.startReply(this.engine.finish('', true), false);
    } else if (this.engine.activeEnding !== 'NONE') this.finishMission();
    return entry;
  }

  receive(frame) {
    if (!frame || typeof frame !== 'object' || !isText(frame.type, 24) || this.status === 'ENDED') return;
    if (frame.type === 'setup') {
      if (this.status !== 'STANDBY') return;
      this.status = 'LIVE';
      this.startedAt = date();
      this.callSid = safeId(frame.callSid);
      this.engine = new PersonaEngine(safeId(frame.sessionId) || this.callSid || crypto.randomUUID());
      // The initial utterance is TwiML welcomeGreeting, never a duplicate text frame.
      const row = this.engine.welcome(this.greeting);
      this.playback = { row, planned: this.greeting };
      this.record('IN', frame);
      this.observe(this.snapshot('setup'));
      return;
    }
    if (this.status !== 'LIVE') return;
    if (frame.type === 'interrupt') {
      if (!isText(frame.utteranceUntilInterrupt, 4096)) return;
      if (frame.durationUntilInterruptMs !== undefined &&
          (!Number.isFinite(frame.durationUntilInterruptMs) || frame.durationUntilInterruptMs < 0)) return;
      return this.interrupt(frame);
    }
    this.record('IN', frame);
    if (frame.type === 'end') return this.close(); // v1 local clients
    if (frame.type === 'error') {
      const detail = isText(frame.description, 1024) ? redactPII(frame.description) : 'Relay error';
      this.engine.note('error', detail);
      this.observe(this.snapshot('relay_error', { detail }));
      return;
    }
    if (this.engine.activeEnding !== 'NONE') return;
    const prompt = frame.type === 'prompt';
    if (prompt) {
      // Partial STT hypotheses are cumulative. Only a final transcript is actionable.
      if ((frame.last !== undefined && frame.last !== true) ||
          !isText(frame.voicePrompt, 1024) || !frame.voicePrompt.trim()) return;
    } else if (frame.type !== 'dtmf' || !isText(frame.digit, 1) || !/^[0-9*#]$/.test(frame.digit)) return;

    // A key or a new final without a preceding interrupt supersedes any unsent
    // tokens. Never invent a Twilio interrupt or claim a measured cut here.
    if (this.active) {
      this.active.row.superseded = true;
      this.cancel('superseded');
    }
    const result = prompt
      ? this.engine.processTurn(frame.voicePrompt, { streaming: true })
      : this.engine.handleDtmf(frame.digit, { streaming: true });
    if (!result) return;
    return this.startReply(result, prompt);
  }

  startReply(result, prompt) {
    const job = { row: result.row, planned: result.text, controller: new AbortController(), start: performance.now() };
    this.active = this.playback = job;
    this.observe(this.snapshot());
    return this.stream(job, result, prompt);
  }

  async stream(job, result, prompt) {
    const signal = job.controller.signal;
    if (this.generate && result.allowModel && !result.reaction && result.ending === 'NONE') {
      try {
        const reply = await this.generate(this.engine, signal);
        if (signal.aborted || this.active !== job) return;
        if (reply) job.planned = reply;
      } catch {
        // No partial model text has gone to the caller. Fall back to the authored line.
      }
    }
    const chunks = prompt ? job.planned.match(/\S+\s*/gu) : [job.planned];
    for (const [i, token] of chunks.entries()) {
      if (signal.aborted || this.active !== job) return;
      const last = i === chunks.length - 1;
      job.row.content += token;
      this.transmit({ type: 'text', token, last });
      if (this.active !== job) return;
      this.observe({ kind: 'npc_token', token: redactPII(token), id: job.row.id, speaking: !last });
      if (this.active !== job) return;
      if (!last && this.tokenDelayMs) await wait(this.tokenDelayMs, signal);
    }
    if (this.active !== job) return;
    this.active = null;
    this.observe(this.snapshot('npc_done'));
    if (result.ending !== 'NONE') this.finishMission();
  }

  finishMission() {
    if (this.mode === 'simulator') return this.end();
    // Sending "end" immediately after text can cut off TTS playback on the phone.
    clearTimeout(this.endTimer);
    this.endTimer = setTimeout(() => this.end(), 15000);
    this.endTimer.unref?.();
  }

  end() {
    if (this.status !== 'LIVE') return;
    this.transmit({ type: 'end', handoffData: JSON.stringify({ outcome: this.engine.activeEnding }) });
    this.close();
  }

  close() {
    clearTimeout(this.endTimer);
    if (this.status !== 'LIVE') return;
    if (this.active) this.active.row.superseded = true;
    this.cancel('closed');
    this.playback = null;
    this.status = 'ENDED';
    this.endedAt = date();
    this.engine.note('end', 'Line disconnected');
    this.observe(this.snapshot());
  }
}
