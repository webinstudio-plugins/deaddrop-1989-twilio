# DeadDrop 1989 · v2.0

[![DeadDrop 1989 CI](https://github.com/webinstudio-plugins/deaddrop-1989-twilio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/webinstudio-plugins/deaddrop-1989-twilio/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-10B981)](./LICENSE)

**[Play the Browser Payphone Simulator](https://webinstudio-plugins.github.io/deaddrop-1989-twilio/)** · [Run a Twilio call](#live-twilio-conversationrelay-server) · [Inspect the engine](./shared/relay.mjs)

> “Keep your voice down. Maren Voss, Platform B. I have the reel. There are boots on the stairs. Who gave you this frequency?”

**East Berlin, 9 November 1989.** A courier is trapped on the abandoned U-Bahn platform under Alexanderplatz. You have a payphone, a code name and the only open line. Talk Maren past a Stasi foot patrol and get her stolen microfiche to the Spree. Interrupt her when the patrol turns. She’ll remember which words she got out.

Built for **The Voice-First NPC**, Track 2 of the [Twilio Voice AI Hackathon](https://twilio.devpost.com/rules).

[![The browser simulator showing Maren, the closing patrol, three clues and the payphone](./assets/01_wiretap_platform_console.png)](https://webinstudio-plugins.github.io/deaddrop-1989-twilio/)

## Try a mission in one minute

1. Choose **Verify cover**, or say “Sparrow sent me. Stay calm. Is the seal intact?” Watch Trust and Panic move in opposite directions.
2. Press **B** while Maren speaks. If she’s quiet, **Trigger Mid-Sentence Barge-In** starts a new exchange and cuts it automatically. Inspect her spoken prefix, the discarded words and her change of tone. Reopen a cut from any **[INTERRUPTED]** badge.
3. Open **Wire Inspector**, filter to **interrupt**, then return to **Wiretap Console**. Calls continue while you inspect them.
4. Choose **Ask for cipher**. Press **4 → 7 → 2** on the keypad. Once the gate opens, choose **Extract now**.
5. Open **Dossier**. Try **Verify JSON**, **Simulate tamper** and **Export JSON**. **Open file** checks an earlier export locally. **Print briefing** includes the timeline and redacted transcript.

On a phone call, ask “What should I do?” or “What do the keys do?” for spoken guidance. You can play through the story without seeing the console. A caller’s choices move the patrol. Pausing to think is safe.

[Interruption repair](./assets/02_barge_in_maren_repair.png) · [ConversationRelay frames and TwiML](./assets/03_conversation_relay_wire.png) · [Completed dossier](./assets/04_redacted_dossier_checksum.png)

## Two ways to play

| Mode | Where it runs | What is connected |
| --- | --- | --- |
| **Browser Payphone Simulator** | [GitHub Pages](https://webinstudio-plugins.github.io/deaddrop-1989-twilio/) or the Node root `/` | This tab creates local ConversationRelay frames. No backend, credentials, Twilio call or paid model is required. |
| **Live Twilio ConversationRelay Server** | Node behind HTTPS and WSS, with a read-only monitor at `/live` | Twilio controls speech and keypad input over a signed connection. An authenticated observer sees redacted activity from the most recent session. |

In the simulator, use the three quick replies, type a line, or tap the microphone. **Sound settings** independently enables browser speech and dual-tone payphone audio. Both start muted. Recognition and synthesis depend on browser support and may use online speech services. The waveform visualizes speaking, key presses and cuts. It never records raw audio. Keyboard shortcuts work outside text fields. On mobile, **Keypad** and **Voice** jump between the controls.

### Payphone guide

| Key | What Maren hears or does |
| --- | --- |
| `1` | Intercept Richter on Sector IV, revealing `MOLE_RICHTER`. |
| `2` | Find the north drain and `SERVICE_TUNNEL`. |
| `3` | Hear the boatman’s pickup signal and find `SIGNAL_FLARE`. |
| `7` | Toggle floodlights. Cutting the lights gives 20 stealth and pushes the patrol back up to 18 m. |
| `0` | Hold breath. Panic drops 15, stealth rises 10 and the patrol backs off up to 6 m. |
| `#` | Get a whispered readout of trust, panic, stealth, distance and clues. |
| `4 → 7 → 2` | Enter the blast door cipher. The middle 7 and final 2 belong to the lock. The gate yields `CIPHER_472` and `PLATFORM_GATE`. |
| `*` or unused tones | A bell or a dead line attracts attention. A wrong cipher tone resets the latch. |

Ask about the reel to find `MICROFICHE_SEAL`. Each clue is recorded once. Find all six for an extra revelation on the boat. Trust, panic and stealth range from 0 to 100. Patrol distance ranges from 0 to 60 m.

<details>
<summary>Four endings and reproducible routes</summary>

| Outcome | Route from a fresh line |
| --- | --- |
| `EXTRACTED` | Verify cover, dial `472`, then say “Extract now.” The Spree route requires an open gate and at least 50 trust. |
| `GHOST_PROTOCOL` | Verify cover, tap `2` for the tunnel and `7` for darkness. Dial `472`, tap `0` and say “Silent extraction.” Keep at least 50 trust and 85 stealth. |
| `DOUBLE_AGENT` | Tap `1` for evidence. Say “Expose Richter.” An unsupported accusation won’t work. |
| `COMPROMISED` | Shout “Run!” four times, or repeatedly try dead frequencies. Zero distance, zero stealth or panic of 96 ends the mission. |

</details>

## Run locally

Use Node 22 or 24. No GPU or local model is needed.

```sh
npm ci --ignore-scripts
npm start
```

Open [localhost:8788](http://localhost:8788/). Use the HTTP server or Pages for ES modules. HTTPS or localhost enables Web Crypto. On a development server bound exclusively to loopback without a public origin or a monitor secret, [the monitor](http://localhost:8788/live) can be viewed locally. It waits for an authenticated relay connection. Simulator turns stay in their own tab.

## Live Twilio ConversationRelay Server

1. Run one Node instance behind a TLS endpoint that supports WebSocket upgrades. The [Dockerfile](./Dockerfile) runs as the Node user and listens on `0.0.0.0:8788`. [render.yaml](./render.yaml) supplies a Render blueprint. Use a host that can answer an incoming call promptly.
2. Supply private settings through the hosting service or copy [.env.example](./.env.example) to an ignored `.env` for local work. Set `NODE_ENV=production`, `PUBLIC_BASE_URL` to the exact external HTTPS origin with no path or query, `TWILIO_AUTH_TOKEN`, `TWILIO_ACCOUNT_SID` and a separate random `WIRETAP_SECRET`. Set `HOST=0.0.0.0` on a container network. Keep credentials out of client files, URLs and logs.
3. In a Twilio account with ConversationRelay enabled, configure the voice number’s incoming-call webhook to **POST** to `https://your-host.example/twiml`. Preserve `X-Twilio-Signature` on the webhook and WebSocket upgrade. The service returns the [ConversationRelay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay) below with an escaped greeting, provider and voice. The default is Google `en-US-Chirp3-HD-Aoede`. Use the [voice configuration guide](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration) to select a compatible pair.
4. For live AI dialogue, set `OPENAI_API_KEY` or `GEMINI_API_KEY` on the server. `LLM_MODEL` overrides the default model. An OpenAI-compatible endpoint can use `LLM_BASE_URL` with `OPENAI_API_KEY`. With neither key, the authored engine handles every turn.
5. Go to `/live` and enter the wiretap secret. **Standby** means the console is waiting for a call. Dial the configured number and ask Maren an open question such as “What does the air smell like?” Try the cipher and interrupt her while she speaks. The caller controls the phone. The monitor cannot send prompts or tones.

```xml
<Response>
  <Connect>
    <ConversationRelay url="wss://your-host.example/ws"
      interruptible="true" dtmfDetection="true"
      reportInputDuringAgentSpeech="any"
      ttsProvider="Google" voice="en-US-Chirp3-HD-Aoede"
      welcomeGreeting="Keep your voice down. Maren Voss, Platform B. I have the reel. There are boots on the stairs. Who gave you this frequency?" />
  </Connect>
</Response>
```

### Routes and privacy

| Route | Contract |
| --- | --- |
| `GET /api/health` | Readiness, active calls, monitor access and configuration flags. |
| `POST /twiml` | Validate the [Twilio HMAC-SHA1 request signature](https://www.twilio.com/docs/usage/security) against the exact external URL and sorted form fields. Missing token or invalid signature returns 403. Legacy GET also requires a valid signature. |
| `WSS /ws` | Require a signed upgrade and one `setup`. Verify the configured account before activating the session. |
| `POST /api/monitor` | Accept `X-Wiretap-Secret` in a same-origin request and set a one-hour HttpOnly, SameSite=Strict cookie, Secure in production. |
| `WSS /ws/wiretap` | Authenticated, read-only snapshot, redacted frames, live tokens and cut events. Concurrent callers have separate state. |
| `GET /api/state` and `GET /api/dossier` | Protected by the monitor cookie or `X-Wiretap-Secret`. Expose the latest redacted snapshot or the checksummed dossier. |
| `POST /api/call` | Optional outbound Calls API trigger. Send a JSON object with `to` and a separate `X-Outbound-Secret` header. Real calls can incur charges. |

Outbound dialing needs **all** Twilio credentials, `TWILIO_PHONE_NUMBER`, the public origin and `OUTBOUND_CALL_SECRET`. The destination must use E.164 syntax with 7–15 digits and match `OUTBOUND_ALLOWED_PREFIXES` (default `+1,+82`). Limit the list to intended destinations. The default rolling budget is five attempts per minute per process and 300 seconds per call. The server fixes the source number, webhook and duration. Set `OUTBOUND_RATE_LIMIT_PER_MIN` and `OUTBOUND_MAX_DURATION_SEC` to change the limits. Use only numbers whose owners consent to the call.

State lives in process memory. The last closed session expires 15 minutes after disconnect. Use a single instance for this monitor and limiter. For multiple replicas, share the call registry and outbound budget first. Never include private details in the configured greeting or in gameplay. Phone fields, recognizable E.164 numbers, email addresses, Twilio identifiers and known credential fields are masked on export and monitor egress. Free speech may still contain identifying details. Review exports before sharing them.

### Integrity check

The dossier uses a **deterministic SHA-256 integrity checksum of canonical PII-redacted JSON**. The browser and server sort object keys recursively, preserve array order, encode compact JSON as UTF-8 and hash the body without the top-level `checksum`. Session timestamps remain fixed between reads. Call IDs appear as `CA***xxxx` and phone numbers as `[REDACTED_E164]`. The simulator marks its call ID `SIMULATOR-LOCAL`.

**Simulate tamper** changes trust on a copy and compares it to the stored checksum. The original remains available for export. This is an unkeyed integrity check. Anyone who rewrites both content and checksum can produce a matching pair. It does not establish authorship.

## How a cut changes the story

```mermaid
flowchart LR
  Phone[Phone] <--> Twilio[Twilio ConversationRelay]
  Twilio -->|signed POST /twiml| Node[Node server]
  Twilio <-->|WSS /ws| Node
  Node <--> S[RelaySession per call]
  S <--> P[PersonaEngine]
  S <-->|open dialogue only| AI[Optional AI narrator]
  S -->|redacted WSS /ws/wiretap| M[Live monitor]
  S -->|redacted JSON| D[Dossier]
  Browser[Browser Payphone Simulator] <--> Local[Local RelaySession and PersonaEngine]
  Local --> D
```

The [shared relay](./shared/relay.mjs) consumes [ConversationRelay messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages). `setup` records the TwiML greeting once. Only final `prompt` messages advance a turn. `dtmf` uses the same [persona engine](./shared/persona-engine.mjs). A nonfatal `error` appears on the wire and in the timeline. Each completed reply sends exactly one final `text` with `last: true`. A completed mission sends `end` with its outcome after a playback grace period on the server.

On a call, Twilio reports the words heard before interruption. The simulator constructs its own interrupt frame from browser speech word boundaries when available, otherwise from the text delivered so far.

1. Maren’s intended sentence stays outside the transcript. Streaming commits each token with its original spaces.
2. An `interrupt` cancels the active job through `AbortController`. The transcript is replaced with the exact `utteranceUntilInterrupt`, including an empty prefix, a split word or trailing space. The log retains `durationUntilInterruptMs` and the discarded suffix. If the reported wording differs from the plan, the suffix is marked unavailable.
3. A frightened Maren flinches. A trusted handler gets a tactical pivot. Her reaction leads the next reply once. Only the game engine can award clues or choose an ending. The optional [AI adapter](./server/llm-adapter.mjs) receives redacted context for unrecognized speech, buffers provider events and checks the result before speaking. A provider error or timeout falls back to an authored line.
4. `bargeInAbortMs` measures the local cancellation call. The benchmark separately times the whole local repair. Both exclude Twilio transport, speech recognition, audio playback and network latency. A cut after generation completes has no abort latency. Browser timings may round to zero.

## Reproduce the checks

```sh
npm run check
npm test
npm run bench
npx playwright install --only-shell chromium
npm run test:browser
npm run capture
npm audit
```

- `npm run verify` combines parity, Node tests, Chromium playthroughs and audit once Chromium is installed. [CI](./.github/workflows/ci.yml) runs on Node 22 and 24 with CUDA disabled and Chromium in CPU-only mode. Tests use real local HTTP and WebSocket connections. Provider responses and outbound dialing are mocked.
- The [200-trial benchmark](./scripts/measure.mjs) uses deterministic turn and cut inputs with real clocks in Node and Chromium. Every trial requires an aborted signal, exact prefix and suffix, no late tokens, and no false final token. The local abort p95 must be below 1 ms.
- Browser tests exercise all three views at 1440×900, 1280×800 and 390×844. They check layout, endings, tone generation, speech fallbacks, exports, print output and the authenticated monitor. `npm run capture` plays one mission to create the four PNGs in [assets](./assets/).
- Edit [shared](./shared/) and run `npm run sync`. The server imports the engine directly from that source. [public](./public/) and [docs](./docs/) contain byte-identical copies of every shared file. Pages publishes `main /docs`. The inspector uses a TwiML template in the simulator and server configuration on the connected monitor.
- After Pages deploys, `npm run check:pages` compares each public asset with the shared source and plays through the published site in CPU-only Chromium. This separate check needs network access.

## Track 2 submission checklist

The [official rules](https://twilio.devpost.com/rules) set the submission deadline at **25 January 2027, 5 pm Pacific**. For judging, connect a real Twilio number and AI backend, supply the project number and a dial-in or authorized outbound path, and keep access available through judging. Include the public repository, an English project description and a public YouTube demo showing the working phone experience. Aim for under three minutes. The Pages link demonstrates the local simulator only.

## License

[MIT](./LICENSE). Bundled [Barlow Condensed](./shared/fonts/barlow-condensed-license.txt) and [IBM Plex Mono](./shared/fonts/ibm-plex-mono-license.txt) fonts use the SIL Open Font License 1.1.
