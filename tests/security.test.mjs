import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { fixture, synthetic, sampleSetup } from './helpers.mjs';
import { computeTwilioSignature, verifyTwilioSignature, OutboundRateLimiter, validateOutboundTarget } from '../server/twilio-security.mjs';
import { getConfig } from '../server/config.mjs';
import { canonicalJSON, checksum, verifyDossier, redact, redactPII } from '../shared/dossier.mjs';
import { RelaySession } from '../shared/relay.mjs';

test('HMAC-SHA1 signs URL + sorted field names and values, no separators', () => {
  const token = synthetic();
  const url = 'https://voice.example/twiml?q=%2f';
  const fields = { Z: 'two', From: '+14155550100', A: 'Été', Digits: ['9', '2', '2'] };
  const expected = createHmac('sha1', token).update(url + 'AÉtéDigits2Digits9From+14155550100Ztwo').digest('base64');
  assert.equal(computeTwilioSignature(token, url, fields), expected);
  assert.equal(verifyTwilioSignature({ authToken: token, fullUrl: url, params: fields, signatureHeader: expected }).valid, true);
  assert.equal(verifyTwilioSignature({ authToken: token, fullUrl: url, params: fields, signatureHeader: expected + ' ' }).valid, false);
});
test('sliding window expires individual slots at the 60 second boundary', () => {
  const limiter = new OutboundRateLimiter(2);
  assert.deepEqual(limiter.check('a', 10), { allowed: true, remaining: 1 });
  assert.deepEqual(limiter.check('a', 30123), { allowed: true, remaining: 0 });
  assert.equal(limiter.check('a', 60009).allowed, false);
  assert.equal(limiter.check('b', 60009).allowed, true);
  assert.equal(limiter.check('a', 60010).allowed, true);
  assert.equal(limiter.check('a', 60011).allowed, false);
  assert.equal(limiter.check('a', 90123).allowed, true);
});
for (const [desc, input] of [
  ['national number', '01012345678'], ['country zero', '+012345678'], ['space', '+1 4155550100'],
  ['trailing space', '+14155550100 '], ['over 15 digits', '+1234567890123456'], ['short', '+123456'],
  ['prefix outside policy', '+4930123456'], ['extension', '+14155550100x55'], ['non-string', 1234567],
  ['absent', undefined], ['structured number', { number: '+14155550100' }],
]) {
  test(`target guard rejects ${desc}`, () => assert.equal(validateOutboundTarget(input).valid, false));
}
test('configured allowlist fails closed if empty or malformed', () => {
  for (const list of [[], ['+'], [''], ['1']]) assert.equal(validateOutboundTarget(sampleSetup.from, list).valid, false);
});
test('two configured prefixes, min length and 15-digit max work', () => {
  for (const number of ['+1234567', '+821055550123', '+123456789012345']) {
    assert.deepEqual(validateOutboundTarget(number), { valid: true, number });
  }
});
test('invalid numeric config cannot turn off limits', () => {
  const config = getConfig({ OUTBOUND_ALLOWED_PREFIXES: ',,', OUTBOUND_MAX_DURATION_SEC: '0', OUTBOUND_RATE_LIMIT_PER_MIN: 'NaN' });
  assert.deepEqual(config.outboundAllowedPrefixes, []);
  assert.equal(config.outboundMaxDurationSec, 300);
  assert.equal(config.outboundRateLimitPerMin, 5);
});
test('public URL must be an HTTPS origin without path, userinfo or query', () => {
  for (const url of ['http://example.org', 'https://example.org/bad', 'https://me@example.org', 'https://example.org?x=1']) {
    assert.throws(() => getConfig({ PUBLIC_BASE_URL: url }));
  }
});
test('outbound guard enforces secret, JSON shape, E.164, prefix and shared rate budget', async t => {
  const secret = synthetic();
  const srv = await fixture(t, { OUTBOUND_CALL_SECRET: secret, OUTBOUND_RATE_LIMIT_PER_MIN: '1' });
  const headers = { 'X-Outbound-Secret': secret };
  const good = { to: sampleSetup.from };
  assert.equal((await srv.dial(good)).status, 403);
  assert.equal((await srv.dial({ ...good, secret: synthetic() })).status, 403);
  for (const body of ['{', 'null', [], {}, { to: '555' }, { to: '+4930123456' }]) {
    assert.equal((await srv.dial(body, headers)).status, 400);
  }
  assert.equal((await srv.dial(good, headers)).status, 503);
  const response = await srv.dial({ to: '+821055550123', secret }, { 'x-forwarded-for': '192.0.2.1' });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
});
function provision() {
  return { TWILIO_ACCOUNT_SID: 'AC' + synthetic(), TWILIO_PHONE_NUMBER: sampleSetup.to,
    PUBLIC_BASE_URL: 'https://fixed.example', OUTBOUND_CALL_SECRET: synthetic(), OUTBOUND_MAX_DURATION_SEC: '180' };
}
test('a configured number without an outbound secret cannot incur charges', async t => {
  const env = { ...provision(), OUTBOUND_CALL_SECRET: '' };
  let attempts = 0;
  const srv = await fixture(t, env, { requestCall: () => attempts++ });
  assert.equal((await srv.dial({ to: sampleSetup.from })).status, 503);
  assert.equal(attempts, 0);
});
test('mocked Twilio Calls API receives only server-pinned call parameters', async t => {
  const env = provision();
  let sent;
  const srv = await fixture(t, env, { requestCall: async (url, opts) => {
    sent = { url, opts };
    return Response.json({ sid: sampleSetup.callSid }, { status: 201 });
  } });
  const res = await srv.dial({ to: sampleSetup.from, secret: env.OUTBOUND_CALL_SECRET,
    TimeLimit: '9999', Url: 'https://ignored.example', From: sampleSetup.from });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).maxDurationSec, 180);
  assert.equal(sent.url, `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`);
  assert.equal(sent.opts.method, 'POST');
  assert.ok(sent.opts.headers.Authorization.startsWith('Basic '));
  assert.deepEqual(Object.fromEntries(new URLSearchParams(sent.opts.body)), {
    From: sampleSetup.to, To: sampleSetup.from, TimeLimit: '180', Url: 'https://fixed.example/twiml', Method: 'POST',
  });
});
for (const error of ['network', 'provider']) {
  test(`outbound ${error} failures do not echo private details`, async t => {
    const env = provision();
    const srv = await fixture(t, env, { requestCall: async () => {
      if (error === 'network') throw Error(sampleSetup.from);
      return Response.json({ message: sampleSetup.from }, { status: 400 });
    } });
    const res = await srv.dial({ to: sampleSetup.from, secret: env.OUTBOUND_CALL_SECRET });
    assert.equal(res.status, 502);
    assert.equal((await res.text()).includes(sampleSetup.from), false);
  });
}

test('redaction masks multiple numbers, formatted phones, call IDs, emails and account IDs', () => {
  const account = 'AC' + synthetic();
  const text = `${sampleSetup.from} +82 (10) 5555-0100 ${sampleSetup.callSid} x@y.example ${account}`;
  assert.equal(redactPII(text), '[REDACTED_E164] [REDACTED_E164] CA***1989 [REDACTED_EMAIL] [REDACTED_TWILIO_ID]');
});
test('redaction covers nested fields, unusual callers, access keys and unknown parameters', () => {
  const result = redact({ from: 'anonymous', callerName: 'Private', customParameters: { name: 'Private' },
    list: [{ authorization: 'Private', value: 'Bearer Private' }], 1: true });
  assert.ok(!JSON.stringify(result).includes('Private'));
  assert.equal(result.from, '[REDACTED_E164]');
  assert.equal(result[1], true);
});
test('redaction preserves mission time, cipher and classification', () => {
  const text = 'TOP SECRET // STASI-WIRETAP-1989, 4-7-2, 23:15';
  assert.equal(redactPII(text), text);
});
test('wire frames remove credential fields including nested header and config names', () => {
  const privateValue = synthetic();
  const fields = ['token', 'access_token', 'TWILIO_AUTH_TOKEN', 'authorization', 'api_key', 'Cookie',
    'Set-Cookie', 'x-outbound-secret', 'x-wiretap-secret', 'handoffData'];
  const nested = Object.fromEntries(fields.map(key => [key, privateValue]));
  const redacted = redact({ type:'text', token: 'Public narrative token', headers: nested, error: 'Basic ' + privateValue });
  assert.ok(!JSON.stringify(redacted).includes(privateValue));
  assert.equal(redacted.token, 'Public narrative token');
});
test('canonicalization sorts nested keys, preserves array order and Unicode', () => {
  const obj = { b: [2, 1, { z: 'β', a: '\n' }], a: false };
  assert.equal(canonicalJSON(obj), '{"a":false,"b":[2,1,{"a":"\\n","z":"β"}]}');
  assert.throws(() => canonicalJSON({ a: NaN }));
});
test('SHA-256 matches the independent Node hash on exact canonical bytes', async () => {
  const expected = createHash('sha256').update('{"a":"ß","b":[5,1]}').digest('hex');
  assert.equal(await checksum({ b: [5, 1], a: 'ß' }), expected);
  assert.equal(await checksum({ a: 'ß', b: [5, 1] }), expected);
});
test('dossier includes a checksum over only the canonical redacted body', async () => {
  const session = new RelaySession();
  session.receive(sampleSetup);
  const dossier = await session.dossier();
  const { checksum: hash, ...body } = dossier;
  assert.equal(hash, createHash('sha256').update(canonicalJSON(body)).digest('hex'));
  assert.equal(await verifyDossier(JSON.stringify(dossier, null, 2)), true);
  assert.equal(await verifyDossier(Object.fromEntries(Object.entries(dossier).reverse())), true);
});
test('checksum verifier rejects tampered content, extra fields, bad hashes and broken JSON', async () => {
  const dossier = await new RelaySession().dossier();
  for (const bad of [null, [], 'garbage', '{}', { ...dossier, checksum: '0'.repeat(64) },
    { ...dossier, outcome: 'EXTRACTED' }, { ...dossier, extra: 1 },
    { ...dossier, telemetry: { ...dossier.telemetry, panic: 100 } }]) {
    assert.equal(await verifyDossier(bad), false);
  }
});
