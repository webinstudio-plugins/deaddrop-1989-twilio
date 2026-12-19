import { GREETING, PROVIDER, VOICE } from '../shared/twiml.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Load lightweight .env values without third-party dependencies.
 */
export function loadDotEnv(cwd = process.cwd()) {
  const envPath = resolve(cwd, '.env');
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}


function limit(raw, fallback, max) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

export function getConfig(env = process.env) {
  const rawBase = env.PUBLIC_BASE_URL
    || env.RENDER_EXTERNAL_URL
    || (env.RENDER_EXTERNAL_HOSTNAME ? `https://${env.RENDER_EXTERNAL_HOSTNAME}` : '')
    || (env.FLY_APP_NAME ? `https://${env.FLY_APP_NAME}.fly.dev` : '');
  const publicBaseUrl = rawBase.replace(/\/+$/, '');
  if (publicBaseUrl) {
    const parsed = new URL(publicBaseUrl);
    if (parsed.protocol !== 'https:' || parsed.origin !== publicBaseUrl) {
      throw Error('PUBLIC_BASE_URL must be an HTTPS origin without credentials, path or query');
    }
  }
  const host = env.HOST || '127.0.0.1';
  return {
    port: Number(env.PORT || 8788), host, publicBaseUrl,
    production: env.NODE_ENV === 'production',
    wiretapSecret: env.WIRETAP_SECRET || '',
    twilioAccountSid: env.TWILIO_ACCOUNT_SID || '',
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
    twilioPhoneNumber: env.TWILIO_PHONE_NUMBER || '',
    outboundAllowedPrefixes: (env.OUTBOUND_ALLOWED_PREFIXES ?? '+1,+82')
      .split(',').map(p => p.trim()).filter(p => /^\+[1-9]\d{0,14}$/.test(p)),
    outboundMaxDurationSec: limit(env.OUTBOUND_MAX_DURATION_SEC, 300, 3600),
    outboundRateLimitPerMin: limit(env.OUTBOUND_RATE_LIMIT_PER_MIN, 5, 60),
    outboundCallSecret: env.OUTBOUND_CALL_SECRET || '',
    openAiApiKey: env.OPENAI_API_KEY || '',
    geminiApiKey: env.GEMINI_API_KEY || '',
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    anthropicBaseUrl: (env.ANTHROPIC_BASE_URL || '').replace(/\/+$/, ''),
    llmBaseUrl: (env.LLM_BASE_URL || '').replace(/\/+$/, ''),
    llmModel: env.LLM_MODEL || '',
    ttsVoice: env.CONVERSATION_RELAY_VOICE || VOICE,
    ttsProvider: env.CONVERSATION_RELAY_TTS_PROVIDER || PROVIDER,
    welcomeGreeting: (env.WELCOME_GREETING || GREETING).trim(),
  };
}
