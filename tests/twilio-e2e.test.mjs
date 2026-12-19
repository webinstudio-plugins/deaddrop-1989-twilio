import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createDeadDropServer } from '../server/index.mjs';
import { computeTwilioSignature } from '../server/twilio-security.mjs';
import { detectLlmProvider } from '../server/llm-adapter.mjs';
import { getConfig } from '../server/config.mjs';

async function startDeadDrop(t, env = {}) {
  const { server, hub, config } = createDeadDropServer({
    HOST: '127.0.0.1',
    PORT: '0',
    ...env,
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return { server, hub, config, base: `http://127.0.0.1:${port}`, wsBase: `ws://127.0.0.1:${port}` };
}

async function waitUntil(pred, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return;
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for DeadDrop ConversationRelay state');
}

test('E2E Render/Fly auto-host detection + /healthz + signed /twiml XML + full ConversationRelay setup->prompt->text->interrupt->dtmf->end', async t => {
  const flyCfg = getConfig({ NODE_ENV: 'production', FLY_APP_NAME: 'deaddrop-1989-twilio' });
  assert.equal(flyCfg.publicBaseUrl, 'https://deaddrop-1989-twilio.fly.dev');

  const authToken = 'e2e-deaddrop-auth-token';
  const accountSid = 'AC22222222222222222222222222222222';
  const env = {
    NODE_ENV: 'production',
    RENDER_EXTERNAL_HOSTNAME: 'deaddrop-1989-twilio.onrender.com',
    TWILIO_ACCOUNT_SID: accountSid,
    TWILIO_AUTH_TOKEN: authToken,
    TWILIO_PHONE_NUMBER: '+14155550189',
    WIRETAP_SECRET: 'e2e-wiretap-secret',
  };
  const { base, wsBase, hub } = await startDeadDrop(t, env);

  // 1. Verify /healthz & /health return 200 OK with twilioConfigured=true
  for (const path of ['/healthz', '/health', '/api/health']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.npcName, 'Maren Voss');
    assert.equal(body.twilioConfigured, true);
  }

  // 2. Verify signed POST /twiml returns valid ConversationRelay XML pinned to Render wss:// host
  const form = new URLSearchParams({
    CallSid: 'CA_DD_E2E_1989',
    AccountSid: accountSid,
    From: '+14155550101',
    To: '+14155550189',
  });
  const twimlUrl = 'https://deaddrop-1989-twilio.onrender.com/twiml';
  const twimlRes = await fetch(base + '/twiml', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Twilio-Signature': computeTwilioSignature(authToken, twimlUrl, form),
    },
    body: form,
  });
  assert.equal(twimlRes.status, 200);
  assert.match(twimlRes.headers.get('content-type'), /^text\/xml/i);
  const xml = await twimlRes.text();
  assert.match(xml, /<ConversationRelay url="wss:\/\/deaddrop-1989-twilio\.onrender\.com\/ws"/);
  assert.match(xml, /interruptible="true" dtmfDetection="true"/);

  // 3. Connect signed WebSocket and execute setup -> prompt -> text -> interrupt -> dtmf -> extraction -> end
  const wssSig = computeTwilioSignature(authToken, 'wss://deaddrop-1989-twilio.onrender.com/ws');
  const ws = new WebSocket(wsBase + '/ws', {
    headers: { 'X-Twilio-Signature': wssSig },
  });
  const frames = [];
  ws.on('message', raw => frames.push(JSON.parse(raw.toString('utf8'))));
  await once(ws, 'open');

  // setup
  ws.send(JSON.stringify({
    type: 'setup',
    callSid: 'CA_DD_E2E_1989',
    sessionId: 'VX_DD_E2E_1989',
    accountSid,
    from: '+14155550101',
    to: '+14155550189',
  }));
  await waitUntil(() => hub.activeCalls === 1);

  // prompt -> multi-token text stream
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Sparrow', last: true }));
  await waitUntil(() => frames.some(f => f.type === 'text' && f.last === true));
  const turn1 = frames.filter(f => f.type === 'text');
  assert.ok(turn1.length >= 2);
  assert.equal(turn1.at(-1).last, true);

  // prompt -> mid-stream interrupt (barge-in repair)
  const beforeCut = frames.length;
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'What can you see?', last: true }));
  await waitUntil(() => frames.length >= beforeCut + 2);
  ws.send(JSON.stringify({
    type: 'interrupt',
    utteranceUntilInterrupt: 'I ca',
    durationUntilInterruptMs: 220,
  }));
  await waitUntil(() => hub.getLatestSession().engine.interruptLog.length === 1);

  // dtmf sequence 7 (lights out) + 4-7-2 (gate unlock)
  for (const digit of '7472') {
    const count = frames.length;
    ws.send(JSON.stringify({ type: 'dtmf', digit }));
    await waitUntil(() => frames.length > count && frames.at(-1).last === true);
  }
  assert.equal(hub.getLatestSession().engine.gateUnlocked, true);

  // extraction prompt -> final speech -> trigger end cleanly
  const beforeExtract = frames.length;
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Extract now', last: true }));
  await waitUntil(() => frames.slice(beforeExtract).some(f => f.type === 'text' && f.last === true));
  assert.equal(hub.getLatestSession().engine.activeEnding, 'EXTRACTED');

  // Force immediate end frame check (server normally delays 15s for phone TTS playback)
  hub.getLatestSession().end();
  await waitUntil(() => frames.some(f => f.type === 'end'));
  const endFrame = frames.find(f => f.type === 'end');
  assert.deepEqual(endFrame, { type: 'end', handoffData: '{"outcome":"EXTRACTED"}' });
  ws.close();
});

test('E2E Anthropic SSE narrator streams cleanly and degrades gracefully to Maren authored dialogue on failure', async t => {
  assert.equal(detectLlmProvider({ anthropicApiKey: 'sk-ant-test' }), 'anthropic');

  let mode = 'ok';
  const upstream = http.createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    assert.equal(req.url, '/v1/messages');
    assert.equal(req.headers['x-api-key'], 'sk-ant-test');
    assert.equal(req.headers['anthropic-version'], '2023-06-01');
    if (mode === 'fail') {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'bad gateway' }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Rain taps the booth glass. ' } })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Keep talking.' } })}\n\n`);
    res.end(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });

  const authToken = 'e2e-ant-token';
  const { wsBase, base } = await startDeadDrop(t, {
    TWILIO_AUTH_TOKEN: authToken,
    ANTHROPIC_API_KEY: 'sk-ant-test',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${upstream.address().port}/v1`,
  });
  const sig = computeTwilioSignature(authToken, `${base}/ws`);
  const ws = new WebSocket(wsBase + '/ws', { headers: { 'X-Twilio-Signature': sig } });
  const frames = [];
  ws.on('message', raw => frames.push(JSON.parse(raw.toString('utf8'))));
  await once(ws, 'open');
  ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_ANT_DD_1', sessionId: 'VX_ANT_1', from: '+14155550101', to: '+14155550189' }));

  // Turn 1: Anthropic streams cleanly
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'How does the street sound right now?', last: true }));
  await waitUntil(() => frames.some(f => f.type === 'text' && f.last === true));
  assert.equal(frames.map(f => f.token).join(''), 'Rain taps the booth glass. Keep talking.');

  // Turn 2: Anthropic HTTP 502 falls back cleanly to Maren's deterministic voice engine
  mode = 'fail';
  const mark = frames.length;
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Are you still holding on?', last: true }));
  await waitUntil(() => frames.slice(mark).some(f => f.type === 'text' && f.last === true));
  assert.ok(frames.slice(mark).map(f => f.token).join('').length > 10);
  ws.close();
});
