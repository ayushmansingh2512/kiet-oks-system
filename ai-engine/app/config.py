import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv(override=True)


@dataclass(frozen=True)
class Settings:
    port: int = int(os.getenv("PORT", "8000"))
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    gemini_live_model: str = os.getenv(
        "GEMINI_LIVE_MODEL", "gemini-2.5-flash-native-audio-preview-12-2025"
    ).strip()
    internal_api_key: str = os.getenv("INTERNAL_API_KEY", "").strip()
    express_url: str = os.getenv("EXPRESS_URL", "http://localhost:5000").strip()
    sqlite_db_path: str = os.getenv("SQLITE_DB_PATH", "./data/oks_graph.db").strip()
    twilio_auth_token: str = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    public_ws_base_url: str = os.getenv("PUBLIC_WS_BASE_URL", "").strip()


settings = Settings()


def get_gemini_client():
    """Return a google-genai Client if GEMINI_API_KEY is configured, else None."""
    api_key = settings.gemini_api_key
    if not api_key or api_key == "your_gemini_api_key":
        return None
    from google import genai

    return genai.Client(api_key=api_key)
