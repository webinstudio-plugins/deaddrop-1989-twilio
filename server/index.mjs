import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv, getConfig } from './config.mjs';
import {
  buildRequestUrl,
  deriveWsUrl,
  OutboundRateLimiter,
  validateOutboundTarget,
  verifyTwilioSignature,
} from './twilio-security.mjs';
import { RelayHub } from './ws-relay.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export function createDeadDropServer(customEnv = null) {
  if (!customEnv) loadDotEnv();
  const config = getConfig(customEnv || process.env);
  const hub = new RelayHub(config);
  const limiter = new OutboundRateLimiter(config.outboundRateLimitPerMin);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = reqUrl.pathname;

    // 1. Health endpoint
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        status: 'online',
        npcName: 'Maren Voss',
        version: '1.0.0',
        twilioConfigured: Boolean(
          config.twilioAccountSid && config.twilioAuthToken && config.twilioPhoneNumber
        ),
        activeCalls: [...hub.sessions.values()].filter((s) => s.status === 'LIVE').length,
      });
    }

    // 2. State endpoint
    if (pathname === '/api/state' && req.method === 'GET') {
      const latest = hub.getLatestSession();
      return sendJson(res, 200, {
        status: latest.status,
        state: latest.engine.snapshot(),
      });
    }

    // 3. Classified Dossier export (PII-redacted)
    if (pathname === '/api/dossier' && req.method === 'GET') {
      return sendJson(res, 200, hub.getDossier());
    }

    // 4. TwiML ConversationRelay webhook
    if (pathname === '/twiml' && (req.method === 'POST' || req.method === 'GET')) {
      const rawBody = req.method === 'POST' ? await readBody(req) : '';
      const params =
        req.method === 'POST'
          ? Object.fromEntries(new URLSearchParams(rawBody))
          : {};

      const fullUrl = buildRequestUrl(req, config.publicBaseUrl);
      const sigResult = verifyTwilioSignature({
        authToken: config.twilioAuthToken,
        signatureHeader: req.headers['x-twilio-signature'],
        fullUrl,
        params,
        skipSignature: config.skipTwilioSignature,
      });

      if (!sigResult.valid) {
        return sendJson(res, 403, { error: 'Invalid Twilio signature', reason: sigResult.reason });
      }

      const wsUrl = deriveWsUrl(req, config.publicBaseUrl, '/ws');
      const twiml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<Response>',
        '  <Connect>',
        `    <ConversationRelay url="${escapeXml(wsUrl)}" ttsProvider="${escapeXml(config.ttsProvider)}" voice="${escapeXml(config.ttsVoice)}" interruptible="true" dtmfDetection="true" welcomeGreeting="${escapeXml(config.welcomeGreeting)}" />`,
        '  </Connect>',
        '</Response>',
      ].join('\n');

      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      return res.end(twiml);
    }

    // 5. Outbound call trigger with strict security guards
    if (pathname === '/api/call' && req.method === 'POST') {
      const rawBody = await readBody(req);
      let body = {};
      try {
        body = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON payload' });
      }

      if (config.outboundCallSecret) {
        const provided = req.headers['x-outbound-secret'] || body.secret || '';
        if (provided !== config.outboundCallSecret) {
          return sendJson(res, 403, { error: 'Unauthorized outbound call secret' });
        }
      }

      const targetCheck = validateOutboundTarget(body.to, config.outboundAllowedPrefixes);
      if (!targetCheck.valid) {
        return sendJson(res, 400, { error: targetCheck.error });
      }

      const clientIp = req.socket?.remoteAddress || 'unknown';
      const rate = limiter.check(clientIp);
      if (!rate.allowed) {
        return sendJson(res, 429, { error: 'Outbound rate limit exceeded. Try again in 60s.' });
      }

      if (!config.twilioAccountSid || !config.twilioAuthToken || !config.twilioPhoneNumber) {
        return sendJson(res, 503, {
          error: 'Twilio outbound credentials are not configured on this server.',
        });
      }

      const twimlUrl = `${config.publicBaseUrl || buildRequestUrl(req, '').replace('/api/call', '')}/twiml`;
      const form = new URLSearchParams({
        To: targetCheck.number,
        From: config.twilioPhoneNumber,
        Url: twimlUrl,
        TimeLimit: String(config.outboundMaxDurationSec),
      });

      const auth = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString(
        'base64'
      );
      const twilioRes = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${config.twilioAccountSid}/Calls.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        }
      );

      const twilioData = await twilioRes.json();
      if (!twilioRes.ok) {
        return sendJson(res, twilioRes.status, { error: twilioData.message || 'Twilio API error' });
      }

      return sendJson(res, 201, {
        ok: true,
        callSid: twilioData.sid,
        maxDurationSec: config.outboundMaxDurationSec,
      });
    }

    // 6. Static CRT Wiretap Console assets
    if (req.method === 'GET') {
      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolved = resolve(PUBLIC_DIR, `.${safePath}`);
      if (!resolved.startsWith(PUBLIC_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      try {
        const content = await readFile(resolved);
        const ext = extname(resolved);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        return res.end(content);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
    }

    return sendJson(res, 405, { error: 'Method Not Allowed' });
  });

  hub.attachToServer(server);
  return { server, hub, config };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server, config } = createDeadDropServer();
  server.listen(config.port, config.host, () => {
    console.log(`[DeadDrop 1989] CRT Wiretap & ConversationRelay listening on http://${config.host}:${config.port}`);
  });
}
