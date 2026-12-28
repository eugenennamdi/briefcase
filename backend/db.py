"""Persistent SQLite storage for Briefcase on the Sprite's durable disk."""

from __future__ import annotations

import json
import os
import sqlite3
import time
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
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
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

            CREATE TABLE IF NOT EXISTS chat_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                tools_json TEXT NOT NULL DEFAULT '[]',
                audio_filename TEXT NOT NULL DEFAULT '',
                artifacts_json TEXT NOT NULL DEFAULT '[]',
                sources_json TEXT NOT NULL DEFAULT '[]',
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS kv_state (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            );
            """
        )
        # Safe additive migration for existing Sprite SQLite DBs
        cols = {row[1] for row in conn.execute("PRAGMA table_info(chat_messages)").fetchall()}
        if "sources_json" not in cols:
            conn.execute("ALTER TABLE chat_messages ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]'")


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
            # Remove any older duplicate rows with same case-insensitive name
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


def append_chat_message(
    *,
    role: str,
    content: str,
    tools: list[dict[str, Any]] | None = None,
    audio_filename: str = "",
    artifacts: list[dict[str, Any]] | None = None,
    sources: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    now = time.time()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO chat_messages (role, content, tools_json, audio_filename, artifacts_json, sources_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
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
        "role": role,
        "content": content,
        "tools": tools or [],
        "audio_filename": audio_filename,
        "artifacts": artifacts or [],
        "sources": sources or [],
        "created_at": now,
    }


def list_chat_messages(limit: int = 50) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM chat_messages ORDER BY id ASC LIMIT ?", (limit,)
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


def clear_chat_messages() -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM chat_messages")
