import json
import os
import re
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

from pypdf import PdfReader

from .config import get_gemini_client, settings
from .oks_db import (
    VALID_DEPARTMENTS,
    VALID_DOMAIN_TAGS,
    VALID_SCOPES,
    delete_source,
    fetch_subgraph_triples,
    get_conn,
    insert_chunk,
    insert_edge,
    search_scoped_chunks,
    upsert_node,
)

STOPWORDS = {
    "the", "is", "are", "was", "were", "what", "when", "where", "who", "how",
    "why", "for", "and", "or", "in", "on", "at", "to", "of", "a", "an", "do",
    "does", "did", "can", "could", "would", "should", "tell", "me", "about",
    "please", "kiet", "college", "with", "from", "my", "our", "your",
}


def extract_text_from_file(file_path: str) -> str:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")

    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".pdf":
        reader = PdfReader(file_path)
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n\n".join(p.strip() for p in pages if p.strip())

    with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


def chunk_text(text: str, chunk_size: int = 800, overlap: int = 120) -> List[str]:
    clean = re.sub(r"\r\n?", "\n", text).strip()
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]

    chunks: List[str] = []
    start = 0
    while start < len(clean):
        end = min(start + chunk_size, len(clean))
        if end < len(clean):
            split_pos = max(
                clean.rfind("\n", start, end),
                clean.rfind(". ", start, end),
                clean.rfind(" ", start, end),
            )
            if split_pos > start + chunk_size // 2:
                end = split_pos + 1
        piece = clean[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(clean):
            break
        start = max(end - overlap, start + 1)
    return chunks


def _heuristic_triples(title: str, chunk: str) -> List[Tuple[str, str, str]]:
    """Deterministic fallback triple extraction when Gemini API key is absent."""
    triples: List[Tuple[str, str, str]] = []
    sentences = [s.strip() for s in re.split(r"[.\n]+", chunk) if len(s.strip()) > 15]
    for sent in sentences[:4]:
        # Match simple "X is/are/costs/requires Y" patterns
        m = re.match(
            r"^([A-Z0-9][A-Za-z0-9 &/-]{2,45}?)\s+(is|are|costs|requires|includes|offers|opens|closes)\s+(.{4,80})$",
            sent,
        )
        if m:
            subj, rel, obj = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
            triples.append((subj, rel, obj))
    if not triples and title:
        triples.append((title[:60], "covers", chunk[:80].replace("\n", " ")))
    return triples


def extract_triples(title: str, chunk: str) -> List[Tuple[str, str, str]]:
    client = get_gemini_client()
    if client is None:
        return _heuristic_triples(title, chunk)

    prompt = (
        "Extract up to 5 concise knowledge-graph triples from the text below.\n"
        'Return ONLY a JSON array of objects: [{"subject":"...","relation":"...","object":"..."}].\n'
        f"Title: {title}\n"
        f"Text:\n{chunk}\n"
    )
    try:
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        data = json.loads(resp.text or "[]")
        triples: List[Tuple[str, str, str]] = []
        if isinstance(data, list):
            for item in data[:5]:
                if isinstance(item, dict):
                    s = str(item.get("subject", "")).strip()
                    r = str(item.get("relation", "")).strip()
                    o = str(item.get("object", "")).strip()
                    if s and r and o:
                        triples.append((s[:100], r[:60], o[:120]))
        return triples or _heuristic_triples(title, chunk)
    except Exception:
        return _heuristic_triples(title, chunk)


def ingest_document(
    *,
    source_id: str,
    title: str,
    scope: str,
    department: str,
    domain_tag: str,
    owner_id: str = "",
    text: Optional[str] = None,
    file_path: Optional[str] = None,
) -> Dict[str, Any]:
    if scope not in VALID_SCOPES:
        raise ValueError(f"Invalid scope '{scope}'. Must be one of {VALID_SCOPES}")
    if department not in VALID_DEPARTMENTS:
        department = "ALL"
    if domain_tag not in VALID_DOMAIN_TAGS:
        domain_tag = "policies"

    raw_text = text if (text and text.strip()) else (extract_text_from_file(file_path) if file_path else "")
    chunks = chunk_text(raw_text)
    if not chunks:
        raise ValueError("No readable text content found to ingest.")

    # Idempotent re-ingestion for the same source_id
    delete_source(source_id)

    triple_count = 0
    with get_conn() as conn:
        for idx, piece in enumerate(chunks):
            chunk_id = insert_chunk(
                conn,
                source_id=source_id,
                title=title,
                content=piece,
                scope=scope,
                department=department,
                domain_tag=domain_tag,
                owner_id=owner_id or "",
                chunk_index=idx,
            )
            triples = extract_triples(title, piece)
            for subj, rel, obj in triples:
                s_id = upsert_node(
                    conn,
                    name=subj,
                    node_type="Entity",
                    scope=scope,
                    department=department,
                    domain_tag=domain_tag,
                    owner_id=owner_id or "",
                )
                t_id = upsert_node(
                    conn,
                    name=obj,
                    node_type="Entity",
                    scope=scope,
                    department=department,
                    domain_tag=domain_tag,
                    owner_id=owner_id or "",
                )
                insert_edge(
                    conn,
                    source_node_id=s_id,
                    relation=rel,
                    target_node_id=t_id,
                    chunk_id=chunk_id,
                    source_id=source_id,
                    scope=scope,
                    department=department,
                    domain_tag=domain_tag,
                    owner_id=owner_id or "",
                )
                triple_count += 1

    return {
        "source_id": source_id,
        "chunk_count": len(chunks),
        "triple_count": triple_count,
        "scope": scope,
        "department": department,
        "domain_tag": domain_tag,
    }


def classify_intent_and_department(
    query: str,
    user_department: str = "General",
    scope_override: Optional[str] = None,
    department_override: Optional[str] = None,
) -> Dict[str, str]:
    """
    Targeted Sub-Graph Router:
    Routes fee/policy/admission queries to `official_oks` and
    culture/campus-life/peer-tip queries to `student_post`,
    or personal queries to `student_personal`.
    """
    q = query.lower()

    # 1. Scope routing
    if scope_override in VALID_SCOPES:
        scope = scope_override
    elif any(k in q for k in ("my file", "my upload", "my notes", "personal vault", "my document")):
        scope = "student_personal"
    elif any(
        k in q
        for k in (
            "culture", "campus life", "fest", "club", "clubs", "senior", "seniors",
            "hostel life", "canteen", "peer tip", "student life", "vibe", "hangout",
        )
    ):
        scope = "student_post"
    else:
        scope = "official_oks"

    # 2. Department routing
    if department_override in VALID_DEPARTMENTS:
        department = department_override
    elif any(k in q for k in ("admission", "admissions", "cuet", "counselling", "counseling", "seat", "apply", "brochure", "fee", "fees", "scholarship", "course", "courses")):
        department = "Admissions"
    elif any(k in q for k in ("mca", "master of computer", "lab", "coding club")):
        department = "MCA"
    elif user_department in ("MCA", "Admissions"):
        department = user_department
    else:
        department = "ALL"

    # 3. Domain tag routing
    if scope == "student_personal":
        domain_tag = "personal"
    elif scope == "student_post":
        domain_tag = "culture"
    elif any(k in q for k in ("fee", "fees", "tuition", "hostel fee", "refund", "scholarship", "payment")):
        domain_tag = "fees"
    elif any(k in q for k in ("admission", "eligibility", "cuet", "counselling", "deadline", "document", "apply")):
        domain_tag = "admissions"
    elif any(k in q for k in ("syllabus", "curriculum", "exam", "attendance", "credit", "semester")):
        domain_tag = "academics"
    else:
        domain_tag = "policies"

    return {"scope": scope, "department": department, "domain_tag": domain_tag}


def _build_fts_query(query: str) -> str:
    tokens = re.findall(r"[a-zA-Z0-9]+", query.lower())
    keywords = [t for t in tokens if len(t) > 1 and t not in STOPWORDS]
    if not keywords:
        return ""
    return " OR ".join(f"{k}*" for k in dict.fromkeys(keywords[:8]))


def _fuzzy_search_accessible_chunks(
    conn: Any,
    query: str,
    user_id: str,
    limit: int = 4,
) -> List[Dict[str, Any]]:
    """Fallback typo-tolerant match across accessible scopes when FTS5 misses spelling typos."""
    q_tokens = [
        t for t in re.findall(r"[a-zA-Z0-9]+", query.lower()) if len(t) >= 3 and t not in STOPWORDS
    ]
    if not q_tokens:
        return []

    rows = conn.execute(
        """
        SELECT id, source_id, title, content, scope, department, domain_tag
        FROM chunks
        WHERE scope IN ('official_oks', 'student_post')
           OR (scope = 'student_personal' AND owner_id = ?)
        ORDER BY id DESC
        LIMIT 200
        """,
        (user_id or "",),
    ).fetchall()

    scored: List[Tuple[float, Dict[str, Any]]] = []
    for r in rows:
        doc_tokens = set(re.findall(r"[a-zA-Z0-9]+", f"{r['title']} {r['content'][:300]}".lower()))
        best_score = 0.0
        hits = 0
        for qt in q_tokens:
            top = 0.0
            for dt in doc_tokens:
                if abs(len(qt) - len(dt)) > 4:
                    continue
                sim = SequenceMatcher(None, qt, dt).ratio()
                if sim > top:
                    top = sim
            if top >= 0.72:
                hits += 1
                best_score += top
        if hits > 0:
            scored.append((best_score, dict(r)))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item[1] for item in scored[:limit]]


def query_oks(
    *,
    query: str,
    user_id: str = "",
    user_department: str = "General",
    scope_override: Optional[str] = None,
    department_override: Optional[str] = None,
) -> Dict[str, Any]:
    routing = classify_intent_and_department(
        query,
        user_department=user_department,
        scope_override=scope_override,
        department_override=department_override,
    )
    fts_q = _build_fts_query(query)

    with get_conn() as conn:
        chunks = search_scoped_chunks(
            conn,
            fts_query=fts_q,
            scope=routing["scope"],
            department=routing["department"],
            domain_tag=routing["domain_tag"],
            owner_id=user_id,
            limit=6,
        )

        # In Auto Scope mode, if primary sub-graph has 0 matches, check user's personal vault & community/official sub-graphs with FTS keywords
        if not chunks and not scope_override and fts_q.strip():
            fallback_scopes = [
                s for s in ("student_personal", "student_post", "official_oks") if s != routing["scope"]
            ]
            for fb_scope in fallback_scopes:
                if fb_scope == "student_personal" and not user_id:
                    continue
                fb_chunks = search_scoped_chunks(
                    conn,
                    fts_query=fts_q,
                    scope=fb_scope,
                    department="ALL",
                    domain_tag=None,
                    owner_id=user_id,
                    limit=6,
                )
                # Only accept fallback if FTS actually matched keywords (rank != 0.0)
                matched = [c for c in fb_chunks if c.get("rank", 0.0) != 0.0]
                if matched:
                    chunks = matched
                    routing["scope"] = fb_scope
                    routing["department"] = matched[0].get("department", "ALL")
                    routing["domain_tag"] = matched[0].get("domain_tag", routing["domain_tag"])
                    break

        # Final typo-tolerant fuzzy fallback in Auto Scope (e.g. "spegatti recipi" -> "Spaghetti recipes")
        if not chunks and not scope_override:
            fuzzy_hits = _fuzzy_search_accessible_chunks(conn, query, user_id, limit=4)
            if fuzzy_hits:
                chunks = fuzzy_hits
                routing["scope"] = fuzzy_hits[0].get("scope", routing["scope"])
                routing["department"] = fuzzy_hits[0].get("department", "ALL")
                routing["domain_tag"] = fuzzy_hits[0].get("domain_tag", routing["domain_tag"])

        chunk_ids = [c["id"] for c in chunks]
        triples = fetch_subgraph_triples(
            conn,
            chunk_ids=chunk_ids,
            scope=routing["scope"],
            limit=12,
        )

    if not chunks:
        client = get_gemini_client()
        if client is not None:
            try:
                resp = client.models.generate_content(
                    model=settings.gemini_model,
                    contents=(
                        "You are the friendly KIET Organizational Knowledge System (OKS) assistant.\n"
                        "No matching documents were found in the KIET OKS database for this message.\n"
                        "If it is a greeting or casual message (in English, Hindi, or Hinglish), reply warmly "
                        "in the same language and offer to help with KIET fees, admissions, MCA, or uploaded files.\n"
                        "If it is a specific factual question about KIET that needs documents, politely say you "
                        "don't have a matching KIET record for it yet.\n\n"
                        f"User message: {query}\n"
                    ),
                )
                ans = (resp.text or "").strip()
                if ans:
                    return {
                        "answer": ans,
                        "routing": routing,
                        "sources": [],
                        "graph_triples": [],
                    }
            except Exception as exc:
                return {
                    "answer": (
                        f"(Gemini unavailable: {exc})\n\n"
                        f"No matching records found in '{routing['scope']}' for '{routing['department']}'."
                    ),
                    "routing": routing,
                    "sources": [],
                    "graph_triples": [],
                }
        return {
            "answer": (
                f"No matching records found in the '{routing['scope']}' knowledge sub-graph "
                f"for department '{routing['department']}'."
            ),
            "routing": routing,
            "sources": [],
            "graph_triples": [],
        }

    context_blocks = [
        f"[{i+1}] {c['title']} ({c['scope']} / {c['department']} / {c['domain_tag']}):\n{c['content']}"
        for i, c in enumerate(chunks)
    ]
    triples_text = "\n".join(
        f"- ({t['subject']}) --[{t['relation']}]--> ({t['object']})" for t in triples
    )

    client = get_gemini_client()
    if client is None:
        answer = (
            f"Found {len(chunks)} relevant record(s) in {routing['scope']} ({routing['department']}):\n\n"
            + "\n\n".join(f"• {c['title']}: {c['content'][:280]}" for c in chunks[:3])
        )
    else:
        prompt = (
            "You are the KIET Organizational Knowledge System (OKS) assistant.\n"
            "Answer the user's question accurately using ONLY the scoped context and graph triples below.\n"
            "CRITICAL LANGUAGE RULE: If the user asks 'in hindi' or writes in Hindi/Hinglish, translate and write your entire answer in clear Hindi (or Hinglish matching the user). Never say information is missing in Hindi just because the source text is in English.\n"
            "Be concise, well-structured, and cite source titles in brackets.\n\n"
            f"Sub-graph Scope: {routing['scope']} | Department: {routing['department']} | Domain: {routing['domain_tag']}\n\n"
            f"Context:\n{chr(10).join(context_blocks)}\n\n"
            f"Knowledge Graph Triples:\n{triples_text or 'None'}\n\n"
            f"Question: {query}\n"
        )
        try:
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
            )
            answer = (resp.text or "").strip() or chunks[0]["content"]
        except Exception as exc:
            answer = (
                f"(Gemini synthesis unavailable: {exc})\n\n"
                + "\n\n".join(f"• {c['title']}: {c['content'][:280]}" for c in chunks[:3])
            )

    return {
        "answer": answer,
        "routing": routing,
        "sources": [
            {
                "source_id": c["source_id"],
                "title": c["title"],
                "scope": c["scope"],
                "department": c["department"],
                "domain_tag": c["domain_tag"],
                "snippet": c["content"][:240],
            }
            for c in chunks
        ],
        "graph_triples": triples,
    }
