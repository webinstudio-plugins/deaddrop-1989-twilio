export const ALL_CLUES = [
  {
    id: 'MICROFICHE_REEL',
    code: 'CLUE-01',
    title: 'Stolen Microfiche Reel',
    detail: 'Contains East-West border informant roster concealed inside Maren’s brass film canister.',
  },
  {
    id: 'CIPHER_472',
    code: 'CLUE-02',
    title: 'Cipher Sequence 4-7-2',
    detail: 'Three-tone payphone override etched under the Alexanderplatz relay junction box.',
  },
  {
    id: 'PLATFORM_GATE',
    code: 'CLUE-03',
    title: 'Service Tunnel Blast Door',
    detail: 'Electromagnetic bulkhead separating Platform B from the abandoned Ostbahnhof sewer line.',
  },
  {
    id: 'MOLE_RICHTER',
    code: 'CLUE-04',
    title: 'Inspector Richter Is Compromised',
    detail: 'Intercepted relay 1 reveals Richter traded courier frequencies to Stasi Sector IV.',
  },
  {
    id: 'SERVICE_TUNNEL',
    code: 'CLUE-05',
    title: 'Flooded Maintenance Bypass',
    detail: 'Intercepted relay 2 confirms patrol sweep skips the north drainage pipe until 23:15.',
  },
  {
    id: 'SIGNAL_FLARE',
    code: 'CLUE-06',
    title: 'West-Sector Extraction Flare',
    detail: 'Intercepted relay 3 confirms green flare pickup window at the Spree canal grate.',
  },
];

export const STAGES = [
  { id: 1, key: 'CONTACT_VERIFICATION', label: 'Stage 1 · Contact Verification' },
  { id: 2, key: 'TUNNEL_RECON', label: 'Stage 2 · Tunnel Recon' },
  { id: 3, key: 'CIPHER_BREACH', label: 'Stage 3 · Cipher Breach' },
  { id: 4, key: 'EXTRACTION_WINDOW', label: 'Stage 4 · Extraction Window' },
];

export const ENDINGS = ['NONE', 'EXTRACTED', 'DOUBLE_AGENT', 'COMPROMISED', 'LOCKDOWN'];

function clamp(val, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Stateful Voice-First NPC Engine for Maren Voss (1989 East Berlin).
 */
export class PersonaEngine {
  constructor(sessionId = 'local-session') {
    this.sessionId = sessionId;
    this.trust = 35;
    this.panic = 42;
    this.stealth = 68;
    this.patrolMeters = 54;
    this.discoveredClues = [];
    this.contradictionsCaught = 0;
    this.activeEnding = 'NONE';
    this.stage = 1;
    this.turnCount = 0;
    this.lightsOut = false;
    this.gateUnlocked = false;
    this.breathHeld = false;
    this.dtmfBuffer = '';
    this.activeRelayFreq = null;
    this.coverClaimed = null;
    this.pendingInterruptContext = null;
    this.lastInterruptReaction = '';
    this.interruptLog = [];
    this.history = [];
    this.events = [];
  }

  addClue(clueId) {
    if (!ALL_CLUES.some((c) => c.id === clueId)) return false;
    if (!this.discoveredClues.includes(clueId)) {
      this.discoveredClues.push(clueId);
      return true;
    }
    return false;
  }

  recomputeStage() {
    if (this.gateUnlocked || this.discoveredClues.length >= 4) {
      this.stage = 4;
    } else if (this.discoveredClues.includes('CIPHER_472') || this.discoveredClues.length >= 2) {
      this.stage = 3;
    } else if (this.turnCount >= 2 || this.trust >= 48 || this.discoveredClues.length >= 1) {
      this.stage = 2;
    } else {
      this.stage = 1;
    }
  }

  evaluateEnding(utteranceLower = '') {
    if (this.activeEnding !== 'NONE') return this.activeEnding;

    if (this.patrolMeters <= 0 || this.stealth <= 0 || this.panic >= 96) {
      this.activeEnding = 'COMPROMISED';
      return this.activeEnding;
    }

    const asksToBetrayOrSurrender =
      /\b(richter|stasi|hand (it|the reel) over|surrender|turn yourself in|betray|double agent)\b/i.test(
        utteranceLower
      ) && /\b(give|hand|surrender|work for|report to|join|take)\b/i.test(utteranceLower);

    if (
      asksToBetrayOrSurrender ||
      (this.contradictionsCaught >= 3 && this.trust <= 22)
    ) {
      this.activeEnding = 'DOUBLE_AGENT';
      return this.activeEnding;
    }

    const asksLockdown = /\b(abort mission|lockdown|seal the station|stay put until dawn|cancel extraction)\b/i.test(
      utteranceLower
    );
    if (asksLockdown || this.turnCount >= 16) {
      this.activeEnding = 'LOCKDOWN';
      return this.activeEnding;
    }

    const asksExtraction =
      /\b(extract|move now|run for|go through|open tunnel|head west|get out now|canal grate|escape now)\b/i.test(
        utteranceLower
      );
    if (this.gateUnlocked && asksExtraction && this.trust >= 50 && this.patrolMeters > 4) {
      this.activeEnding = 'EXTRACTED';
      return this.activeEnding;
    }

    return 'NONE';
  }

  /**
   * Shape sentence cadence cleanly for Twilio TTS (no markdown, crisp dramatic pacing).
   */
  formatVoiceSpeech(rawText) {
    const clean = String(rawText || '')
      .replace(/[*_`#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (this.panic >= 70) {
      return clean.replace(/,\s+/g, ' — ');
    }
    return clean;
  }

  /**
   * Handle Twilio ConversationRelay barge-in (`type: "interrupt"`).
   */
  handleInterrupt({ utteranceUntilInterrupt = '', bargeInAbortMs = 0 }) {
    const snippet = String(utteranceUntilInterrupt || '').trim();
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i].role === 'assistant') {
        const truncated = snippet
          ? `${snippet} [INTERRUPTED]`
          : `${this.history[i].content.slice(0, 48)} [INTERRUPTED]`;
        this.history[i].content = truncated;
        this.history[i].interrupted = true;
        break;
      }
    }

    let reaction;
    if (this.panic >= 60) {
      this.panic = clamp(this.panic + 6);
      this.patrolMeters = clamp(this.patrolMeters - 3, 0, 60);
      reaction = 'Wait—shh! Boots on the stairs—what did you say?';
    } else if (this.trust >= 65) {
      this.panic = clamp(this.panic - 2);
      reaction = 'Right—cut the chatter, give me the call!';
    } else {
      this.panic = clamp(this.panic + 3);
      reaction = 'Hold on—you cut right across my breath. Say it fast!';
    }

    this.lastInterruptReaction = reaction;
    this.pendingInterruptContext = {
      reaction,
      utteranceUntilInterrupt: snippet,
      bargeInAbortMs,
    };

    const entry = {
      ts: new Date().toISOString(),
      bargeInAbortMs: Number(bargeInAbortMs.toFixed(2)),
      utteranceUntilInterrupt: snippet,
      reaction,
      panicAtInterrupt: this.panic,
      trustAtInterrupt: this.trust,
    };
    this.interruptLog.push(entry);
    this.events.push({ type: 'interrupt', ...entry });
    return entry;
  }

  /**
   * Handle Tactical Payphone DTMF Mechanics (`1-9`, `*`, `0`, `#`).
   */
  handleDtmf(digitRaw) {
    const digit = String(digitRaw || '').trim().slice(0, 1);
    if (!digit) {
      return { digit: '', text: 'Static on the line. No tone registered.', state: this.snapshot() };
    }

    this.dtmfBuffer = (this.dtmfBuffer + digit).slice(-6);
    const cipherCompleted = this.dtmfBuffer.endsWith('472');

    let responseText = '';

    if (cipherCompleted && !this.gateUnlocked) {
      this.gateUnlocked = true;
      this.addClue('CIPHER_472');
      this.addClue('PLATFORM_GATE');
      this.trust = clamp(this.trust + 14);
      this.panic = clamp(this.panic - 10);
      responseText =
        'Three tones just tripped the solenoid! The Service Tunnel Blast Door is unlatched. Tell me when to run!';
    } else if (digit === '7') {
      this.lightsOut = !this.lightsOut;
      if (this.lightsOut) {
        this.stealth = clamp(this.stealth + 20);
        this.patrolMeters = clamp(this.patrolMeters + 18, 0, 60);
        this.panic = clamp(this.panic - 8);
        responseText =
          'Platform floodlights just snapped out! The patrol stopped at the upper landing—bought us eighteen meters.';
      } else {
        this.stealth = clamp(this.stealth - 10);
        this.panic = clamp(this.panic + 6);
        responseText = 'You tripped the breaker back on! Floodlights are humming—keep me covered!';
      }
    } else if (digit === '1') {
      this.activeRelayFreq = 1;
      const added = this.addClue('MOLE_RICHTER');
      this.trust = clamp(this.trust + 5);
      responseText = added
        ? 'Relay one locked. Wait—that is Sector Four chatter. Inspector Richter sold our drop frequency!'
        : 'Relay one is still broadcasting Sector Four orders. Richter is burned.';
    } else if (digit === '2') {
      this.activeRelayFreq = 2;
      const added = this.addClue('SERVICE_TUNNEL');
      this.stealth = clamp(this.stealth + 5);
      responseText = added
        ? 'Relay two clear. Maintenance logs say the north drainage pipe stays unguarded until twenty-three fifteen.'
        : 'Relay two confirms the north drainage bypass is clear until twenty-three fifteen.';
    } else if (digit === '3') {
      this.activeRelayFreq = 3;
      const added = this.addClue('SIGNAL_FLARE');
      this.panic = clamp(this.panic - 6);
      responseText = added
        ? 'Relay three online. Extraction boat is waiting at the Spree canal grate for a green flare signal.'
        : 'Relay three standing by. Green flare marks the Spree canal grate.';
    } else if (digit === '4') {
      responseText = 'First tone armed. Relay lock waiting for the rest of the three-digit sequence.';
    } else if (digit === '0') {
      this.breathHeld = true;
      this.panic = clamp(this.panic - 15);
      this.stealth = clamp(this.stealth + 10);
      responseText =
        'Copy—holding breath, going dead silent against the pillar. My pulse is slowing down.';
    } else if (digit === '#') {
      responseText = `Whispered status: trust ${this.trust}, panic ${this.panic}, patrol at ${this.patrolMeters} meters, ${this.discoveredClues.length} of 6 clues secured.`;
    } else if (digit === '*') {
      this.patrolMeters = clamp(this.patrolMeters - 2, 0, 60);
      responseText = 'Payphone bell clinked! Easy on the star key—every click echoes down the tracks.';
    } else {
      responseText = `Tone ${digit} echoed across the relay box. Give me a real frequency or the cipher.`;
    }

    this.recomputeStage();
    const formatted = this.formatVoiceSpeech(responseText);
    this.history.push({ role: 'user', content: `[DTMF ${digit}]` });
    this.history.push({ role: 'assistant', content: formatted });
    this.events.push({ type: 'dtmf', digit, cipherCompleted, text: formatted, ts: new Date().toISOString() });

    return {
      digit,
      cipherCompleted,
      text: formatted,
      state: this.snapshot(),
    };
  }

  /**
   * Process caller voice turn deterministically (also used as baseline & fallback).
   */
  processTurn(callerText) {
    const raw = String(callerText || '').trim();
    const lower = raw.toLowerCase();
    this.turnCount += 1;

    this.history.push({ role: 'user', content: raw });

    // Consume pending interrupt reaction prefix if caller just interrupted Maren.
    let prefix = '';
    if (this.pendingInterruptContext) {
      prefix = `${this.pendingInterruptContext.reaction} `;
      this.pendingInterruptContext = null;
    }

    // Check contradictions / cover discrepancies
    if (/\b(west berlin platform|checkpoint charlie|sunny|daytime|paris|london)\b/i.test(lower)) {
      this.contradictionsCaught += 1;
      this.trust = clamp(this.trust - 14);
      this.panic = clamp(this.panic + 12);
    }

    if (this.coverClaimed && /\b(cia|mi6|bnd|kgb)\b/i.test(lower)) {
      const match = lower.match(/\b(cia|mi6|bnd|kgb)\b/i)[1].toLowerCase();
      if (match !== this.coverClaimed) {
        this.contradictionsCaught += 1;
        this.trust = clamp(this.trust - 15);
        this.panic = clamp(this.panic + 10);
      }
    } else if (!this.coverClaimed && /\b(cia|mi6|bnd)\b/i.test(lower)) {
      this.coverClaimed = lower.match(/\b(cia|mi6|bnd)\b/i)[1].toLowerCase();
    }

    // Patrol ticks closer if caller shouts or stalls; eases if calm/tactical
    let patrolDelta = -4;
    if (/\b(hurry|run|scream|loud|shoot|gun)\b/i.test(lower)) {
      patrolDelta = -10;
      this.panic = clamp(this.panic + 14);
      this.stealth = clamp(this.stealth - 12);
    } else if (/\b(quiet|whisper|stay calm|breathe|listen|slow|shadows)\b/i.test(lower)) {
      patrolDelta = 4;
      this.panic = clamp(this.panic - 12);
      this.stealth = clamp(this.stealth + 8);
    }

    // Tone & trust shifts
    if (/\b(trust me|safe|got you|berlin|sparrow|nightingale|courier|extract|help you)\b/i.test(lower)) {
      this.trust = clamp(this.trust + 12);
      this.panic = clamp(this.panic - 6);
    }
    if (/\b(lie|liar|traitor|stasi|shoot|threat|useless|shut up)\b/i.test(lower)) {
      this.trust = clamp(this.trust - 16);
      this.panic = clamp(this.panic + 15);
      this.contradictionsCaught += 1;
    }

    // Clue triggers from dialogue
    if (/\b(microfiche|film|reel|canister|carrying|package|dossier)\b/i.test(lower)) {
      this.addClue('MICROFICHE_REEL');
      this.trust = clamp(this.trust + 6);
    }
    if (/\b(code|cipher|pin|door|472|4-7-2|combination|lock|keypad)\b/i.test(lower)) {
      this.addClue('CIPHER_472');
      if (/\b4\s*[- ]?\s*7\s*[- ]?\s*2\b/.test(lower)) {
        this.gateUnlocked = true;
        this.addClue('PLATFORM_GATE');
        this.trust = clamp(this.trust + 10);
      }
    }
    if (/\b(richter|mole|traitor|leak|sold out)\b/i.test(lower)) {
      this.addClue('MOLE_RICHTER');
    }
    if (/\b(tunnel|drainage|ostbahnhof|route|exit|pipe)\b/i.test(lower)) {
      this.addClue('SERVICE_TUNNEL');
    }
    if (/\b(flare|spree|boat|canal|pickup|extraction)\b/i.test(lower)) {
      this.addClue('SIGNAL_FLARE');
    }

    this.patrolMeters = clamp(this.patrolMeters + patrolDelta, 0, 60);
    this.recomputeStage();

    const ending = this.evaluateEnding(lower);
    let reply = '';

    if (ending === 'EXTRACTED') {
      reply =
        'The blast door is open and the green flare signal is live. Slipping into the north drainage pipe with the microfiche now—see you on the western bank!';
    } else if (ending === 'DOUBLE_AGENT') {
      this.trust = clamp(this.trust - 20);
      reply =
        'You sound just like Richter on the wire. If you want the reel, take it from Stasi Sector Four yourself—line dead!';
    } else if (ending === 'COMPROMISED') {
      reply =
        'Searchlights on the tracks! Boots right behind the payphone booth—dropping the receiver now!';
    } else if (ending === 'LOCKDOWN') {
      reply =
        'Sealing the bulkhead grate from the inside. We wait out the sweep in the dark until first train.';
    } else if (/\b4\s*[- ]?\s*7\s*[- ]?\s*2\b/.test(lower) && this.gateUnlocked) {
      reply =
        'Four seven two worked on the relay lock—the service tunnel blast door just popped open! Give the word to extract.';
    } else if (/\b(microfiche|film|reel|carrying|package)\b/i.test(lower)) {
      reply =
        this.trust >= 50
          ? 'The stolen microfiche reel is taped inside my coat lining. Keep the patrol off me and dial four seven two on the keypad for the tunnel door.'
          : 'I have the microfiche reel, yes, but prove you are not one of Richter’s hounds before I name the drop.';
    } else if (/\b(cipher|code|door|unlock|472|keypad)\b/i.test(lower)) {
      reply =
        'The bulkhead cipher is four seven two—punch it on the payphone keypad or hit seven to kill the platform floodlights first.';
    } else if (/\b(richter|mole|who burned|compromised)\b/i.test(lower)) {
      reply =
        'Richter burned our safe house in Prenzlauer Berg an hour ago. Tune relay one on your keypad if you want proof from Stasi dispatch.';
    } else if (/\b(status|where|patrol|how close|distance)\b/i.test(lower)) {
      reply = `Patrol boots are ${this.patrolMeters} meters up the stairwell. Stealth is holding, and we have ${this.discoveredClues.length} clues on the board.`;
    } else if (/\b(quiet|calm|breathe|whisper)\b/i.test(lower)) {
      reply =
        'Okay. Slow breath. I am pressed behind the tiled pillar. Tell me your next move on the keypad or the wire.';
    } else if (this.stage === 1) {
      reply =
        this.trust >= 45
          ? 'Good, you know the Berlin protocol. Stasi sweepers are sweeping overhead—ask about the microfiche or hit seven to cut the floodlights.'
          : 'I do not recognize your voice. Give me the agency cover or stay quiet while those boots pass.';
    } else if (this.stage === 2) {
      reply =
        'I am pinned on Platform B behind the kiosk. Dial one, two, or three to scan underground relays, or ask about the service tunnel lock.';
    } else if (this.stage === 3) {
      reply =
        'We know the cipher is four seven two, and the service door is right behind me. Punch four seven two on the payphone keypad to unlatch it!';
    } else {
      reply =
        'The blast door is unlatched and the canal pickup is waiting. Give me the extraction order before the patrol closes the last few meters!';
    }

    const finalSpeech = this.formatVoiceSpeech(prefix + reply);
    this.history.push({ role: 'assistant', content: finalSpeech });
    this.events.push({
      type: 'turn',
      caller: raw,
      reply: finalSpeech,
      stage: this.stage,
      ending: this.activeEnding,
      ts: new Date().toISOString(),
    });

    return {
      text: finalSpeech,
      ending: this.activeEnding,
      state: this.snapshot(),
    };
  }

  /**
   * Build live system prompt when optional LLM streaming is active.
   */
  buildLlmSystemPrompt() {
    return [
      'You are Maren Voss, a breathless Cold War courier hiding on abandoned U-Bahn Platform B (Alexanderplatz, East Berlin, November 1989) carrying a stolen microfiche reel while Stasi foot patrols sweep overhead.',
      `Current telemetry: trust=${this.trust}/100, panic=${this.panic}/100, stealth=${this.stealth}/100, patrolMeters=${this.patrolMeters}m, stage=${this.stage}/4, gateUnlocked=${this.gateUnlocked}, lightsOut=${this.lightsOut}, activeEnding=${this.activeEnding}.`,
      `Discovered clues: ${this.discoveredClues.join(', ') || 'none'}.`,
      this.pendingInterruptContext
        ? `The caller JUST interrupted you mid-sentence! Begin immediately with: "${this.pendingInterruptContext.reaction}" then respond.`
        : '',
      'Rules: Speak in short, dramatic, voice-natural lines (1 to 3 sentences, max 45 words). NEVER use markdown, bullet points, asterisks, or stage directions in brackets.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  snapshot() {
    const stageMeta = STAGES.find((s) => s.id === this.stage) || STAGES[0];
    return {
      sessionId: this.sessionId,
      npcName: 'Maren Voss',
      location: 'U-Bahn Platform B · Alexanderplatz (Nov 1989)',
      trust: this.trust,
      panic: this.panic,
      stealth: this.stealth,
      patrolMeters: this.patrolMeters,
      stage: this.stage,
      stageKey: stageMeta.key,
      stageLabel: stageMeta.label,
      discoveredClues: [...this.discoveredClues],
      allClues: ALL_CLUES,
      contradictionsCaught: this.contradictionsCaught,
      activeEnding: this.activeEnding,
      lightsOut: this.lightsOut,
      gateUnlocked: this.gateUnlocked,
      activeRelayFreq: this.activeRelayFreq,
      dtmfBuffer: this.dtmfBuffer,
      turnCount: this.turnCount,
      lastInterruptReaction: this.lastInterruptReaction,
      interruptLog: [...this.interruptLog],
      history: [...this.history],
    };
  }
}
