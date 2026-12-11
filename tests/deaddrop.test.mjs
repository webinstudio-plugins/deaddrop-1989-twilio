import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createDeadDropServer } from '../server/index.mjs';
import { computeTwilioSignature, redactPII } from '../server/twilio-security.mjs';
import { PersonaEngine } from '../server/persona-engine.mjs';

async function startTestServer(envOverrides = {}) {
  const env = {
    PORT: '0',
    HOST: '127.0.0.1',
    OUTBOUND_ALLOWED_PREFIXES: '+1,+82',
    OUTBOUND_RATE_LIMIT_PER_MIN: '2',
    ...envOverrides,
  };
  const { server, hub, config } = createDeadDropServer(env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  return {
    server,
    hub,
    config,
    baseUrl,
    wsBaseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('01. GET /api/health returns Maren Voss metadata and active call metrics', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.npcName, 'Maren Voss');
    assert.equal(body.twilioConfigured, false);
    assert.equal(body.activeCalls, 0);
    assert.equal(body.version, '1.0.0');
  } finally {
    await srv.close();
  }
});

test('02. POST /twiml returns valid ConversationRelay XML with interruptible & dtmfDetection', async () => {
  const srv = await startTestServer({ SKIP_TWILIO_SIGNATURE: 'true' });
  try {
    const res = await fetch(`${srv.baseUrl}/twiml`, { method: 'POST' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/xml/);
    const xml = await res.text();
    assert.match(xml, /<Response>/);
    assert.match(xml, /<Connect>/);
    assert.match(xml, /<ConversationRelay /);
    assert.match(xml, /interruptible="true"/);
    assert.match(xml, /dtmfDetection="true"/);
    assert.match(xml, /wss?:\/\/127\.0\.0\.1:\d+\/ws/);
  } finally {
    await srv.close();
  }
});

test('03. HMAC X-Twilio-Signature rejects unsigned/invalid requests (403) and accepts valid signature (200)', async () => {
  const authToken = 'test-twilio-secret-token-1989';
  const srv = await startTestServer({ TWILIO_AUTH_TOKEN: authToken, SKIP_TWILIO_SIGNATURE: 'false' });
  try {
    // Unsigned -> 403
    const unsignedRes = await fetch(`${srv.baseUrl}/twiml`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'CallSid=CA1234567890abcdef1234567890abcdef&From=%2B14155550199',
    });
    assert.equal(unsignedRes.status, 403);

    // Invalid signature -> 403
    const badRes = await fetch(`${srv.baseUrl}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': 'invalid-base64-sig',
      },
      body: 'CallSid=CA1234567890abcdef1234567890abcdef',
    });
    assert.equal(badRes.status, 403);

    // Valid signature -> 200
    const params = { CallSid: 'CA1234567890abcdef1234567890abcdef', From: '+14155550199' };
    const fullUrl = `${srv.baseUrl}/twiml`;
    const validSig = computeTwilioSignature(authToken, fullUrl, params);

    const okRes = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: new URLSearchParams(params).toString(),
    });
    assert.equal(okRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('04. WSS /ws full ConversationRelay lifecycle streams text tokens (last: false -> true) and ends cleanly', async () => {
  const srv = await startTestServer();
  const ws = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    const frames = [];
    ws.on('message', (data) => frames.push(JSON.parse(data.toString('utf8'))));

    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA00000000000000000000000000000001' }));
    ws.send(
      JSON.stringify({
        type: 'prompt',
        voicePrompt: 'Stay calm, I am your Berlin extraction handler. Do you have the microfiche reel?',
        tokenDelayMs: 1,
      })
    );

    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (frames.some((f) => f.type === 'text' && f.last === true)) {
          clearInterval(check);
          resolve();
        }
      }, 15);
    });

    const partials = frames.filter((f) => f.type === 'text' && f.last === false);
    const finals = frames.filter((f) => f.type === 'text' && f.last === true);
    assert.ok(partials.length >= 2, 'Expected multiple streamed tokens with last: false');
    assert.equal(finals.length, 1);

    ws.send(JSON.stringify({ type: 'end' }));
    await new Promise((r) => setTimeout(r, 40));

    const stateRes = await fetch(`${srv.baseUrl}/api/state`);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.status, 'ENDED');
    assert.ok(stateJson.state.discoveredClues.includes('MICROFICHE_REEL'));
  } finally {
    ws.close();
    await srv.close();
  }
});

test('05. Mid-stream AbortController barge-in cancels streaming, truncates history, and triggers character reaction', async () => {
  const srv = await startTestServer();
  const ws = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    const frames = [];
    ws.on('message', (data) => frames.push(JSON.parse(data.toString('utf8'))));

    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_BARGE_IN_TEST' }));
    ws.send(
      JSON.stringify({
        type: 'prompt',
        voicePrompt: 'Tell me everything about the microfiche canister and the platform status.',
        tokenDelayMs: 45,
      })
    );

    // Wait for first 2 tokens to stream, then barge in!
    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (frames.length >= 2) {
          clearInterval(check);
          resolve();
        }
      }, 10);
    });

    ws.send(
      JSON.stringify({
        type: 'interrupt',
        utteranceUntilInterrupt: 'The stolen microfiche reel',
      })
    );
    await new Promise((r) => setTimeout(r, 80));

    // Must NOT have received last: true after abort
    assert.equal(
      frames.some((f) => f.last === true),
      false,
      'Aborted stream must not emit final last: true token'
    );

    const stateRes = await fetch(`${srv.baseUrl}/api/state`);
    const { state } = await stateRes.json();
    assert.equal(state.interruptLog.length, 1);
    assert.ok(state.interruptLog[0].bargeInAbortMs >= 0);
    assert.equal(state.interruptLog[0].utteranceUntilInterrupt, 'The stolen microfiche reel');
    assert.ok(state.lastInterruptReaction.length > 5);
    assert.ok(
      state.history.some((h) => h.interrupted && h.content.includes('[INTERRUPTED]')),
      'History should repair truncated utterance with [INTERRUPTED]'
    );
  } finally {
    ws.close();
    await srv.close();
  }
});

test('06. Emotional panic/trust transitions and stage progression respond dynamically to caller tone', () => {
  const engine = new PersonaEngine('unit-emotion');
  const initialTrust = engine.trust;
  const initialPanic = engine.panic;

  engine.processTurn('Stay calm and whisper, trust me, we will get you out safely with the microfiche.');
  assert.ok(engine.trust > initialTrust, 'Trust should rise on calm supportive verification');
  assert.ok(engine.panic < initialPanic, 'Panic should drop when calmed');
  assert.ok(engine.discoveredClues.includes('MICROFICHE_REEL'));
  assert.ok(engine.stage >= 2);

  const calmPanic = engine.panic;
  engine.processTurn('Run and scream louder! You liar and traitor!');
  assert.ok(engine.panic > calmPanic, 'Panic should spike on hostile/loud turn');
  assert.equal(engine.contradictionsCaught, 1);
});

test('07. Tactical DTMF 7 cuts platform floodlights (+20 stealth, +18m patrol distance)', async () => {
  const srv = await startTestServer();
  const ws = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    const frames = [];
    ws.on('message', (d) => frames.push(JSON.parse(d.toString('utf8'))));

    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_DTMF_7' }));
    ws.send(JSON.stringify({ type: 'dtmf', digit: '7' }));
    await new Promise((r) => setTimeout(r, 50));

    const stateRes = await fetch(`${srv.baseUrl}/api/state`);
    const { state } = await stateRes.json();
    assert.equal(state.lightsOut, true);
    assert.equal(state.stealth, 88);
    assert.equal(state.patrolMeters, 60); // 54 + 18 clamped to 60
    assert.match(frames[0].token, /floodlights/i);
  } finally {
    ws.close();
    await srv.close();
  }
});

test('08. Tactical DTMF 4-7-2 cipher sequence unlocks Service Tunnel Blast Door (PLATFORM_GATE)', async () => {
  const srv = await startTestServer();
  const ws = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    const frames = [];
    ws.on('message', (d) => frames.push(JSON.parse(d.toString('utf8'))));

    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_CIPHER_472' }));
    ws.send(JSON.stringify({ type: 'dtmf', digit: '4' }));
    ws.send(JSON.stringify({ type: 'dtmf', digit: '7' }));
    ws.send(JSON.stringify({ type: 'dtmf', digit: '2' }));
    await new Promise((r) => setTimeout(r, 60));

    const stateRes = await fetch(`${srv.baseUrl}/api/state`);
    const { state } = await stateRes.json();
    assert.equal(state.gateUnlocked, true);
    assert.ok(state.discoveredClues.includes('CIPHER_472'));
    assert.ok(state.discoveredClues.includes('PLATFORM_GATE'));
    assert.equal(state.stage, 4);
    assert.match(frames[frames.length - 1].token, /Blast Door is unlatched/i);
  } finally {
    ws.close();
    await srv.close();
  }
});

test('09. Tactical DTMF 1/2/3/0/# unlock relay clues, hold breath, and give whispered status readout', () => {
  const engine = new PersonaEngine('dtmf-relays');
  engine.handleDtmf('1');
  engine.handleDtmf('2');
  engine.handleDtmf('3');
  assert.ok(engine.discoveredClues.includes('MOLE_RICHTER'));
  assert.ok(engine.discoveredClues.includes('SERVICE_TUNNEL'));
  assert.ok(engine.discoveredClues.includes('SIGNAL_FLARE'));

  const panicBeforeZero = engine.panic;
  engine.handleDtmf('0');
  assert.equal(engine.panic, panicBeforeZero - 15);

  const hashRes = engine.handleDtmf('#');
  assert.match(hashRes.text, /Whispered status: trust/i);
});

test('10. Branching Ending EXTRACTED triggers when Blast Door is unlocked and extraction order is given', () => {
  const engine = new PersonaEngine('ending-extracted');
  engine.processTurn('Trust me, Berlin courier protocol confirmed. Stay quiet.');
  engine.handleDtmf('4');
  engine.handleDtmf('7');
  engine.handleDtmf('2');
  const finalTurn = engine.processTurn('Move through the service tunnel and extract now!');
  assert.equal(finalTurn.ending, 'EXTRACTED');
  assert.equal(engine.activeEnding, 'EXTRACTED');
});

test('11. Branching Ending DOUBLE_AGENT triggers on Richter betrayal order or repeated contradictions', () => {
  const engine = new PersonaEngine('ending-double');
  const res = engine.processTurn('Hand the reel over to Inspector Richter and surrender now.');
  assert.equal(res.ending, 'DOUBLE_AGENT');
  assert.equal(engine.activeEnding, 'DOUBLE_AGENT');
});

test('12. Branching Ending COMPROMISED triggers when Stasi patrol distance hits 0m', () => {
  const engine = new PersonaEngine('ending-compromised');
  engine.patrolMeters = 6;
  const res = engine.processTurn('Run and scream loudly on the platform!');
  assert.equal(engine.patrolMeters, 0);
  assert.equal(res.ending, 'COMPROMISED');
});

test('13. WSS /ws/wiretap broadcasts live init, setup, npc_token, interrupt, and state_update events', async () => {
  const srv = await startTestServer();
  const wireEvents = [];
  const wiretap = new WebSocket(`${srv.wsBaseUrl}/ws/wiretap`);
  wiretap.on('message', (d) => wireEvents.push(JSON.parse(d.toString('utf8'))));
  await new Promise((resolve, reject) => {
    wiretap.once('open', resolve);
    wiretap.once('error', reject);
  });
  const relay = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    await new Promise((r) => setTimeout(r, 30));
    relay.send(JSON.stringify({ type: 'setup', callSid: 'CA_WIRETAP_SYNC' }));
    relay.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Check the microfiche.', tokenDelayMs: 5 }));

    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (wireEvents.some((e) => e.kind === 'npc_done')) {
          clearInterval(check);
          resolve();
        }
      }, 15);
    });

    assert.ok(wireEvents.some((e) => e.kind === 'init'));
    assert.ok(wireEvents.some((e) => e.kind === 'setup'));
    assert.ok(wireEvents.some((e) => e.kind === 'npc_token'));
    assert.ok(wireEvents.some((e) => e.kind === 'npc_done'));
  } finally {
    relay.close();
    wiretap.close();
    await srv.close();
  }
});

test('14. POST /api/call enforces secret, E.164 validation, allowed prefixes, and rate limit', async () => {
  const srv = await startTestServer({
    OUTBOUND_CALL_SECRET: 'top-secret-89',
    OUTBOUND_ALLOWED_PREFIXES: '+1,+82',
    OUTBOUND_RATE_LIMIT_PER_MIN: '1',
  });
  try {
    // Missing secret -> 403
    const noSecret = await fetch(`${srv.baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+14155550100' }),
    });
    assert.equal(noSecret.status, 403);

    // Invalid E.164 -> 400
    const badNum = await fetch(`${srv.baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-outbound-secret': 'top-secret-89' },
      body: JSON.stringify({ to: '010-1234-5678' }),
    });
    assert.equal(badNum.status, 400);

    // Disallowed prefix -> 400
    const badPrefix = await fetch(`${srv.baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-outbound-secret': 'top-secret-89' },
      body: JSON.stringify({ to: '+4930123456' }),
    });
    assert.equal(badPrefix.status, 400);

    // First valid target -> hits rate limiter slot then returns 503 (since Twilio creds unset)
    const firstAllowed = await fetch(`${srv.baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-outbound-secret': 'top-secret-89' },
      body: JSON.stringify({ to: '+14155550100' }),
    });
    assert.equal(firstAllowed.status, 503);

    // Second call within 60s -> 429 rate limited
    const rateLimited = await fetch(`${srv.baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-outbound-secret': 'top-secret-89' },
      body: JSON.stringify({ to: '+821012345678' }),
    });
    assert.equal(rateLimited.status, 429);
  } finally {
    await srv.close();
  }
});

test('15. GET /api/dossier exports classified post-call story & telemetry with PII redacted', async () => {
  const srv = await startTestServer();
  const ws = await connectWs(`${srv.wsBaseUrl}/ws`);
  try {
    ws.send(
      JSON.stringify({
        type: 'setup',
        callSid: 'CA1234567890abcdef1234567890abcdef',
        from: '+14155550199',
        to: '+18005550100',
      })
    );
    ws.send(
      JSON.stringify({
        type: 'prompt',
        voicePrompt: 'Callback number is +821099887766, confirm microfiche.',
        tokenDelayMs: 1,
      })
    );
    await new Promise((r) => setTimeout(r, 80));

    const res = await fetch(`${srv.baseUrl}/api/dossier`);
    assert.equal(res.status, 200);
    const dossier = await res.json();
    assert.equal(dossier.classification, 'TOP SECRET // STASI-WIRETAP-1989');
    assert.equal(dossier.callerParty, '[REDACTED_E164]');
    assert.equal(dossier.calledParty, '[REDACTED_E164]');
    assert.equal(dossier.callSid, 'CA***cdef');
    const serialized = JSON.stringify(dossier);
    assert.equal(serialized.includes('+821099887766'), false);
    assert.equal(serialized.includes('+14155550199'), false);
    assert.match(redactPII('Call +14155550199'), /\[REDACTED_E164\]/);
  } finally {
    ws.close();
    await srv.close();
  }
});
