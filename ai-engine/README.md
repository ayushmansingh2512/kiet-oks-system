# KIET OKS AI & Twilio Voice Engine (`ai-engine`)

FastAPI service providing:
1. **SQLite WAL Scoped Graph-RAG** (`/ingest`, `/query-oks`)
2. **Twilio Programmable Voice Bidirectional Media Streams** (`POST /voice/incoming`, `WS /voice/stream`) bridged to **Gemini Live API** (`google-genai`)
3. **Browser Mic Testing Sandbox** (`WS /voice/web-test`)

---

## 1. Local Setup

```powershell
cd ai-engine
.\.venv\Scripts\Activate.ps1
copy .env.example .env
# Set GEMINI_API_KEY and match INTERNAL_API_KEY with server/.env
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Make sure the Express server (`server/`) is also running on port `5000` so FastAPI can fetch `VoiceAgentConfig` (`GET /api/internal/voice-config`) and save `CallLog` records (`POST /api/internal/call-logs`).

---

## 2. Exposing FastAPI with `ngrok`

Twilio needs a public HTTPS/WSS endpoint to reach your local FastAPI server:

```powershell
ngrok http 8000
```

Copy the forwarding domain (e.g., `https://your-subdomain.ngrok-free.app`).

Optional in `ai-engine/.env`:
- `PUBLIC_WS_BASE_URL=wss://your-subdomain.ngrok-free.app` (if omitted, FastAPI derives `wss://` from `X-Forwarded-Host` automatically).
- `TWILIO_AUTH_TOKEN=<your_twilio_auth_token>` (enables `X-Twilio-Signature` verification on `POST /voice/incoming`).

---

## 3. Twilio Console Webhook Configuration

1. Log in to the **Twilio Console** → **Phone Numbers** → **Manage** → **Active numbers**.
2. Select your Twilio phone number.
3. Under **Voice Configuration**:
   - **Configure with:** Webhook, TwiML Bin, Function, Studio Flow, Proxy Service
   - **A call comes in:** Webhook
   - **URL:** `https://your-subdomain.ngrok-free.app/voice/incoming`
   - **HTTP Method:** `POST`
4. Click **Save configuration**.
5. *(Optional)* Forward your personal phone number (conditional/unconditional call forwarding) to your Twilio number to test real inbound calls.

---

## 4. Audio Pipeline & Barge-In

- **Inbound (Twilio → Gemini):** Base64 G.711 μ-law (8 kHz) → 16-bit PCM (16 kHz) → Gemini Live `send_realtime_input`.
- **Outbound (Gemini → Twilio):** Gemini Live 16-bit PCM (24 kHz) → 8 kHz G.711 μ-law → base64 `media` event.
- **Barge-in:** When Gemini Live emits `interrupted`, FastAPI immediately sends Twilio's `{"event": "clear", "streamSid": ...}` event to stop playback.
- **Tool Calling:** Gemini Live invokes `query_oks(query, department)` against the scoped SQLite Graph-RAG before answering admissions, fee, policy, or campus-life questions.
