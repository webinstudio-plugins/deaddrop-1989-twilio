// Redact at every egress, including historic snapshots, diagnostic frames and cut data.
export function redactPII(value) {
  if (typeof value !== 'string') return value;
  if (!/[+@]|%2b|(?:AC|SK|VX|CA)[a-f0-9]{32}|bearer|basic |token|api[_ -]?key|password|secret/i.test(value)) return value;
  if (value.includes('@')) value = value.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  return value
    .replace(/(?:AC|SK|VX)[a-f0-9]{32}/gi, '[REDACTED_TWILIO_ID]')
    .replace(/CA[a-f0-9]{32}/gi, sid => `CA***${sid.slice(-4)}`)
    .replace(/(?:\+|%2b)[1-9](?:[ \t().-]*\d){6,}/gi, '[REDACTED_E164]')
    .replace(/\b(?:(?:bearer|basic)\s+|(?:auth[_ -]?token|api[_ -]?key|password|secret)\s*[:=]\s*)\S+/gi, '[REDACTED_SECRET]');
}

const privateKeys = /^(?:accountSid|callerName|customParameters|handoffData|cookie|set-cookie)$|(?:^|[_-])(?:auth[_-]?token|access[_-]?token|token|authorization|api[_-]?key|secret|password)$/i;
const phoneKeys = /^(?:from|to|forwardedFrom|callerParty|calledParty)$/i;
export function redact(value, depth = 0) {
  if (depth > 16) return '[REDACTED]';
  if (Array.isArray(value)) return value.map(item => redact(item, depth + 1));
  if (!value || typeof value !== 'object') return redactPII(value);
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [
    redactPII(key),
    key === 'token' && value.type === 'text' && typeof v === 'string' ? redactPII(v) :
      privateKeys.test(key) ? '[REDACTED]' : phoneKeys.test(key) ? '[REDACTED_E164]' : redact(v, depth + 1),
  ]));
}

// Only these snapshot fields carry free text. Leave immutable game data and
// numeric telemetry alone on the per-turn path. Exports still use a full walk.
export function redactSnapshot(state) {
  return {
    ...state, sessionId: redactPII(state.sessionId),
    history: state.history.map(row => ({ ...row, content: redactPII(row.content) })),
    events: state.events.map(event => ({ ...event, label: redactPII(event.label) })),
    interruptLog: state.interruptLog.map(entry => ({
      ...entry, utteranceUntilInterrupt: redactPII(entry.utteranceUntilInterrupt),
      discardedContinuation: redactPII(entry.discardedContinuation),
    })),
  };
}

// Canonical form for finite JSON data. Sort keys recursively, retain array order
// and use JSON.stringify for primitive escaping and number representation.
export function canonicalJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + canonicalJSON(value[key])).join(',') + '}';
  }
  if ((typeof value === 'number' && !Number.isFinite(value)) || value === undefined) {
    throw new TypeError('Expected finite JSON data');
  }
  return JSON.stringify(value);
}

export async function checksum(payload) {
  const bytes = new TextEncoder().encode(canonicalJSON(payload));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('');
}

export async function verifyDossier(input) {
  try {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    const { checksum: expected, ...payload } = data;
    return typeof expected === 'string' && /^[0-9a-f]{64}$/.test(expected)
      && payload.schema === 'deaddrop/2' && await checksum(payload) === expected;
  } catch {
    return false;
  }
}

// Use session timestamps only. Reading an unchanged dossier must be repeatable.
export async function buildDossier(state, meta) {
  const { trust, panic, stealth, patrolMeters, stage, stageLabel, turnCount,
    contradictionsCaught, lightsOut, gateUnlocked, activeRelayFreq, breathHeld } = state;
  const payload = redact({
    schema: 'deaddrop/2',
    classification: 'TOP SECRET // STASI-WIRETAP-1989',
    operation: 'DEAD-DROP-ALEXANDERPLATZ',
    sessionId: state.sessionId,
    callSid: meta.callSid || (meta.mode === 'simulator' ? 'SIMULATOR-LOCAL' : null),
    callerParty: '[REDACTED_E164]',
    calledParty: '[REDACTED_E164]',
    source: meta.mode,
    startedAt: meta.startedAt,
    endedAt: meta.endedAt,
    status: meta.status,
    outcome: state.activeEnding,
    telemetry: { trust, panic, stealth, patrolMeters, stage, stageLabel, turnCount,
      contradictionsCaught, lightsOut, gateUnlocked, activeRelayFreq, breathHeld },
    discoveredClues: state.allClues.filter(c => state.discoveredClues.includes(c.id)),
    interruptTelemetry: state.interruptLog,
    transcript: state.history,
    timeline: state.events,
  });
  return { ...payload, checksum: await checksum(payload) };
}
