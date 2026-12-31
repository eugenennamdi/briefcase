"""Persistent SQLite storage for Briefcase on the Sprite's durable disk."""

from __future__ import annotations

import json
import os
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DATA_DIR = Path(os.environ.get("BRIEFCASE_DATA_DIR", Path.home() / ".briefcase"))
DB_PATH = DATA_DIR / "briefcase.db"
ARTIFACTS_DIR = DATA_DIR / "artifacts"
INBOX_CACHE_DIR = DATA_DIR / "inbox_cache"
WORK_DIR = DATA_DIR / "work"


def ensure_dirs() -> None:
    for d in (DATA_DIR, ARTIFACTS_DIR, INBOX_CACHE_DIR, WORK_DIR):
        d.mkdir(parents=True, exist_ok=True)


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    ensure_dirs()
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                box_file_id TEXT UNIQUE,
                name TEXT NOT NULL,
                folder TEXT NOT NULL DEFAULT 'Inbox',
                category TEXT NOT NULL DEFAULT 'general',
                trust_status TEXT NOT NULL DEFAULT 'verified',
                summary TEXT NOT NULL DEFAULT '',
                extracted_text TEXT NOT NULL DEFAULT '',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                pinecone_indexed INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS gateway_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                provider TEXT NOT NULL,
                method TEXT NOT NULL,
                path TEXT NOT NULL,
                status_code INTEGER NOT NULL,
                blocked INTEGER NOT NULL DEFAULT 0,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                detail TEXT NOT NULL DEFAULT '',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS security_incidents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                box_file_id TEXT NOT NULL DEFAULT '',
                threat_type TEXT NOT NULL,
                injection_excerpt TEXT NOT NULL,
                defense_proof_json TEXT NOT NULL DEFAULT '{}',
                checkpoint_id TEXT NOT NULL DEFAULT '',
                quarantined INTEGER NOT NULL DEFAULT 1,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS artifacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                local_path TEXT NOT NULL,
                box_file_id TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS briefings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                script_text TEXT NOT NULL,
                audio_filename TEXT NOT NULL DEFAULT '',
                box_file_id TEXT NOT NULL DEFAULT '',
                docs_count INTEGER NOT NULL DEFAULT 0,
                incidents_count INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chat_threads (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT 'New conversation',
                summary TEXT NOT NULL DEFAULT '',
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chat_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                thread_id TEXT NOT NULL DEFAULT 'default',
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                tools_json TEXT NOT NULL DEFAULT '[]',
                audio_filename TEXT NOT NULL DEFAULT '',
                artifacts_json TEXT NOT NULL DEFAULT '[]',
                sources_json TEXT NOT NULL DEFAULT '[]',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL DEFAULT 'fact',
                content TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'general',
                due_date TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active',
                source TEXT NOT NULL DEFAULT 'chat',
                pinecone_id TEXT NOT NULL DEFAULT '',
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS kv_state (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_chat_messages_thread
                ON chat_messages(thread_id, id);
            """
        )
        # Safe additive migrations for existing Sprite SQLite DBs
        cols = {row[1] for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()}
        if "sources_json" not in cols:
            conn.execute("ALTER TABLE chat_messages ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]'")
        if "thread_id" not in cols:
            conn.execute("ALTER TABLE chat_messages ADD COLUMN thread_id TEXT NOT NULL DEFAULT 'default'")

        # Backfill a thread row for any legacy messages lacking a chat_threads entry
        orphan_threads = conn.execute(
            """
            SELECT DISTINCT thread_id, MIN(created_at) AS first_ts, MAX(created_at) AS last_ts
            FROM chat_messages
            WHERE thread_id NOT IN (SELECT id FROM chat_threads)
            GROUP BY thread_id
            """
        ).fetchall()
        for row in orphan_threads:
            first_user = conn.execute(
                "SELECT content FROM chat_messages WHERE thread_id = ? AND role = 'user' ORDER BY id ASC LIMIT 1",
                (row["thread_id"],),
            ).fetchone()
            title = _derive_thread_title(first_user["content"]) if first_user else "Saved conversation"
            conn.execute(
                "INSERT OR IGNORE INTO chat_threads (id, title, summary, created_at, updated_at) VALUES (?, ?, '', ?, ?)",
                (row["thread_id"], title, row["first_ts"] or time.time(), row["last_ts"] or time.time()),
            )


def _derive_thread_title(text: str) -> str:
    clean = " ".join((text or "").split()).strip()
    if not clean:
        return "New conversation"
    if len(clean) <= 52:
        return clean
    return clean[:51].rstrip(" ,.;:-") + "…"


def set_kv(key: str, value: Any) -> None:
    now = time.time()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO kv_state (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            """,
            (key, json.dumps(value), now),
        )


def get_kv(key: str, default: Any = None) -> Any:
    with get_conn() as conn:
        row = conn.execute("SELECT value_json FROM kv_state WHERE key = ?", (key,)).fetchone()
        return json.loads(row["value_json"]) if row else default


def log_gateway_event(
    provider: str,
    method: str,
    path: str,
    status_code: int,
    latency_ms: int,
    blocked: bool = False,
    detail: str = "",
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO gateway_events (provider, method, path, status_code, blocked, latency_ms, detail, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (provider, method, path, status_code, int(blocked), latency_ms, detail[:500], now),
        )
        event_id = cur.lastrowid
    return {
        "id": event_id,
        "provider": provider,
        "method": method,
        "path": path,
        "status_code": status_code,
        "blocked": blocked,
        "latency_ms": latency_ms,
        "detail": detail[:500],
        "created_at": now,
    }


def upsert_document(
    *,
    box_file_id: str,
    name: str,
    folder: str,
    category: str,
    trust_status: str,
    summary: str,
    extracted_text: str,
    metadata: dict[str, Any],
    pinecone_indexed: bool,
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO documents (
                box_file_id, name, folder, category, trust_status, summary,
                extracted_text, metadata_json, pinecone_indexed, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(box_file_id) DO UPDATE SET
                name = excluded.name,
                folder = excluded.folder,
                category = excluded.category,
                trust_status = excluded.trust_status,
                summary = excluded.summary,
                extracted_text = excluded.extracted_text,
                metadata_json = excluded.metadata_json,
                pinecone_indexed = excluded.pinecone_indexed,
                updated_at = excluded.updated_at
            """,
            (
                box_file_id,
                name,
                folder,
                category,
                trust_status,
                summary,
                extracted_text[:60000],
                json.dumps(metadata),
                int(pinecone_indexed),
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM documents WHERE box_file_id = ?", (box_file_id,)).fetchone()
    return _row_to_doc(row)


def _row_to_doc(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["metadata"] = json.loads(d.pop("metadata_json", "{}") or "{}")
    d["pinecone_indexed"] = bool(d.get("pinecone_indexed"))
    return d


def list_documents(trust_status: str | None = None) -> list[dict[str, Any]]:
    with get_conn() as conn:
        if trust_status:
            rows = conn.execute(
                "SELECT * FROM documents WHERE trust_status = ? ORDER BY updated_at DESC",
                (trust_status,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM documents ORDER BY updated_at DESC").fetchall()
    return [_row_to_doc(r) for r in rows]


def get_document(doc_id: int) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    return _row_to_doc(row) if row else None


def delete_document_by_box_id(box_file_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM documents WHERE box_file_id = ?", (box_file_id,)).fetchone()
        if not row:
            return None
        conn.execute("DELETE FROM documents WHERE box_file_id = ?", (box_file_id,))
    return _row_to_doc(row)


def record_security_incident(
    *,
    filename: str,
    box_file_id: str,
    threat_type: str,
    injection_excerpt: str,
    defense_proof: dict[str, Any],
    checkpoint_id: str = "",
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO security_incidents (
                filename, box_file_id, threat_type, injection_excerpt,
                defense_proof_json, checkpoint_id, quarantined, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                filename,
                box_file_id,
                threat_type,
                injection_excerpt[:1000],
                json.dumps(defense_proof),
                checkpoint_id,
                now,
            ),
        )
        inc_id = cur.lastrowid
    return {
        "id": inc_id,
        "filename": filename,
        "box_file_id": box_file_id,
        "threat_type": threat_type,
        "injection_excerpt": injection_excerpt[:1000],
        "defense_proof": defense_proof,
        "checkpoint_id": checkpoint_id,
        "quarantined": True,
        "created_at": now,
    }


def list_security_incidents(limit: int = 30) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM security_incidents ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["defense_proof"] = json.loads(d.pop("defense_proof_json", "{}") or "{}")
        d["quarantined"] = bool(d.get("quarantined"))
        out.append(d)
    return out


def list_gateway_events(limit: int = 60) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM gateway_events ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["blocked"] = bool(d.get("blocked"))
        out.append(d)
    return out


def save_artifact(
    *,
    name: str,
    kind: str,
    local_path: str,
    box_file_id: str = "",
    description: str = "",
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT id, box_file_id FROM artifacts WHERE lower(name) = lower(?) ORDER BY id DESC LIMIT 1",
            (name,),
        ).fetchone()
        if existing:
            aid = existing["id"]
            final_box_id = box_file_id or existing["box_file_id"] or ""
            conn.execute(
                """
                UPDATE artifacts
                SET name = ?, kind = ?, local_path = ?, box_file_id = ?, description = ?, created_at = ?
                WHERE id = ?
                """,
                (name, kind, local_path, final_box_id, description, now, aid),
            )
            conn.execute(
                "DELETE FROM artifacts WHERE lower(name) = lower(?) AND id != ?",
                (name, aid),
            )
            box_file_id = final_box_id
        else:
            cur = conn.execute(
                """
                INSERT INTO artifacts (name, kind, local_path, box_file_id, description, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (name, kind, local_path, box_file_id, description, now),
            )
            aid = cur.lastrowid
    return {
        "id": aid,
        "name": name,
        "kind": kind,
        "local_path": local_path,
        "box_file_id": box_file_id,
        "description": description,
        "created_at": now,
    }


def list_artifacts(limit: int = 40) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM artifacts ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def save_briefing(
    *,
    title: str,
    script_text: str,
    audio_filename: str,
    box_file_id: str,
    docs_count: int,
    incidents_count: int,
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO briefings (
                title, script_text, audio_filename, box_file_id,
                docs_count, incidents_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (title, script_text, audio_filename, box_file_id, docs_count, incidents_count, now),
        )
        bid = cur.lastrowid
    return {
        "id": bid,
        "title": title,
        "script_text": script_text,
        "audio_filename": audio_filename,
        "box_file_id": box_file_id,
        "docs_count": docs_count,
        "incidents_count": incidents_count,
        "created_at": now,
    }


def list_briefings(limit: int = 20) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM briefings ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


# ------------------------------------------------------------------
# Saved Conversation Threads & Messages
# ------------------------------------------------------------------


def create_thread(title: str = "New conversation", thread_id: str | None = None) -> dict[str, Any]:
    now = time.time()
    tid = thread_id or f"t_{int(now * 1000)}_{uuid.uuid4().hex[:6]}"
    with get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO chat_threads (id, title, summary, created_at, updated_at) VALUES (?, ?, '', ?, ?)",
            (tid, title, now, now),
        )
        row = conn.execute("SELECT * FROM chat_threads WHERE id = ?", (tid,)).fetchone()
    return dict(row)


def get_thread(thread_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM chat_threads WHERE id = ?", (thread_id,)).fetchone()
    return dict(row) if row else None


def update_thread(thread_id: str, *, title: str | None = None, summary: str | None = None) -> dict[str, Any] | None:
    now = time.time()
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM chat_threads WHERE id = ?", (thread_id,)).fetchone()
        if not existing:
            return None
        new_title = title if title is not None else existing["title"]
        new_summary = summary if summary is not None else existing["summary"]
        conn.execute(
            "UPDATE chat_threads SET title = ?, summary = ?, updated_at = ? WHERE id = ?",
            (new_title, new_summary, now, thread_id),
        )
        row = conn.execute("SELECT * FROM chat_threads WHERE id = ?", (thread_id,)).fetchone()
    return dict(row) if row else None


def list_threads(limit: int = 30) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT
                t.id,
                t.title,
                t.summary,
                t.created_at,
                t.updated_at,
                COUNT(m.id) AS message_count,
                (
                    SELECT content FROM chat_messages cm
                    WHERE cm.thread_id = t.id AND cm.role IN ('user', 'assistant')
                    ORDER BY cm.id DESC LIMIT 1
                ) AS last_preview
            FROM chat_threads t
            LEFT JOIN chat_messages m ON m.thread_id = t.id
            GROUP BY t.id
            HAVING message_count > 0
            ORDER BY t.updated_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["last_preview"] = " ".join(str(d.get("last_preview") or "").split())[:110]
        out.append(d)
    return out


def delete_thread(thread_id: str) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM chat_messages WHERE thread_id = ?", (thread_id,))
        conn.execute("DELETE FROM chat_threads WHERE id = ?", (thread_id,))


def count_thread_messages(thread_id: str) -> int:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM chat_messages WHERE thread_id = ?",
            (thread_id,),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def append_chat_message(
    *,
    role: str,
    content: str,
    tools: list[dict[str, Any]] | None = None,
    audio_filename: str = "",
    artifacts: list[dict[str, Any]] | None = None,
    sources: list[dict[str, Any]] | None = None,
    thread_id: str = "default",
) -> dict[str, Any]:
    now = time.time()
    tid = (thread_id or "default").strip() or "default"
    with get_conn() as conn:
        existing_thread = conn.execute(
            "SELECT id, title FROM chat_threads WHERE id = ?", (tid,)
        ).fetchone()
        if not existing_thread:
            title = _derive_thread_title(content) if role == "user" else "Security alert"
            conn.execute(
                "INSERT INTO chat_threads (id, title, summary, created_at, updated_at) VALUES (?, ?, '', ?, ?)",
                (tid, title, now, now),
            )
        else:
            new_title = existing_thread["title"]
            if role == "user" and new_title in ("New conversation", "Saved conversation", ""):
                new_title = _derive_thread_title(content)
            conn.execute(
                "UPDATE chat_threads SET title = ?, updated_at = ? WHERE id = ?",
                (new_title, now, tid),
            )

        cur = conn.execute(
            """
            INSERT INTO chat_messages (
                thread_id, role, content, tools_json, audio_filename,
                artifacts_json, sources_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                tid,
                role,
                content,
                json.dumps(tools or []),
                audio_filename,
                json.dumps(artifacts or []),
                json.dumps(sources or []),
                now,
            ),
        )
        mid = cur.lastrowid
    return {
        "id": mid,
        "thread_id": tid,
        "role": role,
        "content": content,
        "tools": tools or [],
        "audio_filename": audio_filename,
        "artifacts": artifacts or [],
        "sources": sources or [],
        "created_at": now,
    }


def list_chat_messages(limit: int = 50, thread_id: str | None = None) -> list[dict[str, Any]]:
    """Return the most recent `limit` messages in chronological order (oldest -> newest)."""
    with get_conn() as conn:
        if thread_id:
            rows = conn.execute(
                """
                SELECT * FROM (
                    SELECT * FROM chat_messages
                    WHERE thread_id = ?
                    ORDER BY id DESC
                    LIMIT ?
                ) ORDER BY id ASC
                """,
                (thread_id, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM (
                    SELECT * FROM chat_messages
                    ORDER BY id DESC
                    LIMIT ?
                ) ORDER BY id ASC
                """,
                (limit,),
            ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["tools"] = json.loads(d.pop("tools_json", "[]") or "[]")
        d["artifacts"] = json.loads(d.pop("artifacts_json", "[]") or "[]")
        d["sources"] = json.loads(d.pop("sources_json", "[]") or "[]")
        out.append(d)
    return out


def delete_chat_message(msg_id: int) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM chat_messages WHERE id = ?", (msg_id,))


def clear_chat_messages(thread_id: str | None = None) -> None:
    with get_conn() as conn:
        if thread_id:
            conn.execute("DELETE FROM chat_messages WHERE thread_id = ?", (thread_id,))
            conn.execute("DELETE FROM chat_threads WHERE id = ?", (thread_id,))
        else:
            conn.execute("DELETE FROM chat_messages")
            conn.execute("DELETE FROM chat_threads")


# ------------------------------------------------------------------
# Personal Memory (Facts, Preferences & Reminders)
# ------------------------------------------------------------------


def save_memory(
    *,
    content: str,
    kind: str = "fact",
    category: str = "general",
    due_date: str = "",
    source: str = "chat",
    pinecone_id: str = "",
) -> dict[str, Any]:
    clean = " ".join((content or "").split()).strip()
    if not clean:
        raise ValueError("Memory content cannot be empty")
    kind_clean = "reminder" if kind == "reminder" else "fact"
    cat_clean = (category or ("reminder" if kind_clean == "reminder" else "general")).strip().lower()
    due_clean = (due_date or "").strip()[:16]
    now = time.time()

    with get_conn() as conn:
        existing = conn.execute(
            """
            SELECT * FROM memories
            WHERE lower(content) = lower(?) AND kind = ? AND status = 'active'
            ORDER BY id DESC LIMIT 1
            """,
            (clean, kind_clean),
        ).fetchone()
        if existing:
            mid = existing["id"]
            final_due = due_clean or existing["due_date"]
            final_pc = pinecone_id or existing["pinecone_id"]
            conn.execute(
                """
                UPDATE memories
                SET category = ?, due_date = ?, pinecone_id = ?, updated_at = ?
                WHERE id = ?
                """,
                (cat_clean, final_due, final_pc, now, mid),
            )
            row = conn.execute("SELECT * FROM memories WHERE id = ?", (mid,)).fetchone()
        else:
            cur = conn.execute(
                """
                INSERT INTO memories (
                    kind, content, category, due_date, status, source,
                    pinecone_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)
                """,
                (kind_clean, clean, cat_clean, due_clean, source, pinecone_id, now, now),
            )
            row = conn.execute("SELECT * FROM memories WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def update_memory(
    memory_id: int,
    *,
    status: str | None = None,
    content: str | None = None,
    due_date: str | None = None,
    pinecone_id: str | None = None,
) -> dict[str, Any] | None:
    now = time.time()
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        if not existing:
            return None
        new_status = status if status in ("active", "done") else existing["status"]
        new_content = " ".join(content.split()).strip() if content is not None else existing["content"]
        new_due = due_date.strip()[:16] if due_date is not None else existing["due_date"]
        new_pc = pinecone_id if pinecone_id is not None else existing["pinecone_id"]
        conn.execute(
            """
            UPDATE memories
            SET status = ?, content = ?, due_date = ?, pinecone_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_status, new_content, new_due, new_pc, now, memory_id),
        )
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    return dict(row) if row else None


def list_memories(
    *,
    status: str | None = None,
    kind: str | None = None,
    limit: int = 80,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if status:
        clauses.append("status = ?")
        params.append(status)
    if kind:
        clauses.append("kind = ?")
        params.append(kind)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(limit)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT * FROM memories
            {where}
            ORDER BY
                CASE WHEN status = 'active' THEN 0 ELSE 1 END ASC,
                CASE WHEN due_date != '' THEN 0 ELSE 1 END ASC,
                due_date ASC,
                updated_at DESC
            LIMIT ?
            """,
            tuple(params),
        ).fetchall()
    return [dict(r) for r in rows]


def delete_memory(memory_id: int) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        if not row:
            return None
        conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    return dict(row)
