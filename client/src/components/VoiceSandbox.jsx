import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Send } from 'lucide-react';
import { getAiWsUrl } from '../lib/api';

export default function VoiceSandbox() {
  const [connected, setConnected] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [statusText, setStatusText] = useState('Disconnected');
  const [logs, setLogs] = useState([]);
  const [textInput, setTextInput] = useState('');

  const wsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const streamRef = useRef(null);
  const processorRef = useRef(null);
  const nextPlayTimeRef = useRef(0);

  const appendLog = (speaker, text) => {
    setLogs((prev) => [...prev, { speaker, text, ts: new Date().toLocaleTimeString() }]);
  };

  const playPcm24k = (arrayBuffer) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const int16 = new Int16Array(arrayBuffer);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }
    const audioBuf = ctx.createBuffer(1, float32.length, 24000);
    audioBuf.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextPlayTimeRef.current);
    src.start(startAt);
    nextPlayTimeRef.current = startAt + audioBuf.duration;
  };

  const disconnect = () => {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setMicActive(false);
    setConnected(false);
    setStatusText('Disconnected');
  };

  useEffect(() => () => disconnect(), []);

  const connectSandbox = async (withMic = true) => {
    disconnect();
    setStatusText('Connecting to /voice/web-test...');

    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    audioCtxRef.current = ctx;
    nextPlayTimeRef.current = ctx.currentTime;

    const ws = new WebSocket(getAiWsUrl('/voice/web-test'));
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = async () => {
      setConnected(true);
      setStatusText('Connected');
      if (withMic) {
        try {
          const mediaStream = await navigator.mediaDevices.getUserMedia({
            audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true },
          });
          streamRef.current = mediaStream;
          const source = ctx.createMediaStreamSource(mediaStream);
          const processor = ctx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          processor.onaudioprocess = (e) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const input = e.inputBuffer.getChannelData(0);
            const pcm16 = new Int16Array(input.length);
            for (let i = 0; i < input.length; i++) {
              const s = Math.max(-1, Math.min(1, input[i]));
              pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            ws.send(pcm16.buffer);
          };

          source.connect(processor);
          processor.connect(ctx.destination);
          setMicActive(true);
        } catch (micErr) {
          appendLog('system', `Microphone unavailable (${micErr.message}). You can still send text.`);
        }
      }
    };

    ws.onmessage = (evt) => {
      if (evt.data instanceof ArrayBuffer) {
        playPcm24k(evt.data);
        return;
      }
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'status' || msg.type === 'error') {
          setStatusText(msg.message);
          appendLog(msg.type, msg.message);
        } else if (msg.type === 'transcript') {
          appendLog(msg.speaker, msg.text);
        } else if (msg.type === 'interrupted') {
          nextPlayTimeRef.current = ctx.currentTime;
          appendLog('system', 'Barge-in detected: playback cleared.');
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setMicActive(false);
      setStatusText('Disconnected');
    };
  };

  const sendText = (e) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    appendLog('caller', trimmed);
    setTextInput('');
  };

  return (
    <section>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
        <Mic size={17} /> Live Mic Testing Sandbox (<code>/voice/web-test</code>)
      </h2>
      <p>
        Status: <span className="cses-tag cses-mono">{statusText}</span>
      </p>

      <div className="cses-form-row">
        {!connected ? (
          <>
            <button
              type="button"
              className="cses-btn cses-btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              onClick={() => connectSandbox(true)}
            >
              <Mic size={13} /> Start Mic Session
            </button>
            <button
              type="button"
              className="cses-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              onClick={() => connectSandbox(false)}
            >
              <MicOff size={13} /> Text-Only WebSocket
            </button>
          </>
        ) : (
          <button
            type="button"
            className="cses-btn cses-btn-danger"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            onClick={disconnect}
          >
            <PhoneOff size={13} /> End Session {micActive ? '(Mic Live)' : ''}
          </button>
        )}
      </div>

      <div className="cses-chat-log" style={{ height: '240px' }}>
        {logs.length === 0 ? (
          <p>Start a session to stream audio or send test prompts...</p>
        ) : (
          logs.map((l, i) => (
            <div key={i} className="cses-chat-msg cses-mono">
              [{l.ts}] <strong>{l.speaker}:</strong> {l.text}
            </div>
          ))
        )}
      </div>

      <form onSubmit={sendText} className="cses-form-row">
        <input
          type="text"
          style={{ flex: 1, minWidth: '240px' }}
          disabled={!connected}
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder={connected ? 'Send a test utterance over WebSocket...' : 'Connect first'}
        />
        <button
          type="submit"
          disabled={!connected}
          className="cses-btn cses-btn-primary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <Send size={13} /> Send
        </button>
      </form>
    </section>
  );
}
