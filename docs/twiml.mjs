// The simulator displays a template. Only the signed webhook supplies a real host.
export const GREETING = 'Keep your voice down. Maren Voss, Platform B. I have the reel. There are boots on the stairs. Who gave you this frequency?';
export const VOICE = 'en-US-Chirp3-HD-Aoede';
export const PROVIDER = 'Google';

function xml(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function buildTwiML(wsUrl, { ttsVoice = VOICE, ttsProvider = PROVIDER, welcomeGreeting = GREETING } = {}) {
  if (!wsUrl.startsWith('wss://')) throw new TypeError('ConversationRelay requires WSS');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <ConversationRelay url="${xml(wsUrl)}"`,
    '      interruptible="true" dtmfDetection="true"',
    '      reportInputDuringAgentSpeech="any"',
    `      ttsProvider="${xml(ttsProvider)}" voice="${xml(ttsVoice)}"`,
    `      welcomeGreeting="${xml(welcomeGreeting)}" />`,
    '  </Connect>',
    '</Response>',
  ].join('\n');
}
