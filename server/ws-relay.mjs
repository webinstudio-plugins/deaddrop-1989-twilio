import { WebSocketServer, WebSocket } from 'ws';
import { RelaySession } from '../shared/relay.mjs';
import { buildTwiML } from '../shared/twiml.mjs';
import { canMonitor, deriveWsUrl, validUpgrade } from './twilio-security.mjs';
import { optionalNarrator } from './llm-adapter.mjs';

function send(ws, message) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 2 ** 20) return ws.close(1013, 'Slow reader');
  ws.send(JSON.stringify(message));
}

export class RelayHub {
  constructor(config) {
    this.config = config;
    this.sessions = new Set();
    this.wiretapClients = new Set();
    this.latest = new RelaySession({ mode: 'server' });
    this.generate = optionalNarrator(config);
  }

  getLatestSession() { return this.latest; }
  getDossier() { return this.latest.dossier(); }
  get activeCalls() { return [...this.sessions].filter(s => s.status === 'LIVE').length; }

  observe(session, message) {
    // Follow just one call at a time. Never merge histories or token streams
    // when two callers dial in at once.
    if (message.kind === 'setup') {
      this.latest = session;
      message = { ...message, frames: session.frames };
    }
    if (this.latest !== session) return;
    for (const ws of this.wiretapClients) send(ws, message);
  }

  monitor(ws, req) {
    this.wiretapClients.add(ws);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => this.wiretapClients.delete(ws));
    send(ws, this.latest.snapshot('init', {
      frames: this.latest.frames,
      xml: buildTwiML(deriveWsUrl(req, this.config.publicBaseUrl), this.config),
      configured: !!(this.config.publicBaseUrl && this.config.twilioAuthToken),
    }));
    ws.on('message', () => ws.close(1008, 'Read only'));
  }

  relay(ws) {
    const session = new RelaySession({
      mode: 'server', greeting: this.config.welcomeGreeting, generate: this.generate,
      send: frame => send(ws, frame),
      observe: message => this.observe(session, message),
    });
    this.sessions.add(session);
    const setupTimeout = setTimeout(() => ws.close(1008, 'Setup required'), 10000);
    let count = 0;
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(setupTimeout);
      session.close();
      this.sessions.delete(session);
      if (this.latest === session) {
        const active = [...this.sessions].reverse().find(s => s.status === 'LIVE');
        if (active) this.observe(active, active.snapshot('setup'));
        else {
          clearTimeout(this.purge);
          this.purge = setTimeout(() => {
            if (this.latest === session) {
              this.latest = new RelaySession({ mode: 'server' });
              this.observe(this.latest, this.latest.snapshot('init', { frames: [] }));
            }
          }, 15 * 60000);
          this.purge.unref();
        }
      }
    });

    ws.on('message', (data, binary) => {
      if (binary) return ws.close(1003, 'Text only');
      if (++count > 512 || session.engine.history.length > 400) return ws.close(1008, 'Session limit');
      let frame;
      try {
        frame = JSON.parse(data.toString('utf8'));
      } catch {
        return ws.close(1007, 'Malformed JSON');
      }
      if (!frame || typeof frame.type !== 'string' ||
          ((session.status === 'STANDBY') !== (frame.type === 'setup'))) {
        return ws.close(1008, 'Expected one setup per connection');
      }
      if (frame.type === 'setup') {
        if (this.config.twilioAccountSid && frame.accountSid !== this.config.twilioAccountSid) {
          return ws.close(1008, 'Wrong account');
        }
        clearTimeout(setupTimeout);
      }
      // Do not await an in-progress turn in this listener. Interrupt frames
      // must reach AbortController while generation is still blocked on I/O.
      try {
        Promise.resolve(session.receive(frame)).catch(() => ws.close(1011, 'Relay failure'));
      } catch {
        ws.close(1007, 'Invalid frame');
      }
    });
  }

  attachToServer(server) {
    const options = { noServer: true, maxPayload: 16384, perMessageDeflate: false };
    const relayWss = new WebSocketServer(options);
    const wiretapWss = new WebSocketServer(options);
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      const monitor = req.url === '/ws/wiretap';
      const accepted = monitor ? canMonitor(req, this.config) : req.url === '/ws' && validUpgrade(req, this.config);
      if (!accepted) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      const target = monitor ? wiretapWss : relayWss;
      target.handleUpgrade(req, socket, head, ws => {
        if (monitor) this.monitor(ws, req);
        else this.relay(ws);
      });
    });
    const heartbeat = setInterval(() => {
      for (const wss of [relayWss, wiretapWss]) for (const ws of wss.clients) {
        if (ws.waitingForPong) ws.terminate();
        else if (ws.readyState === WebSocket.OPEN) {
          ws.waitingForPong = true;
          ws.once('pong', () => { ws.waitingForPong = false; });
          ws.ping();
        }
      }
    }, 30000);
    heartbeat.unref();
    server.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(this.purge);
    });
    return { relayWss, wiretapWss };
  }
}
