import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture, sampleSetup, prompt, cut, digit, until, synthetic } from './helpers.mjs';
import { verifyDossier } from '../shared/dossier.mjs';
import { computeTwilioSignature } from '../server/twilio-security.mjs';

test('health exposes v2 metadata without credentials and starts in standby', async t => {
  const srv = await fixture(t);
  assert.deepEqual(await srv.get('/api/health'), {
    ok: true, status: 'online', npcName: 'Maren Voss', version: '2.0.0', activeCalls: 0,
    monitorAccess: true, twilioConfigured: false,
  });
  assert.equal((await srv.get('/api/state')).status, 'STANDBY');
  assert.ok(await verifyDossier(await srv.get('/api/dossier')));
});

test('signed POST returns the configured Connect / ConversationRelay XML contract', async t => {
  const base = 'https://relay.example.test';
  const srv = await fixture(t, { PUBLIC_BASE_URL: base, NODE_ENV: 'production' });
  const res = await srv.webhook(new URLSearchParams({ CallSid: sampleSetup.callSid, From: sampleSetup.from }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/xml/);
  const xml = await res.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\s*<Response>\s*<Connect>\s*<ConversationRelay url="wss:\/\/relay.example.test\/ws"/);
  assert.match(xml, /interruptible="true" dtmfDetection="true"\s+reportInputDuringAgentSpeech="any"/);
  assert.match(xml, /ttsProvider="Google" voice="en-US-Chirp3-HD-Aoede"/);
  assert.match(xml, /welcomeGreeting=".*Maren Voss.*" \/>\s*<\/Connect>\s*<\/Response>$/);
  assert.ok(!xml.includes(srv.config.twilioAuthToken));
});
test('XML escapes configured voice, provider and welcome text', async t => {
  const srv = await fixture(t, { CONVERSATION_RELAY_TTS_PROVIDER: 'A & B',
    CONVERSATION_RELAY_VOICE: 'X"Y', WELCOME_GREETING: "<Maren’s> & 'hello'" });
  const xml = await (await srv.webhook()).text();
  assert.match(xml, /ttsProvider="A &amp; B" voice="X&quot;Y"/);
  assert.match(xml, /&lt;Maren’s&gt; &amp; &apos;hello&apos;/);
});
test('webhook binds full encoded query, distinct repeated fields and future fields', async t => {
  const srv = await fixture(t);
  const form = new URLSearchParams('Z=say+hi&A=9&A=1&Future=%2B12');
  const path = '/twiml?q=1%20a';
  assert.equal((await srv.webhook(form, path)).status, 200);
  const sig = srv.sign(path, form);
  for (const bad of ['/twiml', '/twiml?q=1+a', '/twiml?q=1%20b']) {
    assert.equal((await srv.webhook(form, bad, { 'X-Twilio-Signature': sig })).status, 403);
  }
  form.append('new', 'extra');
  assert.equal((await srv.webhook(form, path, { 'X-Twilio-Signature': sig })).status, 403);
});
test('legacy GET still requires a valid URL signature', async t => {
  const srv = await fixture(t);
  const path = '/twiml?Digits=7';
  assert.equal((await fetch(srv.url + path)).status, 403);
  assert.equal((await fetch(srv.url + path, { headers: { 'X-Twilio-Signature': srv.sign(path) } })).status, 200);
});
test('missing token and v1 skip flag cannot enable unsigned TwiML', async t => {
  const srv = await fixture(t, { TWILIO_AUTH_TOKEN: '', SKIP_TWILIO_SIGNATURE: 'true' });
  assert.equal((await fetch(srv.url + '/twiml', { method: 'POST' })).status, 403);
  assert.equal((await srv.webhook()).status, 403);
});
test('forged or missing signatures fail even with the legacy skip flag', async t => {
  const srv = await fixture(t, { SKIP_TWILIO_SIGNATURE: 'true' });
  assert.equal((await fetch(srv.url + '/twiml', { method: 'POST' })).status, 403);
  for (const sig of ['abc', 'x'.repeat(28), srv.sign('/wrong')]) {
    assert.equal((await srv.webhook(undefined, '/twiml', { 'X-Twilio-Signature': sig })).status, 403);
  }
});
test('production without a pinned origin rejects TwiML and relay upgrades', async t => {
  const srv = await fixture(t, { NODE_ENV: 'production' });
  assert.equal((await srv.webhook()).status, 403);
  await assert.rejects(srv.socket(), /403/);
});
test('forwarded headers cannot affect signed webhook routing', async t => {
  const srv = await fixture(t, { PUBLIC_BASE_URL: 'https://fixed.example' });
  const response = await srv.webhook(undefined, '/twiml', { 'X-Forwarded-Host': 'ignored.example', 'X-Forwarded-Proto': 'http' });
  assert.match(await response.text(), /wss:\/\/fixed\.example\/ws/);
});
test('unknown routes cannot read private source files or the local demo', async t => {
  const srv = await fixture(t);
  for (const path of ['/.env', '/.git/config', '/server/index.mjs', '/%2e%2e%2fserver/config.mjs', '/deaddrop_live_demo_2026.mp4']) {
    assert.equal((await fetch(srv.url + path)).status, 404);
  }
});
test('oversized form requests receive 413 and health survives', async t => {
  const srv = await fixture(t);
  const res = await fetch(srv.url + '/twiml', { method: 'POST', body: 'a'.repeat(34000) });
  assert.equal(res.status, 413);
  assert.equal((await srv.get('/api/health')).ok, true);
});
test('the websocket rejects unsigned clients, unknown paths and invalid HMAC', async t => {
  const srv = await fixture(t);
  await assert.rejects(srv.socket('/ws', {}), /403/);
  await assert.rejects(srv.socket('/ws', { 'X-Twilio-Signature': srv.sign('/twiml') }), /403/);
  await assert.rejects(srv.socket('/ws/other'), /403/);
});
test('WSS upgrade accepts a signed Twilio Voice trailing slash variant', async t => {
  const srv = await fixture(t, { PUBLIC_BASE_URL: 'https://relay.example' });
  const sig = computeTwilioSignature(srv.config.twilioAuthToken, 'wss://relay.example/ws/');
  const client = await srv.socket('/ws', { 'X-Twilio-Signature': sig });
  client.send(sampleSetup);
  await until(() => srv.hub.activeCalls === 1);
});
test('real relay streams separate text tokens, ignores interim STT and ends cleanly', async t => {
  const srv = await fixture(t);
  const c = await srv.socket();
  c.send(sampleSetup);
  c.send({ ...prompt('Run and scream'), last: false });
  c.send(prompt('Stay calm. Is the microfiche safe?'));
  await c.wait(rows => rows.at(-1)?.last, 'final text token');
  assert.ok(c.frames.length > 5);
  assert.ok(c.frames.every(f => f.type === 'text' && f.token));
  assert.equal(c.frames.filter(f => f.last).length, 1);
  const { state } = await srv.get('/api/state');
  assert.equal(state.turnCount, 1);
  assert.equal(c.frames.map(f => f.token).join(''), state.history.at(-1).content);
  assert.ok(state.discoveredClues.includes('MICROFICHE_SEAL'));
  c.send({ type: 'end' });
  await until(() => srv.hub.activeCalls === 0);
  assert.equal((await srv.get('/api/state')).status, 'ENDED');
});

test('wiretap captures both directions, mid-token prefix repair and emotional follow-up', async t => {
  const srv = await fixture(t);
  const observer = await srv.socket('/ws/wiretap');
  const c = await srv.socket();
  c.send(sampleSetup);
  c.send(prompt('What can you see?'));
  await c.wait(rows => rows.length >= 2);
  c.send(cut('I ca', 151));
  await observer.wait(rows => rows.some(row => row.kind === 'interrupt'));
  const { entry, state } = observer.frames.find(row => row.kind === 'interrupt');
  assert.equal(entry.durationUntilInterruptMs, 151);
  assert.equal(entry.utteranceUntilInterrupt, 'I ca');
  assert.equal(entry.aborted, true);
  assert.ok(entry.bargeInAbortMs >= 0);
  assert.match(entry.discardedContinuation, /^n see/);
  assert.equal(state.history.at(-1).content, 'I ca');
  assert.equal(state.history.at(-1).interrupted, true);
  const count = c.frames.length;
  await delay(110);
  assert.equal(c.frames.length, count);
  assert.ok(!c.frames.some(row => row.last));
  c.send(prompt('Patrol?'));
  await observer.wait(rows => rows.some(row => row.kind === 'npc_done'));
  assert.ok(c.frames.slice(count).map(f => f.token).join('').startsWith(entry.reaction));
  for (const kind of ['init', 'setup', 'npc_token', 'interrupt', 'state_update', 'npc_done']) {
    assert.ok(observer.frames.some(row => row.kind === kind), kind);
  }
  const log = observer.frames.filter(f => f.kind === 'protocol_frame');
  assert.ok(log.some(f => f.entry.type === 'interrupt' && f.entry.direction === 'IN'));
  assert.ok(log.some(f => f.entry.type === 'text' && f.entry.direction === 'OUT'));
});

test('a signed call cancels a pending local SSE provider and never speaks its partial answer', async t => {
  const providerKey = synthetic();
  const requests = [];
  let cancelled = false;
  const delta = content => 'data: ' + JSON.stringify({ choices:[{ delta:{ content } }] }) + '\r\n\r\n';
  const provider = createServer(async (req, res) => {
    let body = '';
    for await (const bytes of req) body += bytes;
    requests.push({ path:req.url, body, authenticated:req.headers.authorization === 'Bearer ' + providerKey });
    res.writeHead(200, { 'Content-Type':'text/event-stream' });
    if (requests.length === 1) {
      res.write(delta('Cold metal '));
      return res.end(delta('and stale rain.') + 'data: [DONE]\n\n');
    }
    res.on('close', () => { cancelled = true; });
    res.write(delta('This answer is incomplete.'));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  t.after(async () => {
    provider.closeAllConnections();
    await new Promise(resolve => provider.close(resolve));
  });
  const srv = await fixture(t, { OPENAI_API_KEY:providerKey,
    LLM_BASE_URL:'http://127.0.0.1:' + provider.address().port + '/v1' });
  const monitor = await srv.socket('/ws/wiretap');
  const relay = await srv.socket();
  relay.send(sampleSetup);
  relay.send(prompt('How does the air smell? Call ' + sampleSetup.from));
  await relay.wait(rows => rows.at(-1)?.last);
  assert.equal(relay.frames.map(f => f.token).join(''), 'Cold metal and stale rain.');
  assert.equal(requests[0].path, '/v1/chat/completions');
  assert.equal(requests[0].authenticated, true);
  relay.send(prompt('What do you remember from childhood?'));
  await until(() => requests.length === 2, 'second provider request');
  relay.send(cut('', 0));
  await until(() => cancelled, 'HTTP provider stream cancellation');
  await monitor.wait(rows => rows.some(r => r.kind === 'interrupt' && r.entry.aborted));
  relay.send(digit('0'));
  await relay.wait(rows => rows.at(-1)?.token?.includes('Holding my breath'));
  const data = await srv.get('/api/dossier');
  assert.equal(data.interruptTelemetry.at(-1).utteranceUntilInterrupt, '');
  assert.equal(data.transcript.at(-3).content, '');
  assert.ok(await verifyDossier(data));
  const trace = JSON.stringify([requests, data, monitor.frames, relay.frames]);
  for (const value of [sampleSetup.from, providerKey, 'This answer is incomplete.']) assert.ok(!trace.includes(value));
});

test('rapid 7 and 4-7-2 on the real socket preserve darkness and unlock the gate', async t => {
  const srv = await fixture(t);
  const c = await srv.socket();
  c.send(sampleSetup);
  for (const d of '7472') c.send(digit(d));
  await c.wait(rows => rows.length === 4);
  assert.match(c.frames[0].token, /floodlights/i);
  assert.match(c.frames.at(-1).token, /blast door is unlatched/i);
  const { state } = await srv.get('/api/state');
  assert.ok(state.gateUnlocked && state.lightsOut);
  assert.equal(state.stage, 4);
  assert.deepEqual(state.discoveredClues, ['CIPHER_472', 'PLATFORM_GATE']);
});

test('dossier, snapshots and every wiretap event mask nested identifiers', async t => {
  const srv = await fixture(t);
  const monitor = await srv.socket('/ws/wiretap');
  const c = await srv.socket();
  const account = 'AC' + synthetic();
  const phone = '+821099887766';
  c.send({ ...sampleSetup, accountSid: account, customParameters: { address: 'test@example.org' } });
  c.send(prompt(`Callback number is ${phone}, confirm microfiche.`));
  await monitor.wait(rows => rows.some(row => row.kind === 'npc_done'));
  c.send(cut(`Wait ${sampleSetup.callSid} ${phone}`));
  await monitor.wait(rows => rows.some(row => row.kind === 'interrupt'));
  const dossier = await srv.get('/api/dossier');
  assert.equal(dossier.classification, 'TOP SECRET // STASI-WIRETAP-1989');
  assert.equal(dossier.callerParty, '[REDACTED_E164]');
  assert.equal(dossier.calledParty, '[REDACTED_E164]');
  assert.equal(dossier.callSid, 'CA***1989');
  assert.ok(await verifyDossier(dossier));
  assert.deepEqual(await srv.get('/api/dossier'), dossier);
  const data = JSON.stringify([await srv.get('/api/state'), dossier, monitor.frames]);
  for (const value of [phone, account, sampleSetup.from, sampleSetup.to, sampleSetup.callSid, 'test@example.org']) {
    assert.equal(data.includes(value), false);
  }
});
test('late monitors receive the complete current call and server TwiML template', async t => {
  const srv = await fixture(t);
  const c = await srv.socket();
  c.send(sampleSetup);
  c.send(digit('1'));
  await c.wait(rows => rows.length);
  const monitor = await srv.socket('/ws/wiretap');
  await monitor.wait(rows => rows.length);
  assert.deepEqual(monitor.frames[0].frames.map(row => row.type), ['setup', 'dtmf', 'text']);
  assert.match(monitor.frames[0].xml, /ConversationRelay/);
});
test('a relay error is visible and non-fatal', async t => {
  const srv = await fixture(t);
  const c = await srv.socket();
  c.send(sampleSetup);
  c.send({ type: 'error', description: 'Rejected message' });
  c.send(digit('3'));
  await c.wait(rows => rows.length);
  const { state } = await srv.get('/api/state');
  assert.ok(state.events.some(e => e.type === 'error'));
  assert.equal(state.activeRelayFreq, 3);
});
test('simultaneous real calls have isolated histories and closing one restores the other', async t => {
  const srv = await fixture(t);
  const a = await srv.socket();
  a.send(sampleSetup);
  a.send(digit('1'));
  await a.wait(rows => rows.length);
  const b = await srv.socket();
  b.send({ ...sampleSetup, sessionId: 'second' });
  b.send(digit('2'));
  await b.wait(rows => rows.length);
  a.send(digit('7'));
  await a.wait(rows => rows.length === 2);
  assert.equal((await srv.get('/api/health')).activeCalls, 2);
  const latest = await srv.get('/api/state');
  assert.equal(latest.state.sessionId, 'second');
  assert.equal(latest.state.lightsOut, false);
  assert.deepEqual(latest.state.discoveredClues, ['SERVICE_TUNNEL']);
  b.ws.close();
  await until(() => srv.hub.activeCalls === 1);
  assert.equal((await srv.get('/api/state')).state.lightsOut, true);
  a.ws.close();
  await until(() => srv.hub.activeCalls === 0);
  assert.equal((await srv.get('/api/state')).status, 'ENDED');
});

for (const [name, data, code] of [
  ['invalid JSON', '{', 1007], ['prompt before setup', JSON.stringify(prompt('Test')), 1008],
  ['binary frames', Buffer.from('binary'), 1003], ['oversized frames', 'A'.repeat(20000), 1009],
]) {
  test(`socket rejects ${name} without crashing the hub`, async t => {
    const srv = await fixture(t);
    const { ws } = await srv.socket();
    const closed = once(ws, 'close');
    ws.send(data);
    assert.equal((await closed)[0], code);
    assert.equal((await srv.get('/api/health')).ok, true);
  });
}
test('non-matching setup account is rejected before session activation', async t => {
  const srv = await fixture(t, { TWILIO_ACCOUNT_SID: 'AC' + synthetic() });
  const { ws, send } = await srv.socket();
  send(sampleSetup);
  assert.equal((await once(ws, 'close'))[0], 1008);
  assert.equal(srv.hub.activeCalls, 0);
});
test('monitor is read-only, denies cross-origin upgrades and cannot send DTMF', async t => {
  const srv = await fixture(t);
  await assert.rejects(srv.socket('/ws/wiretap', { Origin: 'https://other.example' }), /403/);
  const m = await srv.socket('/ws/wiretap');
  m.send(digit('7'));
  assert.equal((await once(m.ws, 'close'))[0], 1008);
  assert.equal(srv.hub.latest.engine.lightsOut, false);
});
test('production viewer endpoints require their own secret even from loopback', async t => {
  const srv = await fixture(t, { NODE_ENV: 'production', WIRETAP_SECRET: synthetic() });
  for (const path of ['/api/dossier', '/api/state']) assert.equal((await fetch(srv.url + path)).status, 403);
  await assert.rejects(srv.socket('/ws/wiretap'), /403/);
  assert.equal((await fetch(srv.url + '/api/monitor', { method: 'POST' })).status, 403);
  const login = await fetch(srv.url + '/api/monitor', { method: 'POST', headers: { 'x-wiretap-secret': srv.config.wiretapSecret } });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600; Secure/);
  assert.ok(!cookie.includes(srv.config.wiretapSecret));
  const headers = { Cookie: cookie.split(';')[0] };
  const monitor = await srv.socket('/ws/wiretap', headers);
  await monitor.wait(rows => rows[0]?.kind === 'init');
  assert.equal((await fetch(srv.url + '/api/dossier', { headers })).status, 200);
  await assert.rejects(srv.socket('/ws/wiretap', { Cookie: headers.Cookie + 'x' }), /403/);
});
