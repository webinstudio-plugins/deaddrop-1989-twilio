import { createHmac, timingSafeEqual } from 'node:crypto';
export { redactPII } from '../shared/dossier.mjs';

export function secretEquals(expected, provided) {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Twilio signs the exact external URL (including its encoded query), followed
// by the sorted form fields. Repeated values use Twilio's distinct/sorted order.
export function computeTwilioSignature(authToken, fullUrl, params = {}) {
  let payload = fullUrl;
  const form = params instanceof URLSearchParams;
  const keys = form ? [...new Set(params.keys())] : Object.keys(params);
  for (const key of keys.sort()) {
    const raw = form ? params.getAll(key) : params[key];
    const values = Array.isArray(raw) ? [...new Set(raw)].sort() : [raw];
    for (const value of values) payload += key + String(value ?? '');
  }
  return createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

export function verifyTwilioSignature({ authToken, signatureHeader, fullUrl, params }) {
  if (!authToken || !fullUrl || !signatureHeader) return { valid: false };
  return { valid: secretEquals(computeTwilioSignature(authToken, fullUrl, params), signatureHeader) };
}

// Production must pin its public origin. Never trust forwarded or Host
// headers to construct a webhook, call destination or socket for a customer.
export function buildRequestUrl(req, base = '') {
  if (base) return base + req.url;
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '')) return '';
  return `http://${req.headers.host}${req.url}`;
}

export function deriveWsUrl(req, base, path = '/ws') {
  const origin = base || new URL(buildRequestUrl(req)).origin;
  return origin.replace(/^https?:/, 'wss:') + path;
}

export function validUpgrade(req, config) {
  if (config.production && !config.publicBaseUrl) return false;
  const url = buildRequestUrl(req, config.publicBaseUrl);
  if (!url) return false;
  // Twilio Voice upgrades can sign the HTTP equivalent or WSS URL and
  // may append a trailing slash. Only the configured /ws route is eligible.
  return [url, url.replace(/^https?:/, 'wss:')].some(base =>
    [base, base + '/'].some(fullUrl => verifyTwilioSignature({
      authToken: config.twilioAuthToken, signatureHeader: req.headers['x-twilio-signature'], fullUrl,
    }).valid));
}

export function validateOutboundTarget(number, allowedPrefixes = ['+1', '+82']) {
  if (typeof number !== 'string' || !/^\+[1-9]\d{6,14}$/.test(number)) {
    return { valid: false, error: 'Invalid E.164 destination.' };
  }
  if (!allowedPrefixes.some(p => /^\+[1-9]\d*$/.test(p) && number.startsWith(p))) {
    return { valid: false, error: 'Destination prefix not permitted.' };
  }
  return { valid: true, number };
}

// The production caller uses a single server-wide budget so proxies or
// changing client addresses cannot multiply the number of chargeable calls.
export class OutboundRateLimiter {
  constructor(maxPerMinute = 5) {
    this.maxPerMinute = maxPerMinute;
    this.hits = new Map();
  }

  check(key = 'global', nowMs = Date.now()) {
    const hits = (this.hits.get(key) || []).filter(ts => ts > nowMs - 60000);
    const allowed = hits.length < this.maxPerMinute;
    if (allowed) hits.push(nowMs);
    this.hits.set(key, hits);
    return { allowed, remaining: this.maxPerMinute - hits.length };
  }
}

const cookieMac = (secret, expiry) => createHmac('sha256', secret)
  .update('monitor:' + expiry).digest('base64url');

export function monitorCookie(config) {
  const expiry = Date.now() + 3600000;
  const secure = config.publicBaseUrl || config.production ? '; Secure' : '';
  return `dd_monitor=${expiry}.${cookieMac(config.wiretapSecret, expiry)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600${secure}`;
}

export function sameOrigin(req, config) {
  if (!req.headers.origin) return true;
  const origin = config.publicBaseUrl || `http://${req.headers.host}`;
  return req.headers.origin === origin;
}

export function canMonitor(req, config) {
  if (!sameOrigin(req, config)) return false;
  if (!config.wiretapSecret) {
    return !config.production && !config.publicBaseUrl && ['127.0.0.1', '::1', 'localhost'].includes(config.host)
      && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      && Boolean(buildRequestUrl(req));
  }
  if (secretEquals(config.wiretapSecret, req.headers['x-wiretap-secret'])) return true;
  const cookie = /(?:^|;\s*)dd_monitor=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  return Boolean(cookie && Number(cookie[1]) > Date.now()
    && secretEquals(cookieMac(config.wiretapSecret, cookie[1]), cookie[2]));
}
