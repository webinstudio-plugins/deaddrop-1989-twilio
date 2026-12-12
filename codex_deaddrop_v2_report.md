# DeadDrop 1989 v2.0 · Verification report

**13 December 2026 KST** · [Game build `d038d3e`](https://github.com/webinstudio-plugins/deaddrop-1989-twilio/commit/d038d3e858353443c883587f25c4c67ae9fddccf) · [GitHub Actions passed](https://github.com/webinstudio-plugins/deaddrop-1989-twilio/actions/runs/49003095551) · [Pages deployed](https://github.com/webinstudio-plugins/deaddrop-1989-twilio/actions/runs/49003094136)

[Browser Payphone Simulator](https://webinstudio-plugins.github.io/deaddrop-1989-twilio/) returned **HTTP 200**. All 21 public assets matched the 235,556 source bytes. The three Git trees (`shared/`, `public/`, `docs/`) shared the same tree ID `e6dbe43` across 22 files each, including `.nojekyll`. A Chromium playthrough on Pages reached `EXTRACTED` with 6 clues and 1 interruption, verified the dossier, rejected a changed copy and recorded 0 backend connections or browser errors.

## Local measurements

| Runtime | Tests passed | Exact cuts | Abort p95 | Full local repair p95 |
| --- | ---: | ---: | ---: | ---: |
| Node 22.24.0 | 217/217 | 200/200 | 0.1731 ms | 0.4585 ms |
| Chromium on Node 22 | 23/23 | 200/200 | 0.1 ms | 0.3 ms |
| Node 24.22.1 | 217/217 | 200/200 | 0.1830 ms | 0.4913 ms |
| Chromium on Node 24 | 23/23 | 200/200 | 0.1 ms | 0.3 ms |

Windows and GitHub’s Ubuntu runners passed **240/240 tests per Node version** including Chromium 160.0.8195.19. The Ubuntu runs measured abort p95 of 0.0165 ms on Node 22.23.5 and 0.0402 ms on Node 24.22.3. The [benchmark](./scripts/measure.mjs) times actual `AbortController.abort()` and separately measures local interrupt handling. These measurements exclude network, speech processing and phone playback.

- **Browser** · CPU only, CUDA disabled. 3 views at 1440×900, 1280×800 and 390×844. 0 console errors, uncaught exceptions or failed requests. 4 endings reached. [Four 1440×900 captures](./assets/) came from one simulator mission.
- **Production package** · A clean `npm ci --omit=dev` install passed on both Node versions with signed webhook validation, real local relay and monitor sockets, barge-in, DTMF, access controls and a redacted dossier. An interrupted local HTTP model stream closed without leaking its partial reply. Docker was unavailable. No live PSTN calls, paid provider requests or physical mic recordings were made.
- **Privacy** · The deterministic SHA-256 integrity checksum of canonical PII-redacted JSON verified across browser and Node. `npm audit` reported 0 vulnerabilities. No tracked `.env`, MP4 or MP3 files. `deaddrop_live_demo_2026.mp4` remains local and ignored.
- **Submission** · GitHub reports a public MIT repository. The [Track 2 rules](https://twilio.devpost.com/rules) still require real Twilio judging access with an AI backend and a public YouTube demo. This release does not submit an entry or provision phone service.
