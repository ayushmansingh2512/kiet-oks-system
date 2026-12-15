from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from .config import settings
from .graph_rag import ingest_document, query_oks
from .oks_db import delete_source, get_stats, init_db
from .voice_agent import router as voice_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="KIET OKS AI & Voice Engine",
    version="0.1.0",
    lifespan=lifespan,
)
app.include_router(voice_router)


def verify_internal_api_key(x_internal_api_key: Optional[str] = Header(default=None)):
    expected = settings.internal_api_key
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="INTERNAL_API_KEY is not configured on AI engine.",
        )
    if not x_internal_api_key or x_internal_api_key != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Internal-API-Key.",
        )


class IngestRequest(BaseModel):
    source_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    scope: str = Field(..., pattern="^(official_oks|student_post|student_personal)$")
    department: str = Field(default="ALL")
    domain_tag: str = Field(default="policies")
    owner_id: str = Field(default="")
    text: Optional[str] = None
    file_path: Optional[str] = None


class QueryOksRequest(BaseModel):
    query: str = Field(..., min_length=2)
    user_id: str = Field(default="")
    user_department: str = Field(default="General")
    scope_override: Optional[str] = None
    department_override: Optional[str] = None


@app.get("/health")
def health():
    stats = get_stats()
    return {
        "status": "ok",
        "sqlite": stats,
        "gemini_configured": bool(
            settings.gemini_api_key and settings.gemini_api_key != "your_gemini_api_key"
        ),
    }


@app.post("/ingest", dependencies=[Depends(verify_internal_api_key)])
def ingest_endpoint(payload: IngestRequest):
    try:
        result = ingest_document(
            source_id=payload.source_id,
            title=payload.title,
            scope=payload.scope,
            department=payload.department,
            domain_tag=payload.domain_tag,
            owner_id=payload.owner_id,
            text=payload.text,
            file_path=payload.file_path,
        )
        return {"status": "ingested", **result}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@app.delete("/ingest/{source_id}", dependencies=[Depends(verify_internal_api_key)])
def delete_ingested_source(source_id: str):
    deleted_chunks = delete_source(source_id)
    return {"status": "deleted", "source_id": source_id, "deleted_chunks": deleted_chunks}


@app.post("/query-oks", dependencies=[Depends(verify_internal_api_key)])
def query_oks_endpoint(payload: QueryOksRequest):
    return query_oks(
        query=payload.query,
        user_id=payload.user_id,
        user_department=payload.user_department,
        scope_override=payload.scope_override,
        department_override=payload.department_override,
    )
