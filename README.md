# DEADDROP 1989 — Voice-First NPC on Twilio ConversationRelay

> **Twilio Voice AI Hackathon — Track 2 (`The Voice-First NPC`)**
> East Berlin, November 1989. A breathless courier named **Maren Voss** is pinned on abandoned **U-Bahn Platform B (Alexanderplatz)** with a stolen microfiche reel while Stasi foot patrols sweep overhead. You are her voice on an underground payphone wire.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

---

## Why DeadDrop 1989 Is Voice-First

- **Sub-Millisecond Mid-Sentence Barge-In (`AbortController`)**: When you interrupt Maren over Twilio ConversationRelay (`type: "interrupt"`), the server aborts active token generation immediately, records `bargeInAbortMs`, truncates her spoken history to `utteranceUntilInterrupt` (`[INTERRUPTED]`), and triggers an **in-character emotional reaction** based on her live `panic` and `trust`.
- **Tactical Payphone DTMF Mechanics**: Use real telephone touch-tones mid-call—cut platform floodlights (`7`), scan underground relay frequencies (`1`, `2`, `3`), hold breath (`0`), request a whispered status readout (`#`), or punch in the 3-digit cipher (`4-7-2`) to unlatch the Service Tunnel Blast Door.
- **Zero Paid APIs Required (`$0` Out-of-the-Box)**: Ships with a deeply authored deterministic persona engine (`server/persona-engine.mjs`) and optional bring-your-own-key streaming via OpenAI, Gemini, or any OpenAI-compatible endpoint (`server/llm-adapter.mjs`).
- **Live 1989 East Berlin CRT Wiretap Console**: Retro phosphor-slate/amber/emerald/crimson browser console featuring a live animated waveform, U-Bahn Platform B SVG tactical radar, 6 clue chips, 4 branching endings, live ConversationRelay protocol frame inspector, and PII-redacted dossier export.

---

## Architecture

```
Caller Phone / Browser Payphone Simulator
   │
   ├── POST /twiml ──▶ HMAC-SHA1 X-Twilio-Signature Verification
   │                     └─ Returns <ConversationRelay url="wss://.../ws"
   │                        interruptible="true" dtmfDetection="true" />
   │
   ├── WSS /ws ───────▶ RelayHub (Twilio ConversationRelay Protocol)
   │                     ├─ setup / prompt / interrupt / dtmf / end
   │                     ├─ AbortController barge-in + utteranceUntilInterrupt repair
   │                     └─ PersonaEngine (Trust, Panic, Stealth, Patrol m, 6 Clues, 4 Endings)
   │                           └─ Optional streaming LLM (OpenAI / Gemini / Custom)
   │
   └── WSS /ws/wiretap ─▶ Live CRT Wiretap Console (public/)
                           ├─ Animated Waveform + SVG Platform Map
                           ├─ Touch-Tone Keypad (DTMF) + Protocol Frame Inspector
                           └─ GET /api/dossier (PII-Redacted JSON Export)
```

---

## Quick Start (`$0` Local Mode)

```bash
npm install
npm start
# Open http://localhost:8788
```

Run the automated test suite (`15` tests):

```bash
npm test
```

---

## Tactical Payphone DTMF Guide

| Key | Tactical Action | In-World Effect |
| :--- | :--- | :--- |
| `7` | **Cut Floodlights** | `+20` Stealth, pushes Stasi patrol back `+18m`, `-8` Panic |
| `4` → `7` → `2` | **3-Digit Blast Door Cipher** | Unlocks `CIPHER_472` & `PLATFORM_GATE` (enables `EXTRACTED` ending) |
| `1` | **Relay Frequency 1** | Intercepts Sector IV chatter (`MOLE_RICHTER` clue) |
| `2` | **Relay Frequency 2** | Intercepts maintenance bypass (`SERVICE_TUNNEL` clue) |
| `3` | **Relay Frequency 3** | Intercepts Spree canal pickup (`SIGNAL_FLARE` clue) |
| `0` | **Hold Breath / Silence** | `-15` Panic, `+10` Stealth |
| `#` | **Whispered Status** | Voice readout of Trust, Panic, Patrol distance, Clues found |

---

## Twilio & Production Setup

1. Copy `.env.example` to `.env` and set `PUBLIC_BASE_URL` (your HTTPS ngrok or Render URL).
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER` for live calls and strict `X-Twilio-Signature` validation.
3. Point your Twilio Phone Number's **A Call Comes In** webhook to `POST https://<your-domain>/twiml`.
4. Optional LLM: set `OPENAI_API_KEY` or `GEMINI_API_KEY` (or leave blank to run the `$0` deterministic persona engine).

---

## Security & Privacy Controls

- **HMAC-SHA1 `X-Twilio-Signature` Verification** on `/twiml` (`403` when invalid or missing unless `SKIP_TWILIO_SIGNATURE=true`).
- **Outbound Call Guardrails (`POST /api/call`)**: E.164 format check, `OUTBOUND_ALLOWED_PREFIXES` (`+1,+82` by default), sliding-window rate limiting, `OUTBOUND_MAX_DURATION_SEC`, and optional `OUTBOUND_CALL_SECRET`.
- **PII-Redacted Dossier (`GET /api/dossier`)**: Masks all E.164 phone numbers (`[REDACTED_E164]`) and Twilio Call SIDs (`CA***xxxx`).

---

## License

MIT — see [LICENSE](./LICENSE).
