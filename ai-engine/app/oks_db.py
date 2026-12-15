import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from .config import settings

VALID_SCOPES = ("official_oks", "student_post", "student_personal")
VALID_DEPARTMENTS = ("MCA", "Admissions", "ALL")
VALID_DOMAIN_TAGS = ("fees", "admissions", "academics", "policies", "culture", "personal")


def _ensure_db_dir(db_path: str) -> None:
    parent = os.path.dirname(os.path.abspath(db_path))
    if parent:
        os.makedirs(parent, exist_ok=True)


@contextmanager
def get_conn(db_path: Optional[str] = None):
    path = db_path or settings.sqlite_db_path
    _ensure_db_dir(path)
    conn = sqlite3.connect(path, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Optional[str] = None) -> Dict[str, Any]:
    with get_conn(db_path) as conn:
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]

        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS chunks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_id TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                scope TEXT NOT NULL CHECK(scope IN ('official_oks', 'student_post', 'student_personal')),
                department TEXT NOT NULL CHECK(department IN ('MCA', 'Admissions', 'ALL')),
                domain_tag TEXT NOT NULL CHECK(domain_tag IN ('fees', 'admissions', 'academics', 'policies', 'culture', 'personal')),
                owner_id TEXT NOT NULL DEFAULT '',
                chunk_index INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_chunks_scope_dept_tag
                ON chunks(scope, department, domain_tag);
            CREATE INDEX IF NOT EXISTS idx_chunks_source
                ON chunks(source_id);
            CREATE INDEX IF NOT EXISTS idx_chunks_owner
                ON chunks(owner_id);

            CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                content,
                title,
                content='chunks',
                content_rowid='id'
            );

            CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
                INSERT INTO chunks_fts(rowid, content, title)
                VALUES (new.id, new.content, new.title);
            END;

            CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
                INSERT INTO chunks_fts(chunks_fts, rowid, content, title)
                VALUES ('delete', old.id, old.content, old.title);
            END;

            CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
                INSERT INTO chunks_fts(chunks_fts, rowid, content, title)
                VALUES ('delete', old.id, old.content, old.title);
                INSERT INTO chunks_fts(rowid, content, title)
                VALUES (new.id, new.content, new.title);
            END;

            CREATE TABLE IF NOT EXISTS oks_nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                normalized_name TEXT NOT NULL,
                node_type TEXT NOT NULL DEFAULT 'Concept',
                scope TEXT NOT NULL,
                department TEXT NOT NULL,
                domain_tag TEXT NOT NULL,
                owner_id TEXT NOT NULL DEFAULT '',
                UNIQUE(normalized_name, scope, department, domain_tag, owner_id)
            );

            CREATE INDEX IF NOT EXISTS idx_nodes_scope_dept_tag
                ON oks_nodes(scope, department, domain_tag);

            CREATE TABLE IF NOT EXISTS oks_edges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_node_id INTEGER NOT NULL REFERENCES oks_nodes(id) ON DELETE CASCADE,
                relation TEXT NOT NULL,
                target_node_id INTEGER NOT NULL REFERENCES oks_nodes(id) ON DELETE CASCADE,
                chunk_id INTEGER REFERENCES chunks(id) ON DELETE CASCADE,
                source_id TEXT NOT NULL,
                scope TEXT NOT NULL,
                department TEXT NOT NULL,
                domain_tag TEXT NOT NULL,
                owner_id TEXT NOT NULL DEFAULT ''
            );

            CREATE INDEX IF NOT EXISTS idx_edges_scope_dept_tag
                ON oks_edges(scope, department, domain_tag);
            CREATE INDEX IF NOT EXISTS idx_edges_source
                ON oks_edges(source_id);
            """
        )

    return {"journal_mode": journal_mode}


def delete_source(source_id: str, db_path: Optional[str] = None) -> int:
    with get_conn(db_path) as conn:
        conn.execute("DELETE FROM oks_edges WHERE source_id = ?", (source_id,))
        cur = conn.execute("DELETE FROM chunks WHERE source_id = ?", (source_id,))
        return cur.rowcount


def insert_chunk(
    conn: sqlite3.Connection,
    *,
    source_id: str,
    title: str,
    content: str,
    scope: str,
    department: str,
    domain_tag: str,
    owner_id: str,
    chunk_index: int,
) -> int:
    now = datetime.now(timezone.utc).isoformat()
    cur = conn.execute(
        """
        INSERT INTO chunks (source_id, title, content, scope, department, domain_tag, owner_id, chunk_index, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (source_id, title, content, scope, department, domain_tag, owner_id, chunk_index, now),
    )
    return int(cur.lastrowid)


def upsert_node(
    conn: sqlite3.Connection,
    *,
    name: str,
    node_type: str,
    scope: str,
    department: str,
    domain_tag: str,
    owner_id: str,
) -> int:
    clean_name = name.strip()
    norm = clean_name.lower()
    conn.execute(
        """
        INSERT OR IGNORE INTO oks_nodes (name, normalized_name, node_type, scope, department, domain_tag, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (clean_name, norm, node_type or "Concept", scope, department, domain_tag, owner_id),
    )
    row = conn.execute(
        """
        SELECT id FROM oks_nodes
        WHERE normalized_name = ? AND scope = ? AND department = ? AND domain_tag = ? AND owner_id = ?
        """,
        (norm, scope, department, domain_tag, owner_id),
    ).fetchone()
    return int(row["id"])


def insert_edge(
    conn: sqlite3.Connection,
    *,
    source_node_id: int,
    relation: str,
    target_node_id: int,
    chunk_id: int,
    source_id: str,
    scope: str,
    department: str,
    domain_tag: str,
    owner_id: str,
) -> None:
    conn.execute(
        """
        INSERT INTO oks_edges (source_node_id, relation, target_node_id, chunk_id, source_id, scope, department, domain_tag, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            source_node_id,
            relation.strip(),
            target_node_id,
            chunk_id,
            source_id,
            scope,
            department,
            domain_tag,
            owner_id,
        ),
    )


def search_scoped_chunks(
    conn: sqlite3.Connection,
    *,
    fts_query: str,
    scope: str,
    department: str,
    domain_tag: Optional[str] = None,
    owner_id: str = "",
    limit: int = 6,
) -> List[Dict[str, Any]]:
    """
    Search ONLY within the targeted (scope, department, domain_tag) sub-graph.
    Never scans the entire database across unrelated scopes.
    """
    dept_values: Tuple[str, ...] = (department, "ALL") if department != "ALL" else ("ALL", "MCA", "Admissions")
    dept_placeholders = ",".join("?" for _ in dept_values)

    where_clauses = ["c.scope = ?", f"c.department IN ({dept_placeholders})"]
    params: List[Any] = [scope, *dept_values]

    if scope == "student_personal":
        where_clauses.append("c.owner_id = ?")
        params.append(owner_id)

    if domain_tag and domain_tag != "personal":
        where_clauses.append("c.domain_tag = ?")
        params.append(domain_tag)

    where_sql = " AND ".join(where_clauses)

    rows = []
    if fts_query.strip():
        sql = f"""
            SELECT c.id, c.source_id, c.title, c.content, c.scope, c.department, c.domain_tag,
                   bm25(chunks_fts) AS rank
            FROM chunks_fts
            JOIN chunks c ON c.id = chunks_fts.rowid
            WHERE chunks_fts MATCH ? AND {where_sql}
            ORDER BY rank
            LIMIT ?
        """
        rows = conn.execute(sql, [fts_query, *params, limit]).fetchall()

    # Fallback within the exact same sub-graph if FTS had no keyword match or domain_tag was too narrow
    if not rows and domain_tag and domain_tag != "personal":
        relaxed_where = [w for w in where_clauses if not w.startswith("c.domain_tag")]
        relaxed_params = [scope, *dept_values]
        if scope == "student_personal":
            relaxed_params.append(owner_id)
        if fts_query.strip():
            sql = f"""
                SELECT c.id, c.source_id, c.title, c.content, c.scope, c.department, c.domain_tag,
                       bm25(chunks_fts) AS rank
                FROM chunks_fts
                JOIN chunks c ON c.id = chunks_fts.rowid
                WHERE chunks_fts MATCH ? AND {" AND ".join(relaxed_where)}
                ORDER BY rank
                LIMIT ?
            """
            rows = conn.execute(sql, [fts_query, *relaxed_params, limit]).fetchall()

    if not rows:
        sql = f"""
            SELECT c.id, c.source_id, c.title, c.content, c.scope, c.department, c.domain_tag,
                   0.0 AS rank
            FROM chunks c
            WHERE {where_sql}
            ORDER BY c.id DESC
            LIMIT ?
        """
        rows = conn.execute(sql, [*params, limit]).fetchall()

    return [dict(r) for r in rows]


def fetch_subgraph_triples(
    conn: sqlite3.Connection,
    *,
    chunk_ids: List[int],
    scope: str,
    limit: int = 15,
) -> List[Dict[str, str]]:
    if not chunk_ids:
        return []
    placeholders = ",".join("?" for _ in chunk_ids)
    sql = f"""
        SELECT s.name AS subject, e.relation AS relation, t.name AS object,
               e.scope, e.department, e.domain_tag
        FROM oks_edges e
        JOIN oks_nodes s ON s.id = e.source_node_id
        JOIN oks_nodes t ON t.id = e.target_node_id
        WHERE e.scope = ? AND e.chunk_id IN ({placeholders})
        LIMIT ?
    """
    rows = conn.execute(sql, [scope, *chunk_ids, limit]).fetchall()
    return [dict(r) for r in rows]


def get_stats(db_path: Optional[str] = None) -> Dict[str, Any]:
    with get_conn(db_path) as conn:
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        chunks_count = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        nodes_count = conn.execute("SELECT COUNT(*) FROM oks_nodes").fetchone()[0]
        edges_count = conn.execute("SELECT COUNT(*) FROM oks_edges").fetchone()[0]
    return {
        "journal_mode": journal_mode,
        "chunks": chunks_count,
        "nodes": nodes_count,
        "edges": edges_count,
    }
