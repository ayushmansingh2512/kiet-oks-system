import base64
import hashlib
import hmac
from array import array
from typing import Mapping


# Precompute ITU-T G.711 mu-law -> 16-bit signed linear PCM lookup table
def _build_ulaw_decode_table() -> list[int]:
    table = []
    for u in range(256):
        u_inv = ~u & 0xFF
        sign = u_inv & 0x80
        exponent = (u_inv >> 4) & 0x07
        mantissa = u_inv & 0x0F
        sample = ((mantissa << 3) + 0x84) << exponent
        sample -= 0x84
        table.append(-sample if sign else sample)
    return table


_ULAW_DECODE_TABLE = _build_ulaw_decode_table()


def _linear_to_ulaw_sample(sample: int) -> int:
    """Encode one 16-bit signed PCM sample to 8-bit G.711 mu-law."""
    sign = 0x80 if sample < 0 else 0
    if sample < 0:
        sample = -sample
    if sample > 32635:
        sample = 32635
    sample += 0x84

    exponent = 7
    exp_mask = 0x4000
    while exponent > 0 and not (sample & exp_mask):
        exponent -= 1
        exp_mask >>= 1

    mantissa = (sample >> (exponent + 3)) & 0x0F
    return (~(sign | (exponent << 4) | mantissa)) & 0xFF


def ulaw_to_pcm16(ulaw_bytes: bytes) -> array:
    """Convert 8-bit G.711 mu-law bytes to 16-bit signed PCM array('h')."""
    return array("h", (_ULAW_DECODE_TABLE[b] for b in ulaw_bytes))


def pcm16_to_ulaw(pcm_samples: array) -> bytes:
    """Convert 16-bit signed PCM array('h') to 8-bit G.711 mu-law bytes."""
    return bytes(_linear_to_ulaw_sample(s) for s in pcm_samples)


def upsample_8k_to_16k(samples_8k: array) -> array:
    """Upsample 8 kHz PCM16 to 16 kHz PCM16 (2x) via linear interpolation."""
    n = len(samples_8k)
    if n == 0:
        return array("h")
    out = array("h", [0]) * (n * 2)
    for i in range(n - 1):
        s0 = samples_8k[i]
        s1 = samples_8k[i + 1]
        out[2 * i] = s0
        out[2 * i + 1] = (s0 + s1) >> 1
    out[2 * (n - 1)] = samples_8k[-1]
    out[2 * (n - 1) + 1] = samples_8k[-1]
    return out


def downsample_24k_to_8k(samples_24k: array) -> array:
    """Downsample 24 kHz PCM16 to 8 kHz PCM16 (3x) with 3-tap box average."""
    n = len(samples_24k) // 3
    if n == 0:
        return array("h")
    out = array("h", [0]) * n
    for i in range(n):
        idx = i * 3
        out[i] = (samples_24k[idx] + samples_24k[idx + 1] + samples_24k[idx + 2]) // 3
    return out


def twilio_ulaw_to_gemini_pcm16(b64_payload: str) -> bytes:
    """Decode Twilio base64 mu-law (8 kHz) -> 16 kHz 16-bit little-endian PCM bytes."""
    ulaw_bytes = base64.b64decode(b64_payload)
    pcm_8k = ulaw_to_pcm16(ulaw_bytes)
    pcm_16k = upsample_8k_to_16k(pcm_8k)
    return pcm_16k.tobytes()


def gemini_pcm24_to_twilio_ulaw_b64(pcm24_bytes: bytes) -> str:
    """Convert Gemini 24 kHz 16-bit PCM bytes -> Twilio base64 mu-law (8 kHz)."""
    usable_len = len(pcm24_bytes) - (len(pcm24_bytes) % 2)
    if usable_len <= 0:
        return ""
    pcm_24k = array("h")
    pcm_24k.frombytes(pcm24_bytes[:usable_len])
    pcm_8k = downsample_24k_to_8k(pcm_24k)
    if not pcm_8k:
        return ""
    ulaw_bytes = pcm16_to_ulaw(pcm_8k)
    return base64.b64encode(ulaw_bytes).decode("ascii")


def verify_twilio_signature(
    url: str, params: Mapping[str, str], signature: str, auth_token: str
) -> bool:
    """Verify X-Twilio-Signature using HMAC-SHA1."""
    if not auth_token or not signature:
        return False
    data = url + "".join(f"{k}{params[k]}" for k in sorted(params.keys()))
    digest = hmac.new(auth_token.encode("utf-8"), data.encode("utf-8"), hashlib.sha1).digest()
    expected = base64.b64encode(digest).decode("ascii")
    return hmac.compare_digest(expected, signature)
