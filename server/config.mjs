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

export function getConfig(env = process.env) {
  const allowedPrefixes = (env.OUTBOUND_ALLOWED_PREFIXES || '+1,+82')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: Number.parseInt(env.PORT || '8788', 10),
    host: env.HOST || '0.0.0.0',
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
    twilioAccountSid: env.TWILIO_ACCOUNT_SID || '',
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
    twilioPhoneNumber: env.TWILIO_PHONE_NUMBER || '',
    skipTwilioSignature: env.SKIP_TWILIO_SIGNATURE === 'true',
    outboundAllowedPrefixes: allowedPrefixes,
    outboundMaxDurationSec: Number.parseInt(env.OUTBOUND_MAX_DURATION_SEC || '300', 10),
    outboundRateLimitPerMin: Number.parseInt(env.OUTBOUND_RATE_LIMIT_PER_MIN || '5', 10),
    outboundCallSecret: env.OUTBOUND_CALL_SECRET || '',
    openAiApiKey: env.OPENAI_API_KEY || '',
    geminiApiKey: env.GEMINI_API_KEY || '',
    llmBaseUrl: (env.LLM_BASE_URL || '').replace(/\/+$/, ''),
    llmModel: env.LLM_MODEL || '',
    ttsVoice: env.CONVERSATION_RELAY_VOICE || 'en-US-Journey-F',
    ttsProvider: env.CONVERSATION_RELAY_TTS_PROVIDER || 'Google',
    welcomeGreeting:
      env.WELCOME_GREETING ||
      'Static clears. Keep your voice down. This is Maren Voss on Alexanderplatz Platform B. Who gave you this frequency?',
  };
}
