# Scan2Fix

Scan2Fix is a Next.js diagnostic guidance app for household appliances, lighting,
Bluetooth devices, and vehicles. It combines user-entered symptoms, supported
hardware data, optional microphone analysis, and a clearly labeled simulator.
It does not automatically repair devices or infer physical measurements when no
data source provides them.

## What works today

- Device profiles and repair history are stored locally in IndexedDB.
- `/scan` can assess a selected simulator preset or JSON-lines telemetry over
  Web Serial. It also displays supported BLE peripheral metadata separately from
  the selected diagnostic target.
- Web Bluetooth currently reads supported battery and device-information
  characteristics. It does not provide generic appliance telemetry or issue
  control commands.
- Web Serial expects one JSON object per line, with numeric supported metric
  keys such as `V_AC`, `I_RMS`, and `TEMP_INT`. It is not an ELM327/OBD-II
  implementation.
- `/systems`, `/repairs`, `/live`, `/vault`, and `/setup` show the current
  assessment, repair guidance, local history, and available browser capabilities.
- `/agent` provides Chat, Talk, and Call views backed by the same device-scoped
  conversation history. Chat requires a configured Gemini API key. Backend
  transcription and speech require an OpenAI API key; browser speech APIs may
  be available as a Talk-mode alternative.
- `/get` explains browser installation and links to the Android and iOS build
  releases. The Android download is a debug-signed preview. The iOS IPA is
  unsigned and is not directly installable. On iPhone and iPad, use Safari's
  Add to Home Screen flow.

Simulator measurements are generated example data and are labeled as such.
They must not be interpreted as readings from a connected physical device.
Repair instructions are guidance, not a substitute for a qualified technician
when electrical, gas, battery, fire, pressure, or structural hazards are
possible.

## Local development

Requirements: Node.js 24 and npm 10.9.9. CI pins these versions to keep native
tooling and lockfile installs consistent.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. To use provider-backed agent features, set
`GEMINI_API_KEY` for chat and `OPENAI_API_KEY` for backend transcription and
text-to-speech. Optional model and voice settings are listed in `.env.example`.
Never put provider secrets in `NEXT_PUBLIC_*` variables.

Useful checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Cloudflare deployment

The production target is a Cloudflare Worker built with OpenNext:

```bash
npm run cf:build
npm run cf:preview
npm run cf:deploy
```

Configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` for deployment.
The token needs permission to deploy Workers and manage the configured route in
the `anchit-tandon.com` zone. The GitHub workflow runs lint, typecheck, tests,
production and Cloudflare builds before deployment, then checks that
`https://scan2fix.anchit-tandon.com/get` responds successfully. Configure both
values as repository or organization secrets before deploying.

Set provider secrets in the Worker environment, for example with
`npx wrangler secret put GEMINI_API_KEY` and
`npx wrangler secret put OPENAI_API_KEY`. The Worker also accepts optional
`GEMINI_MODEL`, `OPENAI_STT_MODEL`, `OPENAI_TTS_MODEL`, and `OPENAI_TTS_VOICE`
environment values. Agent routes rely on the configured Cloudflare rate-limit
binding; production requests fail explicitly if it is unavailable.

`npm run start` runs the standard Next.js server and is not the production
Cloudflare deployment path.

## Mobile builds

The Capacitor Android and iOS projects load the deployed HTTPS web app configured
by `SCAN2FIX_APP_URL`. GitHub Actions creates downloadable artifacts on builds.
On pushes to `main`, the workflows also update the `android-latest` and
`ios-latest` releases. Android output is a debug build and is not suitable for
Play Store distribution. The iOS output has no Apple signing identity or
provisioning profile; a developer must sign it before installing as a native
app. The PWA install flow is the user-installable iOS option in this repository.
