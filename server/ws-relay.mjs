import { WebSocketServer } from 'ws';
import { performance } from 'node:perf_hooks';
import { PersonaEngine } from './persona-engine.mjs';
import { streamNpcReply } from './llm-adapter.mjs';
import { redactPII } from './twilio-security.mjs';

/**
 * Manages Twilio ConversationRelay `/ws` sessions and live `/ws/wiretap` console subscribers.
 */
export class RelayHub {
  constructor(config) {
    this.config = config;
    this.sessions = new Map();
    this.latestSessionId = null;
    this.wiretapClients = new Set();
    this.protocolFrames = [];
  }

  getOrCreateSession(sessionId = 'live-wiretap') {
    if (!this.sessions.has(sessionId)) {
      const engine = new PersonaEngine(sessionId);
      this.sessions.set(sessionId, {
        id: sessionId,
        engine,
        callSid: null,
        from: null,
        to: null,
        activeAbort: null,
        streamStartedAt: 0,
        streamedBuffer: '',
        startedAt: new Date().toISOString(),
        endedAt: null,
        status: 'ACTIVE',
      });
    }
    this.latestSessionId = sessionId;
    return this.sessions.get(sessionId);
  }

  getLatestSession() {
    if (this.latestSessionId && this.sessions.has(this.latestSessionId)) {
      return this.sessions.get(this.latestSessionId);
    }
    return this.getOrCreateSession('live-wiretap');
  }

  recordFrame(direction, frame) {
    const entry = {
      ts: new Date().toISOString(),
      direction,
      type: frame?.type || 'unknown',
      payload: frame,
    };
    this.protocolFrames.push(entry);
    if (this.protocolFrames.length > 80) {
      this.protocolFrames.shift();
    }
    this.broadcastWiretap({ kind: 'protocol_frame', entry });
  }

  broadcastWiretap(payload) {
    const encoded = JSON.stringify(payload);
    for (const client of this.wiretapClients) {
      if (client.readyState === 1) {
        client.send(encoded);
      }
    }
  }

  broadcastState(session) {
    this.broadcastWiretap({
      kind: 'state_update',
      state: session.engine.snapshot(),
      status: session.status,
    });
  }

  getDossier() {
    const session = this.getLatestSession();
    const snap = session.engine.snapshot();
    return {
      classification: 'TOP SECRET // STASI-WIRETAP-1989',
      operation: 'DEAD-DROP-ALEXANDERPLATZ',
      generatedAt: new Date().toISOString(),
      sessionId: redactPII(session.id),
      callSid: session.callSid ? redactPII(session.callSid) : 'SIMULATOR-LOCAL',
      callerParty: session.from ? redactPII(session.from) : '[REDACTED_E164]',
      calledParty: session.to ? redactPII(session.to) : '[REDACTED_E164]',
      status: session.status,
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

  attachToServer(httpServer) {
    const relayWss = new WebSocketServer({ noServer: true });
    const wiretapWss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        relayWss.handleUpgrade(req, socket, head, (ws) => {
          relayWss.emit('connection', ws, req);
        });
      } else if (pathname === '/ws/wiretap') {
        wiretapWss.handleUpgrade(req, socket, head, (ws) => {
          wiretapWss.emit('connection', ws, req);
        });
      } else {
        socket.destroy();
      }
    });

    wiretapWss.on('connection', (ws) => {
      this.wiretapClients.add(ws);
      const latest = this.getLatestSession();
      ws.send(
        JSON.stringify({
          kind: 'init',
          state: latest.engine.snapshot(),
          status: latest.status,
          frames: this.protocolFrames.slice(-25),
        })
      );
      ws.on('close', () => this.wiretapClients.delete(ws));
    });

    relayWss.on('connection', (ws) => {
      let currentSession = null;

      const sendRelay = (frame) => {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(frame));
        }
        this.recordFrame('OUT', frame);
      };

      const abortActiveStream = () => {
        if (currentSession?.activeAbort) {
          currentSession.activeAbort.abort('barge-in');
          currentSession.activeAbort = null;
        }
      };

      ws.on('message', async (rawData) => {
        let msg;
        try {
          msg = JSON.parse(rawData.toString('utf8'));
        } catch {
          return;
        }
        this.recordFrame('IN', msg);

        if (msg.type === 'setup') {
          const sid = msg.callSid || msg.sessionId || `call-${Date.now()}`;
          currentSession = this.getOrCreateSession(sid);
          if (msg.reset) {
            this.sessions.delete(sid);
            currentSession = this.getOrCreateSession(sid);
          }
          currentSession.callSid = msg.callSid || null;
          currentSession.from = msg.from || null;
          currentSession.to = msg.to || null;
          currentSession.status = 'LIVE';
          this.broadcastWiretap({
            kind: 'setup',
            sessionId: sid,
            state: currentSession.engine.snapshot(),
          });
          return;
        }

        if (!currentSession) {
          currentSession = this.getLatestSession();
        }

        if (msg.type === 'interrupt') {
          const t0 = performance.now();
          abortActiveStream();
          const abortElapsed = Math.max(0.05, performance.now() - t0);
          const snippet = msg.utteranceUntilInterrupt || currentSession.streamedBuffer;
          const entry = currentSession.engine.handleInterrupt({
            utteranceUntilInterrupt: snippet,
            bargeInAbortMs: abortElapsed,
          });
          currentSession.streamedBuffer = '';
          this.broadcastWiretap({
            kind: 'interrupt',
            entry,
            state: currentSession.engine.snapshot(),
          });
          return;
        }

        if (msg.type === 'dtmf') {
          abortActiveStream();
          const result = currentSession.engine.handleDtmf(msg.digit);
          sendRelay({ type: 'text', token: result.text, last: true });
          this.broadcastState(currentSession);
          return;
        }

        if (msg.type === 'prompt') {
          abortActiveStream();
          const ac = new AbortController();
          currentSession.activeAbort = ac;
          currentSession.streamStartedAt = performance.now();
          currentSession.streamedBuffer = '';

          const tokenDelayMs = Number.isFinite(msg.tokenDelayMs) ? msg.tokenDelayMs : 12;
          const res = await streamNpcReply({
            engine: currentSession.engine,
            callerText: msg.voicePrompt || '',
            config: this.config,
            signal: ac.signal,
            tokenDelayMs,
            onToken: async (token) => {
              if (ac.signal.aborted) return;
              currentSession.streamedBuffer += token;
              sendRelay({ type: 'text', token, last: false });
              this.broadcastWiretap({
                kind: 'npc_token',
                token,
                speaking: true,
              });
            },
          });

          if (!res.aborted && !ac.signal.aborted) {
            sendRelay({ type: 'text', token: '', last: true });
            currentSession.activeAbort = null;
          }
          this.broadcastWiretap({
            kind: 'npc_done',
            aborted: res.aborted,
            state: currentSession.engine.snapshot(),
          });
          return;
        }

        if (msg.type === 'end') {
          abortActiveStream();
          currentSession.status = 'ENDED';
          currentSession.endedAt = new Date().toISOString();
          this.broadcastState(currentSession);
        }
      });

      ws.on('close', () => {
        abortActiveStream();
      });
    });

    return { relayWss, wiretapWss };
  }
}
