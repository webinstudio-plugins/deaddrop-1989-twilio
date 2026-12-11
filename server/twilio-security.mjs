import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Compute Twilio X-Twilio-Signature (HMAC-SHA1 base64 of URL + sorted POST params).
 */
export function computeTwilioSignature(authToken, fullUrl, params = {}) {
  let payload = fullUrl;
  if (params && typeof params === 'object') {
    const keys = Object.keys(params).sort();
    for (const key of keys) {
      payload += key + String(params[key] ?? '');
    }
  }
  return createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

/**
 * Verify X-Twilio-Signature using constant-time comparison.
 */
export function verifyTwilioSignature({
  authToken,
  signatureHeader,
  fullUrl,
  params = {},
  skipSignature = false,
}) {
  if (skipSignature || !authToken) {
    return { valid: true, reason: skipSignature ? 'skipped' : 'no-auth-token' };
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { valid: false, reason: 'missing-signature' };
  }

  const expected = computeTwilioSignature(authToken, fullUrl, params);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');

  if (expectedBuf.length !== actualBuf.length) {
    return { valid: false, reason: 'signature-length-mismatch' };
  }
  const ok = timingSafeEqual(expectedBuf, actualBuf);
  return { valid: ok, reason: ok ? 'verified' : 'signature-mismatch' };
}

/**
 * Reconstruct external request URL accounting for reverse-proxy headers.
 */
export function buildRequestUrl(req, publicBaseUrl = '') {
  const urlPath = req.url || '/';
  if (publicBaseUrl) {
    return `${publicBaseUrl}${urlPath}`;
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader || 'http')
    .split(',')[0]
    .trim();
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader).split(',')[0].trim();
  return `${proto}://${host}${urlPath}`;
}

export function deriveWsUrl(req, publicBaseUrl = '', path = '/ws') {
  const base = publicBaseUrl
    ? publicBaseUrl
    : (() => {
        const protoHeader = req.headers['x-forwarded-proto'];
        const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader || 'http')
          .split(',')[0]
          .trim();
        const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost')
          .toString()
          .split(',')[0]
          .trim();
        return `${proto}://${host}`;
      })();

  if (base.startsWith('https://')) {
    return `wss://${base.slice('https://'.length)}${path}`;
  }
  if (base.startsWith('http://')) {
    return `ws://${base.slice('http://'.length)}${path}`;
  }
  return `wss://${base}${path}`;
}

/**
 * Validate E.164 phone number and allowed prefix policy.
 */
export function validateOutboundTarget(toNumber, allowedPrefixes = ['+1', '+82']) {
  if (typeof toNumber !== 'string' || !/^\+[1-9]\d{6,14}$/.test(toNumber.trim())) {
    return { valid: false, error: 'Invalid E.164 destination number (expected +[country][number]).' };
  }
  const normalized = toNumber.trim();
  if (allowedPrefixes.length > 0 && !allowedPrefixes.some((p) => normalized.startsWith(p))) {
    return {
      valid: false,
      error: `Destination prefix not permitted. Allowed prefixes: ${allowedPrefixes.join(', ')}`,
    };
  }
  return { valid: true, number: normalized };
}

/**
 * Redact E.164 numbers and Call SIDs for PII-safe dossier export.
 */
export function redactPII(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\+[1-9]\d{6,14}/g, '[REDACTED_E164]')
    .replace(/\bCA[a-f0-9]{32}\b/gi, (sid) => `CA***${sid.slice(-4)}`);
}

/**
 * Simple sliding-window in-memory rate limiter for outbound calls.
 */
export class OutboundRateLimiter {
  constructor(maxPerMinute = 5) {
    this.maxPerMinute = maxPerMinute;
    this.hits = new Map();
  }

  check(key = 'global', nowMs = Date.now()) {
    const windowStart = nowMs - 60_000;
    const list = (this.hits.get(key) || []).filter((ts) => ts > windowStart);
    if (list.length >= this.maxPerMinute) {
      this.hits.set(key, list);
      return { allowed: false, remaining: 0 };
    }
    list.push(nowMs);
    this.hits.set(key, list);
    return { allowed: true, remaining: this.maxPerMinute - list.length };
  }
}
