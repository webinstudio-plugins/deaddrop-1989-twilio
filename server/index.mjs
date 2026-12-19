import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, loadDotEnv } from './config.mjs';
import {
  buildRequestUrl, deriveWsUrl, OutboundRateLimiter, validateOutboundTarget, verifyTwilioSignature,
  canMonitor, secretEquals, monitorCookie, sameOrigin,
} from './twilio-security.mjs';
import { RelayHub } from './ws-relay.mjs';
import { buildTwiML } from '../shared/twiml.mjs';

const dir = fileURLToPath(new URL('../public/', import.meta.url));
const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32768) throw new RangeError('Payload too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function reject(res) {
  return json(res, 403, { error: 'Access denied' });
}

async function outbound(req, res, config, limiter, requestCall) {
  const raw = await readBody(req);
  let body;
  try { body = JSON.parse(raw); } catch { return json(res, 400, { error: 'Invalid JSON' }); }
  if (!body || Array.isArray(body) || typeof body !== 'object') return json(res, 400, { error: 'Invalid payload' });
  if (config.outboundCallSecret && !secretEquals(config.outboundCallSecret,
    req.headers['x-outbound-secret'] || body.secret)) return reject(res);
  const target = validateOutboundTarget(body.to, config.outboundAllowedPrefixes);
  if (!target.valid) return json(res, 400, { error: target.error });
  if (!limiter.check().allowed) {
    res.setHeader('Retry-After', '60');
    return json(res, 429, { error: 'Outbound rate limit exceeded' });
  }

  const { twilioAccountSid, twilioAuthToken, twilioPhoneNumber, publicBaseUrl, outboundMaxDurationSec } = config;
  if (!config.outboundCallSecret || !publicBaseUrl || !twilioAuthToken ||
    !/^AC[a-f0-9]{32}$/i.test(twilioAccountSid) || !/^\+[1-9]\d{6,14}$/.test(twilioPhoneNumber)) {
    return json(res, 503, { error: 'Outbound calling disabled' });
  }

  const form = new URLSearchParams({
    To: target.number, From: twilioPhoneNumber, Url: publicBaseUrl + '/twiml',
    TimeLimit: String(outboundMaxDurationSec), Method: 'POST',
  });
  const auth = Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString('base64');
  try {
    const response = await requestCall(
      `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Calls.json`,
      { method: 'POST', headers: { Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(), redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return json(res, 502, { error: 'Twilio rejected the request' });
    const { sid } = await response.json();
    return json(res, 201, { ok: true, callSid: sid, maxDurationSec: outboundMaxDurationSec });
  } catch {
    return json(res, 502, { error: 'Could not confirm the call. Check Twilio before retrying.' });
  }
}

export function createDeadDropServer(customEnv = null, { requestCall = fetch } = {}) {
  if (!customEnv) loadDotEnv();
  const config = getConfig(customEnv || process.env);
  const hub = new RelayHub(config);
  const limiter = new OutboundRateLimiter(config.outboundRateLimitPerMin);

  async function route(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; connect-src 'self'");
    const { method } = req;
    const pathname = req.url.split('?')[0];
    const read = method === 'GET' || method === 'HEAD';
    if (['/api/health', '/health', '/healthz'].includes(pathname) && read) {
      return json(res, 200, {
        ok: true, status: 'online', npcName: 'Maren Voss', version: '2.0.0',
        twilioConfigured: !!(config.publicBaseUrl && config.twilioAuthToken),
        activeCalls: hub.activeCalls, monitorAccess: canMonitor(req, config),
      });
    }
    if (pathname === '/api/monitor' && method === 'POST') {
      if (!sameOrigin(req, config) || !secretEquals(config.wiretapSecret, req.headers['x-wiretap-secret'])) return reject(res);
      res.setHeader('Set-Cookie', monitorCookie(config));
      return json(res, 200, { ok: true });
    }
    if (read && (pathname === '/api/state' || pathname === '/api/dossier')) {
      if (!canMonitor(req, config)) return reject(res);
      if (pathname === '/api/dossier') return json(res, 200, await hub.getDossier());
      return json(res, 200, hub.getLatestSession().snapshot());
    }
    if (pathname === '/twiml' && (method === 'GET' || method === 'POST')) {
      const fullUrl = buildRequestUrl(req, config.publicBaseUrl);
      if (!fullUrl || (config.production && !config.publicBaseUrl)) return reject(res);
      const raw = method === 'POST' ? await readBody(req) : '';
      if (raw && !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] || '')) return reject(res);
      const auth = verifyTwilioSignature({
        authToken: config.twilioAuthToken, signatureHeader: req.headers['x-twilio-signature'],
        fullUrl, params: new URLSearchParams(raw),
      });
      if (!auth.valid) return reject(res);
      const xml = buildTwiML(deriveWsUrl(req, config.publicBaseUrl), config);
      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      return res.end(xml);
    }
    if (pathname === '/api/call' && method === 'POST') return outbound(req, res, config, limiter, requestCall);

    if (!read) return json(res, 405, { error: 'Method not allowed' });
    const name = ['/', '/live'].includes(pathname) ? '/index.html' : pathname;
    const type = mimeTypes[extname(name)];
    if (type && /^\/(?:[a-z0-9-]+\/)*[a-z0-9_.-]+$/i.test(name)) {
      try {
        const file = await readFile(resolve(dir, '.' + name));
        res.writeHead(200, { 'Content-Type': type, 'Server-Timing': 'deaddrop;desc="relay"' });
        return res.end(file);
      } catch {
        // Unknown file, same response as a non-public path.
      }
    }
    return json(res, 404, { error: 'Not found' });
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch(error => {
      if (res.headersSent) return res.destroy();
      if (error instanceof RangeError) return json(res, 413, { error: 'Request too large' });
      json(res, 500, { error: 'Request failed' });
    });
  });
  hub.attachToServer(server);
  return { server, hub, config };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, config } = createDeadDropServer();
  server.listen(config.port, config.host, () => {
    console.log(`[DeadDrop 1989] http://${config.host}:${config.port}/ • monitor /live`);
  });
}
