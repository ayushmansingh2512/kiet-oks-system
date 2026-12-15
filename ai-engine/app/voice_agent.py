import asyncio
import json
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

import httpx
from fastapi import APIRouter, HTTPException, Request, Response, WebSocket, WebSocketDisconnect, status
from google.genai import types

from .audio_utils import (
    gemini_pcm24_to_twilio_ulaw_b64,
    twilio_ulaw_to_gemini_pcm16,
    verify_twilio_signature,
)
from .config import get_gemini_client, settings
from .graph_rag import query_oks

router = APIRouter(prefix="/voice", tags=["voice"])

DEFAULT_VOICE_CONFIG: Dict[str, Any] = {
    "isActive": True,
    "voiceTone": "helpful_warm",
    "voiceName": "Aoede",
    "greetingMessage": (
        "Hello! Welcome to KIET Group of Institutions Admissions and Academic Helpdesk. "
        "How can I help you today?"
    ),
    "systemPromptRules": (
        "Answer concisely for phone callers using verified KIET OKS knowledge. "
        "Always call query_oks before stating fees, dates, eligibility, or policies."
    ),
}


async def fetch_voice_config() -> Dict[str, Any]:
    if not settings.internal_api_key:
        return dict(DEFAULT_VOICE_CONFIG)
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                f"{settings.express_url}/api/internal/voice-config",
                headers={"X-Internal-API-Key": settings.internal_api_key},
            )
            if resp.status_code == 200:
                cfg = resp.json().get("config")
                if isinstance(cfg, dict):
                    return {**DEFAULT_VOICE_CONFIG, **cfg}
    except Exception as exc:
        print(f"[voice] Could not fetch VoiceAgentConfig from Express: {exc}")
    return dict(DEFAULT_VOICE_CONFIG)


async def save_call_log(payload: Dict[str, Any]) -> None:
    if not settings.internal_api_key:
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            await client.post(
                f"{settings.express_url}/api/internal/call-logs",
                headers={"X-Internal-API-Key": settings.internal_api_key},
                json=payload,
            )
    except Exception as exc:
        print(f"[voice] Failed to save CallLog to Express: {exc}")


def _build_live_config(voice_cfg: Dict[str, Any]) -> types.LiveConnectConfig:
    tone = voice_cfg.get("voiceTone", "helpful_warm")
    voice_name = voice_cfg.get("voiceName") or "Aoede"
    greeting = voice_cfg.get("greetingMessage") or DEFAULT_VOICE_CONFIG["greetingMessage"]
    rules = voice_cfg.get("systemPromptRules") or DEFAULT_VOICE_CONFIG["systemPromptRules"]

    system_instruction = (
        f"You are the official KIET Group of Institutions AI Phone Voice Agent.\n"
        f"Tone preset: {tone}.\n"
        f"Greeting to use when the call begins: \"{greeting}\"\n"
        f"Rules:\n{rules}\n"
        "IMPORTANT: Whenever the caller asks about KIET fees, admissions, eligibility, MCA, "
        "academics, policies, or campus life, you MUST call the `query_oks` tool first before answering. "
        "Keep spoken responses brief, clear, and natural for a phone call (2-3 sentences)."
    )

    query_oks_decl = types.FunctionDeclaration(
        name="query_oks",
        description=(
            "Query KIET's scoped Organizational Knowledge System (SQLite Graph-RAG) "
            "for admissions, fees, MCA, academics, policies, or student campus life."
        ),
        parameters=types.Schema(
            type=types.Type.OBJECT,
            properties={
                "query": types.Schema(
                    type=types.Type.STRING,
                    description="The caller's question or topic to look up in KIET OKS.",
                ),
                "department": types.Schema(
                    type=types.Type.STRING,
                    description="Department hint: 'MCA', 'Admissions', or 'ALL'.",
                ),
            },
            required=["query"],
        ),
    )

    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
            )
        ),
        system_instruction=types.Content(parts=[types.Part.from_text(text=system_instruction)]),
        tools=[types.Tool(function_declarations=[query_oks_decl])],
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )


async def _handle_tool_calls(
    session: Any,
    tool_call: Any,
    transcript: List[Dict[str, str]],
    tools_used: List[str],
    detected_depts: List[str],
) -> None:
    fn_responses: List[types.FunctionResponse] = []
    for fc in getattr(tool_call, "function_calls", []) or []:
        if fc.name == "query_oks":
            args = fc.args or {}
            q = str(args.get("query", "")).strip()
            dept = str(args.get("department", "General")).strip() or "General"
            res = await asyncio.to_thread(
                query_oks,
                query=q,
                user_department=dept,
            )
            routed_dept = res.get("routing", {}).get("department", "ALL")
            if routed_dept in ("MCA", "Admissions"):
                detected_depts.append(routed_dept)
            if "query_oks" not in tools_used:
                tools_used.append("query_oks")
            transcript.append(
                {
                    "speaker": "tool",
                    "text": f"query_oks(query={q!r}, routed={res.get('routing')})",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
            )
            fn_responses.append(
                types.FunctionResponse(
                    id=fc.id,
                    name=fc.name,
                    response={
                        "answer": res.get("answer", ""),
                        "routing": res.get("routing", {}),
                        "sources": [s.get("title") for s in res.get("sources", [])],
                    },
                )
            )
    if fn_responses:
        await session.send_tool_response(function_responses=fn_responses)


def _summarize_call(transcript: List[Dict[str, str]], caller: str, duration: int) -> str:
    spoken = [
        f"{t['speaker']}: {t['text']}"
        for t in transcript
        if t.get("speaker") in ("caller", "agent") and t.get("text")
    ]
    if not spoken:
        return f"Inbound call from {caller} ({duration}s). No speech transcript captured."
    preview = " | ".join(spoken[:6])
    return f"Call from {caller} ({duration}s). Highlights: {preview[:400]}"


@router.post("/incoming")
async def twilio_incoming_webhook(request: Request):
    """Twilio Programmable Voice webhook returning TwiML <Connect><Stream>."""
    form = await request.form()
    params = {k: str(v) for k, v in form.items()}

    if settings.twilio_auth_token:
        sig = request.headers.get("X-Twilio-Signature", "")
        forwarded_proto = request.headers.get("X-Forwarded-Proto", request.url.scheme)
        host = request.headers.get("X-Forwarded-Host") or request.headers.get("Host") or ""
        full_url = f"{forwarded_proto}://{host}{request.url.path}"
        if not verify_twilio_signature(full_url, params, sig, settings.twilio_auth_token):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid Twilio signature.",
            )

    voice_cfg = await fetch_voice_config()
    if not voice_cfg.get("isActive", True):
        twiml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            "<Say>Thank you for calling KIET Group of Institutions. "
            "Our AI voice helpdesk is currently offline. Please call back during office hours.</Say>"
            "<Hangup/>"
            "</Response>"
        )
        return Response(content=twiml, media_type="application/xml")

    if settings.public_ws_base_url:
        ws_base = settings.public_ws_base_url.rstrip("/")
    else:
        host = request.headers.get("X-Forwarded-Host") or request.headers.get("Host") or "localhost:8000"
        proto = "wss" if request.headers.get("X-Forwarded-Proto") == "https" or "ngrok" in host else "ws"
        ws_base = f"{proto}://{host}"

    stream_url = escape(f"{ws_base}/voice/stream")
    twiml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        "<Connect>"
        f'<Stream url="{stream_url}">'
        f'<Parameter name="caller" value="{escape(params.get("From", "Unknown"))}" />'
        f'<Parameter name="called" value="{escape(params.get("To", ""))}" />'
        "</Stream>"
        "</Connect>"
        "</Response>"
    )
    return Response(content=twiml, media_type="application/xml")


@router.websocket("/stream")
async def twilio_media_stream(websocket: WebSocket):
    """Bidirectional Twilio Media Streams <-> Gemini Live API bridge."""
    await websocket.accept()

    stream_sid = ""
    call_sid = f"local-{int(time.time())}"
    caller_number = "Unknown"
    called_number = ""
    started_at = datetime.now(timezone.utc)
    start_mono = time.monotonic()

    transcript: List[Dict[str, str]] = []
    tools_used: List[str] = []
    detected_depts: List[str] = []
    call_status = "completed"

    client = get_gemini_client()
    if client is None:
        await websocket.close(code=1011, reason="GEMINI_API_KEY not configured")
        return

    voice_cfg = await fetch_voice_config()
    live_config = _build_live_config(voice_cfg)

    try:
        async with client.aio.live.connect(
            model=settings.gemini_live_model,
            config=live_config,
        ) as session:
            # Trigger initial spoken greeting
            greeting = voice_cfg.get("greetingMessage") or DEFAULT_VOICE_CONFIG["greetingMessage"]
            await session.send_client_content(
                turns=types.Content(
                    role="user",
                    parts=[types.Part.from_text(text=f"A caller just connected. Greet them with: {greeting}")],
                ),
                turn_complete=True,
            )

            async def twilio_to_gemini():
                nonlocal stream_sid, call_sid, caller_number, called_number
                while True:
                    raw = await websocket.receive_text()
                    msg = json.loads(raw)
                    event = msg.get("event")

                    if event == "start":
                        start_data = msg.get("start", {})
                        stream_sid = start_data.get("streamSid", "")
                        call_sid = start_data.get("callSid", call_sid)
                        custom = start_data.get("customParameters", {}) or {}
                        caller_number = custom.get("caller", caller_number)
                        called_number = custom.get("called", called_number)
                    elif event == "media":
                        payload = msg.get("media", {}).get("payload")
                        if payload:
                            pcm16 = twilio_ulaw_to_gemini_pcm16(payload)
                            if pcm16:
                                await session.send_realtime_input(
                                    audio=types.Blob(data=pcm16, mime_type="audio/pcm;rate=16000")
                                )
                    elif event == "stop":
                        break

            async def gemini_to_twilio():
                while True:
                    async for response in session.receive():
                        sc = getattr(response, "server_content", None)
                        if sc:
                            if getattr(sc, "interrupted", False) and stream_sid:
                                # Barge-in: immediately clear Twilio outbound audio buffer
                                await websocket.send_text(
                                    json.dumps({"event": "clear", "streamSid": stream_sid})
                                )

                            in_tx = getattr(sc, "input_transcription", None)
                            if in_tx and getattr(in_tx, "text", None):
                                transcript.append(
                                    {
                                        "speaker": "caller",
                                        "text": in_tx.text.strip(),
                                        "timestamp": datetime.now(timezone.utc).isoformat(),
                                    }
                                )

                            out_tx = getattr(sc, "output_transcription", None)
                            if out_tx and getattr(out_tx, "text", None):
                                transcript.append(
                                    {
                                        "speaker": "agent",
                                        "text": out_tx.text.strip(),
                                        "timestamp": datetime.now(timezone.utc).isoformat(),
                                    }
                                )

                            model_turn = getattr(sc, "model_turn", None)
                            if model_turn and getattr(model_turn, "parts", None):
                                for part in model_turn.parts:
                                    inline = getattr(part, "inline_data", None)
                                    if inline and getattr(inline, "data", None) and stream_sid:
                                        b64_ulaw = gemini_pcm24_to_twilio_ulaw_b64(inline.data)
                                        if b64_ulaw:
                                            await websocket.send_text(
                                                json.dumps(
                                                    {
                                                        "event": "media",
                                                        "streamSid": stream_sid,
                                                        "media": {"payload": b64_ulaw},
                                                    }
                                                )
                                            )

                        tc = getattr(response, "tool_call", None)
                        if tc:
                            await _handle_tool_calls(
                                session, tc, transcript, tools_used, detected_depts
                            )

            t1 = asyncio.create_task(twilio_to_gemini())
            t2 = asyncio.create_task(gemini_to_twilio())
            done, pending = await asyncio.wait(
                [t1, t2], return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending:
                task.cancel()
            for task in done:
                exc = task.exception()
                if exc and not isinstance(exc, WebSocketDisconnect):
                    call_status = "failed"
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        call_status = "failed"
        print(f"[voice/stream] Error: {exc}")
    finally:
        duration_sec = max(1, int(time.monotonic() - start_mono))
        dept_final = detected_depts[-1] if detected_depts else "General"
        await save_call_log(
            {
                "callSid": call_sid,
                "streamSid": stream_sid,
                "callerNumber": caller_number,
                "calledNumber": called_number,
                "status": call_status,
                "durationSeconds": duration_sec,
                "departmentDetected": dept_final,
                "transcript": transcript,
                "summary": _summarize_call(transcript, caller_number, duration_sec),
                "toolsUsed": tools_used,
                "startedAt": started_at.isoformat(),
                "endedAt": datetime.now(timezone.utc).isoformat(),
            }
        )


@router.websocket("/web-test")
async def web_mic_test_sandbox(websocket: WebSocket):
    """
    Browser-based WebSocket Mic Testing Sandbox.
    Accepts 16 kHz PCM16 binary frames (or JSON text messages) and returns
    24 kHz PCM16 binary frames + JSON transcript/barge-in events.
    """
    await websocket.accept()
    client = get_gemini_client()

    if client is None:
        await websocket.send_text(
            json.dumps(
                {
                    "type": "status",
                    "mode": "oks_text_fallback",
                    "message": (
                        "GEMINI_API_KEY is not configured; live audio streaming is disabled. "
                        "Text queries sent here still test scoped SQLite Graph-RAG."
                    ),
                }
            )
        )
        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                text_data = msg.get("text")
                if text_data:
                    payload = json.loads(text_data)
                    if payload.get("type") == "text" and payload.get("text"):
                        res = await asyncio.to_thread(query_oks, query=payload["text"])
                        await websocket.send_text(
                            json.dumps(
                                {
                                    "type": "transcript",
                                    "speaker": "agent",
                                    "text": res.get("answer", ""),
                                    "routing": res.get("routing"),
                                }
                            )
                        )
        except WebSocketDisconnect:
            return
        return

    voice_cfg = await fetch_voice_config()
    live_config = _build_live_config(voice_cfg)
    transcript: List[Dict[str, str]] = []
    tools_used: List[str] = []
    detected_depts: List[str] = []

    try:
        async with client.aio.live.connect(
            model=settings.gemini_live_model,
            config=live_config,
        ) as session:
            await websocket.send_text(
                json.dumps({"type": "status", "mode": "gemini_live", "message": "Connected to Gemini Live"})
            )

            async def browser_to_gemini():
                while True:
                    msg = await websocket.receive()
                    if msg.get("type") == "websocket.disconnect":
                        break
                    if msg.get("bytes"):
                        await session.send_realtime_input(
                            audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000")
                        )
                    elif msg.get("text"):
                        data = json.loads(msg["text"])
                        if data.get("type") == "text" and data.get("text"):
                            await session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[types.Part.from_text(text=data["text"])],
                                ),
                                turn_complete=True,
                            )

            async def gemini_to_browser():
                while True:
                    async for response in session.receive():
                        sc = getattr(response, "server_content", None)
                        if sc:
                            if getattr(sc, "interrupted", False):
                                await websocket.send_text(json.dumps({"type": "interrupted"}))
                            in_tx = getattr(sc, "input_transcription", None)
                            if in_tx and getattr(in_tx, "text", None):
                                await websocket.send_text(
                                    json.dumps(
                                        {"type": "transcript", "speaker": "caller", "text": in_tx.text.strip()}
                                    )
                                )
                            out_tx = getattr(sc, "output_transcription", None)
                            if out_tx and getattr(out_tx, "text", None):
                                await websocket.send_text(
                                    json.dumps(
                                        {"type": "transcript", "speaker": "agent", "text": out_tx.text.strip()}
                                    )
                                )
                            model_turn = getattr(sc, "model_turn", None)
                            if model_turn and getattr(model_turn, "parts", None):
                                for part in model_turn.parts:
                                    inline = getattr(part, "inline_data", None)
                                    if inline and getattr(inline, "data", None):
                                        await websocket.send_bytes(inline.data)

                        tc = getattr(response, "tool_call", None)
                        if tc:
                            await _handle_tool_calls(
                                session, tc, transcript, tools_used, detected_depts
                            )

            t1 = asyncio.create_task(browser_to_gemini())
            t2 = asyncio.create_task(gemini_to_browser())
            _, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"[voice/web-test] Error: {exc}")
        try:
            await websocket.send_text(
                json.dumps({"type": "error", "message": f"Gemini Live error: {exc}"})
            )
        except Exception:
            pass
