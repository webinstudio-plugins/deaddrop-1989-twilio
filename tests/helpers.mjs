import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { createDeadDropServer } from '../server/index.mjs';
import { computeTwilioSignature } from '../server/twilio-security.mjs';

export const synthetic = () => randomBytes(16).toString('hex');
export const callId = 'CA' + '1989'.repeat(8);
export const sampleSetup = { type: 'setup', sessionId: 'test-session', callSid: callId,
  from: '+14155550100', to: '+14155550199', callType: 'PSTN', direction: 'inbound', callStatus: 'RINGING' };
export const prompt = voicePrompt => ({ type: 'prompt', lang: 'en-US', last: true, voicePrompt });
export const digit = digit => ({ type: 'dtmf', digit });
export const cut = (utteranceUntilInterrupt, durationUntilInterruptMs = 385) => ({
  type: 'interrupt', utteranceUntilInterrupt, durationUntilInterruptMs,
});

export async function until(predicate, description = 'event', timeoutMs = 4000) {
  const end = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > end) throw Error(`Timed out waiting for ${description}`);
    await delay(5);
  }
}

export async function fixture(t, env = {}, options = {}) {
  const { server, config, hub } = createDeadDropServer({
    PORT: '0', HOST: '127.0.0.1', TWILIO_AUTH_TOKEN: synthetic(), ...env,
  }, {
    requestCall: async () => { throw Error('External calling disabled in tests'); }, ...options,
  });
  const clients = [];
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const base = config.publicBaseUrl || url;
  t.after(async () => {
    for (const client of clients) client.terminate();
    for (const monitor of hub.wiretapClients) monitor.terminate();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  const sign = (path, form) => computeTwilioSignature(config.twilioAuthToken, base + path, form);
  async function socket(path = '/ws', headers = null) {
    const ws = new WebSocket(url.replace(/^http/, 'ws') + path, {
      headers: headers ?? (path === '/ws' ? { 'X-Twilio-Signature': sign(path) } : {}),
    });
    clients.push(ws);
    const frames = [];
    ws.on('message', raw => frames.push(JSON.parse(raw.toString())));
    ws.on('error', () => {});
    await once(ws, 'open');
    return { ws, frames, send: frame => ws.send(JSON.stringify(frame)),
      wait: (fn, label) => until(() => fn(frames), label) };
  }
  return { url, base, hub, sign, socket, config, server,
    get: async path => (await fetch(url + path)).json(),
    dial: (body, headers = {}) => fetch(url + '/api/call', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body) }),
    webhook: (form = new URLSearchParams(), path = '/twiml', headers = {}) => fetch(url + path, {
      method: 'POST', headers: { 'X-Twilio-Signature': sign(path, form), ...headers }, body: form,
    }),
  };
}
