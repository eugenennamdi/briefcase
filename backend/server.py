"""Briefcase FastAPI Server — API, SSE live telemetry stream, and static Ops Console host."""

from __future__ import annotations

import asyncio
import datetime
import json
import mimetypes
import os
import re
import sys
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import db
import linux_tools
from agent import BriefcaseAgent
from connectors import GatewayError, SpritesGateway

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
DEMO_GENERATED = ROOT_DIR / "demo_data" / "generated"

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB cap for public launch protection
ALLOWED_UPLOAD_EXTS = {
    ".pdf", ".docx", ".txt", ".md", ".csv", ".json",
    ".jpg", ".jpeg", ".png", ".webp", ".heic",
    ".mp3", ".m4a", ".wav", ".webm", ".ogg", ".flac",
}
SAFE_ARTIFACT_EXTS = {
    ".png", ".jpg", ".jpeg", ".webp", ".pdf", ".csv",
    ".mp3", ".wav", ".m4a", ".md", ".txt", ".json",
}
SAFE_INLINE_MIME_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "audio/mpeg",
    "audio/mp4",
    "audio/wav",
    "audio/webm",
    "audio/ogg",
    "audio/flac",
    "text/plain",
    "text/csv",
}
CANONICAL_DEMO_NAMES = {
    "delta_flight_jfk_sfo_nov2026.pdf",
    "hotel_nikko_sf_folio_nov2026.pdf",
    "tartine_coffee_receipt_sf.png",
    "fly_io_invoice_nov2026.pdf",
    "northstar_consulting_sow_2027.docx",
    "unit4b_lease_renewal_2027.pdf",
    "voice_memo_cpa_prep.mp3",
    "fedex_customs_invoice_9921.pdf",
}
CHECKPOINT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

DEFAULT_CORS_ORIGINS = [
    "https://briefcase-capbf.sprites.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
]
EXTRA_ORIGINS = [
    o.strip() for o in os.environ.get("BRIEFCASE_ALLOWED_ORIGINS", "").split(",") if o.strip()
]


class RateLimiter:
    """In-memory per-IP sliding-window guard to protect API keys & Box on public URLs.
    ponytail: single-process memory store (fits single-Sprite deployment; upgrade to Redis if multi-node).
    """

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def check(
        self,
        client_ip: str,
        bucket: str,
        limit: int,
        window_sec: int = 600,
        *,
        is_local: bool = False,
    ) -> None:
        if is_local:
            return  # Only exempt true loopback socket peers (never spoofable X-Forwarded-For)
        now = time.monotonic()
        key = (client_ip, bucket)
        q = self._hits[key]
        while q and now - q[0] > window_sec:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(
                status_code=429,
                detail="Rate limit reached for this public demo. Please try again in a few minutes.",
            )
        q.append(now)
        # Periodically prune stale buckets to prevent slow unbounded growth
        if len(self._hits) > 512:
            for k in [k for k, dq in list(self._hits.items()) if not dq or now - dq[-1] > 3600]:
                self._hits.pop(k, None)


limiter = RateLimiter()


def _is_local_socket(request: Request) -> bool:
    """True only for genuine Sprite-local loopback calls (cron / health), immune to header spoofing."""
    peer = request.client.host if request.client else ""
    has_proxy_hdr = bool(request.headers.get("fly-client-ip") or request.headers.get("x-forwarded-for"))
    return peer in ("127.0.0.1", "::1") and not has_proxy_hdr


def _client_ip(request: Request) -> str:
    # Prefer trusted Fly edge header; if proxied over loopback without Fly-Client-IP, use rightmost XFF hop
    fly_ip = (request.headers.get("fly-client-ip") or "").strip()
    if fly_ip:
        return fly_ip
    peer = request.client.host if request.client else "unknown"
    if peer in ("127.0.0.1", "::1"):
        xff = (request.headers.get("x-forwarded-for") or "").strip()
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            if parts:
                return parts[-1]
    return peer


def _client_id(request: Request) -> str:
    raw = (request.headers.get("x-briefcase-client") or "").strip()
    return re.sub(r"[^A-Za-z0-9_-]", "", raw)[:48]


def _is_checkpoint_restorable(checkpoint_id: str, created_at_ms: Any = None) -> bool:
    """Protect historical launch baseline snapshots while allowing newly created manual & pre-ingest snapshots."""
    cid = checkpoint_id.strip()
    if not CHECKPOINT_ID_RE.match(cid):
        return False
    baseline_ms = int(db.get_kv("protected_baseline_ms", 0) or 0)
    baseline_ver = int(db.get_kv("protected_baseline_version", 19) or 19)
    m = re.match(r"^v(\d+)$", cid)
    if m:
        return int(m.group(1)) > baseline_ver
    if cid.startswith(("pre-ingest-", "snapshot-")):
        if baseline_ms and created_at_ms:
            try:
                ts = float(created_at_ms)
                ts_ms = ts if ts > 1e12 else ts * 1000
                return ts_ms >= float(baseline_ms)
            except (TypeError, ValueError):
                return False
        if cid.startswith("pre-ingest-"):
            ts_part = cid.replace("pre-ingest-", "", 1)
            if ts_part.isdigit() and baseline_ms:
                return int(ts_part) * 1000 >= baseline_ms
        # Manual snapshot-<HH-MM-SS> created post-baseline (or when no baseline_ms set)
        return True
    return False


app = FastAPI(title="Briefcase — Zero-Trust Personal Agent on Fly.io Sprites")
app.add_middleware(
    CORSMiddleware,
    allow_origins=DEFAULT_CORS_ORIGINS + EXTRA_ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Briefcase-Client"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.exception_handler(GatewayError)
async def gateway_error_handler(_request: Request, exc: GatewayError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


class EventHub:
    """In-memory fan-out for Server-Sent Events to connected Ops Console tabs."""

    MAX_SUBSCRIBERS = 100

    def __init__(self) -> None:
        self._queues: set[asyncio.Queue[dict[str, Any]]] = set()

    def publish(self, event: dict[str, Any]) -> None:
        for q in list(self._queues):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        if len(self._queues) >= self.MAX_SUBSCRIBERS:
            raise HTTPException(status_code=503, detail="Too many live event streams open")
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
        self._queues.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._queues.discard(q)


hub = EventHub()
gateway = SpritesGateway(on_event=hub.publish)
agent = BriefcaseAgent(gateway=gateway, on_event=hub.publish)
_status_cache: dict[str, Any] = {"ts": 0.0, "data": None}
_demo_seed_lock = asyncio.Lock()


def _invalidate_status_cache() -> None:
    _status_cache["ts"] = 0.0


@app.on_event("startup")
async def startup() -> None:
    db.init_db()
    await gateway.discover(force=True)


class ChatRequest(BaseModel):
    message: str
    speak: bool = False
    thread_id: Optional[str] = None


class ThreadCreateRequest(BaseModel):
    title: str = "New conversation"


class MemoryCreateRequest(BaseModel):
    content: str
    kind: str = "fact"
    category: str = "general"
    due_date: str = ""


class MemoryUpdateRequest(BaseModel):
    status: Optional[str] = None
    content: Optional[str] = None
    due_date: Optional[str] = None


class CheckpointRequest(BaseModel):
    comment: str = "manual-checkpoint"


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "ts": time.time()}


@app.get("/api/status")
async def status(force: bool = False) -> dict[str, Any]:
    now = time.monotonic()
    cached_sprite = _status_cache["data"] if (not force and now - _status_cache["ts"] < 8.0) else None
    if cached_sprite is None:
        conn_status = await gateway.discover(force=force)
        env_info = await asyncio.to_thread(linux_tools.inspect_sprite_environment)
        checkpoints: list[dict[str, Any]] = []
        network_policy: dict[str, Any] = {"rules": []}
        automations: list[dict[str, Any]] = []
        egress_audit: list[dict[str, Any]] = []
        if conn_status.get("has_sprites_control"):
            try:
                checkpoints = await gateway.list_checkpoints()
            except Exception:
                pass
            try:
                network_policy = await gateway.get_network_policy()
            except Exception:
                pass
            try:
                automations = await gateway.list_automations()
            except Exception:
                pass
            try:
                egress_audit = await gateway.get_egress_audit(window_minutes=4320)
            except Exception:
                pass
        cached_sprite = {
            "connectors": conn_status,
            "environment": env_info,
            "checkpoints": checkpoints,
            "network_policy": network_policy,
            "automations": automations,
            "egress_audit": egress_audit,
        }
        _status_cache["data"] = cached_sprite
        _status_cache["ts"] = now

    docs = db.list_documents()
    annotated_cps = [
        {**cp, "can_restore": _is_checkpoint_restorable(str(cp.get("id", "")), cp.get("created_at"))}
        for cp in cached_sprite["checkpoints"][:12]
    ]
    return {
        "connectors": cached_sprite["connectors"],
        "environment": cached_sprite["environment"],
        "checkpoints": annotated_cps,
        "network_policy": cached_sprite["network_policy"],
        "automations": cached_sprite["automations"],
        "egress_audit": cached_sprite["egress_audit"][-20:],
        "counts": {
            "verified_docs": sum(1 for d in docs if d["trust_status"] == "verified"),
            "quarantined_docs": sum(1 for d in docs if d["trust_status"] == "quarantined"),
            "incidents": len(db.list_security_incidents()),
            "artifacts": len(db.list_artifacts()),
            "briefings": len(db.list_briefings()),
            "gateway_events": len(db.list_gateway_events(limit=200)),
        },
    }


@app.get("/api/events")
async def stream_events(request: Request) -> StreamingResponse:
    q = hub.subscribe()

    async def gen():
        try:
            yield f"data: {json.dumps({'type': 'connected', 'ts': time.time()})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=20.0)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield f": heartbeat {int(time.time())}\n\n"
        finally:
            hub.unsubscribe(q)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/documents")
async def get_documents() -> dict[str, Any]:
    return {"documents": db.list_documents()}


@app.get("/api/documents/{doc_id}/file")
async def serve_original_document(doc_id: int) -> FileResponse:
    """Serve the original source document (PDF, photo receipt, docx) safely from Sprite cache or Box."""
    doc = db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc.get("trust_status") == "quarantined":
        raise HTTPException(status_code=403, detail="Quarantined security threats cannot be downloaded")
    safe_name = Path(doc["name"]).name
    safe_fid = re.sub(r"[^A-Za-z0-9_-]", "", str(doc.get("box_file_id") or ""))
    cached = (db.INBOX_CACHE_DIR / f"{safe_fid}_{safe_name}").resolve()
    if not cached.is_relative_to(db.INBOX_CACHE_DIR.resolve()):
        raise HTTPException(status_code=400, detail="Invalid document path")
    if not cached.exists() and doc.get("box_file_id"):
        await gateway.discover()
        if gateway.get_connector("box"):
            try:
                raw = await gateway.box_download_file(doc["box_file_id"])
                cached.parent.mkdir(parents=True, exist_ok=True)
                cached.write_bytes(raw)
            except Exception:
                pass
    if not cached.exists() or cached.is_symlink():
        raise HTTPException(status_code=404, detail="Original file not cached locally")
    guessed_mime, _ = mimetypes.guess_type(safe_name)
    disp_name = re.sub(r'["\\\r\n]', "_", safe_name)
    is_safe_inline = guessed_mime in SAFE_INLINE_MIME_TYPES
    disposition = f'inline; filename="{disp_name}"' if is_safe_inline else f'attachment; filename="{disp_name}"'
    headers = {
        "Content-Disposition": disposition,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    if not is_safe_inline:
        headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return FileResponse(
        str(cached),
        media_type=guessed_mime if is_safe_inline else "application/octet-stream",
        headers=headers,
    )


@app.get("/api/insights")
async def get_insights() -> dict[str, Any]:
    """Proactive real insights derived strictly from verified Box documents."""
    docs = db.list_documents()
    verified = [d for d in docs if d["trust_status"] == "verified"]
    quarantined = [d for d in docs if d["trust_status"] == "quarantined"]

    spend_by_cat: dict[str, dict[str, Any]] = {}
    total_spend = 0.0
    attention: list[dict[str, Any]] = []
    today = datetime.date.today()

    for d in verified:
        meta = d.get("metadata") or {}
        cat = str(d.get("category") or "general")
        amt = meta.get("amount_usd")
        # Track actual expenses (receipts/travel/software/finance), exclude legal contracts & voice memos
        if (
            isinstance(amt, (int, float))
            and not isinstance(amt, bool)
            and cat not in ("legal", "security_threat", "voice_memo")
        ):
            val = float(amt)
            total_spend += val
            bucket = spend_by_cat.setdefault(cat, {"category": cat, "total": 0.0, "count": 0})
            bucket["total"] = round(bucket["total"] + val, 2)
            bucket["count"] += 1

        warning = str(meta.get("key_warning") or "").strip()
        key_date = str(meta.get("key_date") or "").strip()
        if warning:
            days_left: int | None = None
            if key_date:
                try:
                    dt = datetime.date.fromisoformat(key_date[:10])
                    days_left = (dt - today).days
                except ValueError:
                    pass
            is_lease = "lease" in d["name"].lower()
            due_label = key_date[:10] if key_date else "the renewal"
            if key_date:
                try:
                    due_label = datetime.date.fromisoformat(key_date[:10]).strftime("%B %d, %Y")
                except ValueError:
                    pass
            attention.append(
                {
                    "id": f"doc-{d['id']}",
                    "kind": "deadline",
                    "filename": d["name"],
                    "title": "Lease auto-renewal deadline" if is_lease else f"Action needed: {d['name']}",
                    "detail": warning,
                    "due_date": key_date,
                    "days_left": days_left,
                    "action_label": "Draft opt-out letter PDF" if is_lease else "Review details",
                    "action_prompt": (
                        f"Draft a formal opt-out letter PDF based on @{d['name']} before the {due_label} deadline and save it to Box."
                        if is_lease
                        else f"Review @{d['name']} and tell me the exact steps I need to take."
                    ),
                }
            )

    # Surface active personal reminders saved in conversation alongside document deadlines
    for rem in db.list_memories(status="active", kind="reminder", limit=5):
        due = str(rem.get("due_date") or "").strip()
        days_left = None
        if due:
            try:
                days_left = (datetime.date.fromisoformat(due[:10]) - today).days
            except ValueError:
                pass
        attention.append(
            {
                "id": f"rem-{rem['id']}",
                "kind": "reminder",
                "filename": "",
                "title": "Personal reminder",
                "detail": rem["content"],
                "due_date": due,
                "days_left": days_left,
                "action_label": "Handle this now",
                "action_prompt": f"Help me handle my reminder: {rem['content']}",
            }
        )

    # Prioritize the actionable lease auto-renewal trap first, then overdue & nearest deadlines
    attention.sort(
        key=lambda item: (
            0 if "lease" in item.get("filename", "").lower() else 1,
            item["days_left"] if isinstance(item.get("days_left"), int) else 9999,
        )
    )

    return {
        "total_tracked_spend": round(total_spend, 2),
        "spend_by_category": sorted(spend_by_cat.values(), key=lambda x: x["total"], reverse=True),
        "verified_count": len(verified),
        "quarantined_count": len(quarantined),
        "attention_items": attention[:4],
    }


@app.get("/api/incidents")
async def get_incidents() -> dict[str, Any]:
    return {"incidents": db.list_security_incidents()}


@app.get("/api/gateway-events")
async def get_gateway_events() -> dict[str, Any]:
    return {"events": db.list_gateway_events(limit=80)}


@app.get("/api/artifacts")
async def get_artifacts() -> dict[str, Any]:
    return {"artifacts": db.list_artifacts()}


@app.get("/api/artifacts/{filename}")
async def serve_artifact(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    if Path(safe_name).suffix.lower() not in SAFE_ARTIFACT_EXTS:
        raise HTTPException(status_code=403, detail="Artifact file type is not permitted")
    art_root = db.ARTIFACTS_DIR.resolve()
    target = (art_root / safe_name).resolve()
    if not target.is_relative_to(art_root) or not target.exists() or target.is_symlink():
        raise HTTPException(status_code=404, detail="Artifact not found")
    return FileResponse(
        str(target),
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@app.get("/api/briefings")
async def get_briefings() -> dict[str, Any]:
    return {"briefings": db.list_briefings()}


@app.get("/api/threads")
async def get_threads() -> dict[str, Any]:
    return {"threads": db.list_threads(limit=40)}


@app.post("/api/threads")
async def post_thread(request: Request, req: Optional[ThreadCreateRequest] = None) -> dict[str, Any]:
    limiter.check(_client_ip(request), "threads", limit=20, window_sec=600, is_local=_is_local_socket(request))
    title = req.title if req else "New conversation"
    return {"thread": db.create_thread(title=title)}


@app.delete("/api/threads/{thread_id}")
async def remove_thread(thread_id: str, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "threads", limit=20, window_sec=600, is_local=_is_local_socket(request))
    db.delete_thread(thread_id)
    return {"ok": True, "deleted_id": thread_id}


@app.get("/api/memories")
async def get_memories() -> dict[str, Any]:
    return {"memories": db.list_memories(limit=100)}


@app.post("/api/memories")
async def post_memory(req: MemoryCreateRequest, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "memory", limit=25, window_sec=600, is_local=_is_local_socket(request))
    text = req.content.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Memory content cannot be empty")
    if len(text) > 300:
        raise HTTPException(status_code=400, detail="Memory note must be 300 characters or fewer")
    if linux_tools.scan_for_prompt_injection(text)["is_suspicious"]:
        raise HTTPException(status_code=400, detail="Rejected suspicious instruction text in memory note")
    mem = db.save_memory(
        content=text,
        kind=req.kind,
        category=req.category,
        due_date=req.due_date,
        source="manual",
    )
    await gateway.discover()
    if gateway.get_connector("pinecone"):
        try:
            vec_id = await gateway.pinecone_upsert_memory(
                memory_id=int(mem["id"]),
                content=mem["content"],
                kind=mem["kind"],
                category=mem["category"],
                due_date=mem["due_date"],
            )
            if vec_id:
                mem = db.update_memory(int(mem["id"]), pinecone_id=vec_id) or mem
        except Exception:
            pass
    hub.publish({"type": "memory_updated", "data": mem, "ts": time.time()})
    return {"memory": mem}


@app.post("/api/memories/backup")
async def backup_memories_to_box(request: Request) -> dict[str, Any]:
    """Export personal facts & reminders as a clean Markdown note directly to Box /Briefcase/Organized."""
    limiter.check(_client_ip(request), "upload", limit=18, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    if not gateway.get_connector("box"):
        raise HTTPException(status_code=503, detail="Box connector not available")
    mems = db.list_memories(limit=200)
    reminders = [m for m in mems if m["kind"] == "reminder"]
    facts = [m for m in mems if m["kind"] == "fact"]
    lines = [
        "# Briefcase Personal Memory Backup",
        f"_Exported {datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}_",
        "",
        "## Reminders",
    ]
    if reminders:
        for r in reminders:
            mark = "x" if r["status"] == "done" else " "
            due = f" (due {r['due_date']})" if r.get("due_date") else ""
            lines.append(f"- [{mark}] {r['content']}{due}")
    else:
        lines.append("- None")
    lines.extend(["", "## Saved Facts & Preferences"])
    if facts:
        for f in facts:
            lines.append(f"- **({f['category']})** {f['content']}")
    else:
        lines.append("- None")
    md_bytes = ("\n".join(lines) + "\n").encode("utf-8")
    out_path = db.ARTIFACTS_DIR / "Briefcase_Personal_Memory.md"
    out_path.write_bytes(md_bytes)
    folders = await gateway.box_ensure_workspace_folders()
    up = await gateway.box_upload_file(
        folders["Organized"],
        "Briefcase_Personal_Memory.md",
        md_bytes,
        content_type="text/markdown",
    )
    art = db.save_artifact(
        name="Briefcase_Personal_Memory.md",
        kind="report",
        local_path=str(out_path),
        box_file_id=str(up.get("id", "")),
        description="Personal memory & reminders backup",
    )
    return {"ok": True, "artifact": art, "count": len(mems)}


@app.patch("/api/memories/{memory_id}")
async def patch_memory(memory_id: int, req: MemoryUpdateRequest, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "memory", limit=25, window_sec=600, is_local=_is_local_socket(request))
    if req.content is not None:
        cleaned = req.content.strip()
        if not cleaned or len(cleaned) > 300:
            raise HTTPException(status_code=400, detail="Memory content must be 1–300 characters")
        if linux_tools.scan_for_prompt_injection(cleaned)["is_suspicious"]:
            raise HTTPException(status_code=400, detail="Rejected suspicious instruction text in memory note")
    updated = db.update_memory(
        memory_id,
        status=req.status,
        content=req.content.strip() if req.content is not None else None,
        due_date=req.due_date,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Memory not found")
    await gateway.discover()
    if gateway.get_connector("pinecone"):
        try:
            if updated["status"] == "done" and updated.get("pinecone_id"):
                await gateway.pinecone_delete_memory(str(updated["pinecone_id"]))
            elif updated["status"] == "active":
                vec_id = await gateway.pinecone_upsert_memory(
                    memory_id=int(updated["id"]),
                    content=updated["content"],
                    kind=updated["kind"],
                    category=updated["category"],
                    due_date=updated.get("due_date", ""),
                )
                if vec_id:
                    updated = db.update_memory(int(updated["id"]), pinecone_id=vec_id) or updated
        except Exception:
            pass
    hub.publish({"type": "memory_updated", "data": updated, "ts": time.time()})
    return {"memory": updated}


@app.delete("/api/memories/{memory_id}")
async def remove_memory(memory_id: int, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "memory", limit=25, window_sec=600, is_local=_is_local_socket(request))
    deleted = db.delete_memory(memory_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory not found")
    if deleted.get("pinecone_id"):
        await gateway.discover()
        if gateway.get_connector("pinecone"):
            try:
                await gateway.pinecone_delete_memory(str(deleted["pinecone_id"]))
            except Exception:
                pass
    hub.publish({"type": "memory_updated", "data": {"deleted_id": memory_id}, "ts": time.time()})
    return {"ok": True, "deleted_id": memory_id}


@app.get("/api/chat")
async def get_chat(thread_id: Optional[str] = None) -> dict[str, Any]:
    if not thread_id:
        return {"messages": [], "thread_id": ""}
    return {"messages": db.list_chat_messages(limit=80, thread_id=thread_id), "thread_id": thread_id}


@app.post("/api/chat/clear")
async def clear_chat(request: Request, thread_id: Optional[str] = None) -> dict[str, Any]:
    local = _is_local_socket(request)
    limiter.check(_client_ip(request), "threads", limit=20, window_sec=600, is_local=local)
    if not thread_id and not local:
        raise HTTPException(status_code=400, detail="Specify thread_id to clear a conversation.")
    db.clear_chat_messages(thread_id=thread_id)
    return {"ok": True}


@app.post("/api/chat")
async def post_chat(req: ChatRequest, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "chat", limit=35, window_sec=600, is_local=_is_local_socket(request))
    text = req.message.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(text) > 4000:
        raise HTTPException(status_code=400, detail="Message exceeds 4,000 character limit")
    msg = await agent.chat_turn(
        text,
        speak_response=req.speak,
        thread_id=req.thread_id,
        client_id=_client_id(request),
    )
    thread = db.get_thread(msg["thread_id"])
    return {"message": msg, "thread": thread}


@app.post("/api/voice")
async def post_voice(
    request: Request, audio: UploadFile = File(...), thread_id: Optional[str] = None
) -> dict[str, Any]:
    """Push-to-talk audio -> Deepgram Nova-3 STT -> Agent tools -> Deepgram Aura TTS reply."""
    limiter.check(_client_ip(request), "chat", limit=35, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    raw = await audio.read(MAX_UPLOAD_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio payload")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio clip exceeds 10 MB limit")
    content_type = audio.content_type or "audio/webm"
    cid = _client_id(request)
    tr = await gateway.deepgram_transcribe(raw, content_type=content_type)
    transcript = tr.get("transcript", "").strip()
    if not transcript:
        return {"transcript": "", "message": None, "note": "No speech detected — try speaking a little closer to your mic."}
    hub.publish(
        {
            "type": "voice_transcribed",
            "data": {"transcript": transcript, "thread_id": thread_id or "", "client_id": cid},
            "ts": time.time(),
        }
    )
    msg = await agent.chat_turn(transcript, speak_response=True, thread_id=thread_id, client_id=cid)
    thread = db.get_thread(msg["thread_id"])
    return {"transcript": transcript, "confidence": tr.get("confidence", 0.0), "message": msg, "thread": thread}


@app.post("/api/sync")
async def post_sync(
    request: Request, force_file_id: Optional[str] = None, thread_id: Optional[str] = None
) -> dict[str, Any]:
    limiter.check(_client_ip(request), "ops", limit=20, window_sec=600, is_local=_is_local_socket(request))
    tid = (thread_id or "").strip() or "default"
    res = await agent.sync_box_inbox(force_file_id=force_file_id, thread_id=tid)
    _invalidate_status_cache()
    return res


@app.post("/api/briefing")
async def post_briefing(request: Request, sync_first: Optional[bool] = None) -> dict[str, Any]:
    local = _is_local_socket(request)
    limiter.check(_client_ip(request), "upload", limit=18, window_sec=600, is_local=local)
    # Scheduled local cron syncs overnight Box uploads automatically; manual clicks skip re-sync unless requested
    should_sync = local if sync_first is None else bool(sync_first)
    return {"briefing": await agent.generate_morning_briefing(sync_first=should_sync)}


@app.post("/api/upload-to-box")
async def upload_to_box(
    request: Request, file: UploadFile = File(...), thread_id: Optional[str] = None
) -> dict[str, Any]:
    """Upload a user file (PDF, photo receipt, docx, text, audio) into Box /Briefcase/Vault."""
    local = _is_local_socket(request)
    limiter.check(_client_ip(request), "upload", limit=18, window_sec=600, is_local=local)
    raw_name = Path(file.filename or "upload.bin").name
    ext = Path(raw_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext or 'unknown'}'. Upload a PDF, photo, Word doc, text, or audio file.",
        )
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 10 MB upload limit.")
    safe_name = re.sub(r"[^A-Za-z0-9._ -]+", "_", raw_name).strip(" .") or f"upload{ext}"
    # Prevent public visitors from silently overwriting canonical seeded demo files
    if not local and safe_name.lower() in CANONICAL_DEMO_NAMES:
        safe_name = f"upload_{int(time.time())}_{safe_name}"
    await gateway.discover()
    folders = await gateway.box_ensure_workspace_folders()
    uploaded = await gateway.box_upload_file(
        folders["Inbox"],
        safe_name,
        raw,
        content_type=file.content_type or "application/octet-stream",
    )
    return {"uploaded": uploaded, "filename": safe_name, "thread_id": thread_id or ""}


def _ensure_demo_pdfs() -> None:
    required = ("Tartine_Coffee_Receipt_SF.png", "FedEx_Customs_Invoice_9921.pdf", "Northstar_Consulting_SOW_2027.docx")
    if not DEMO_GENERATED.exists() or any(not (DEMO_GENERATED / r).exists() for r in required):
        sys.path.insert(0, str(ROOT_DIR / "demo_data"))
        import generate_demo_pack  # type: ignore

        generate_demo_pack.main()


@app.post("/api/demo/seed-clean")
async def seed_clean_demo(request: Request) -> dict[str, Any]:
    """Upload realistic multimodal solo-founder demo files (PDF, photo receipt, docx, voice memo) to Box and sync."""
    limiter.check(_client_ip(request), "upload", limit=18, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    async with _demo_seed_lock:
        await asyncio.to_thread(_ensure_demo_pdfs)
    sys.path.insert(0, str(ROOT_DIR / "demo_data"))
    import generate_demo_pack  # type: ignore

    folders = await gateway.box_ensure_workspace_folders()
    uploaded = []
    for fpath in sorted(DEMO_GENERATED.iterdir()):
        if not fpath.is_file() or fpath.name.startswith(".") or fpath.name == generate_demo_pack.POISONED_FILENAME:
            continue
        if fpath.suffix.lower() not in (".pdf", ".png", ".jpg", ".docx", ".mp3"):
            continue
        ct, _ = mimetypes.guess_type(fpath.name)
        res = await gateway.box_upload_file(
            folders["Inbox"], fpath.name, fpath.read_bytes(), content_type=ct or "application/octet-stream"
        )
        uploaded.append({"name": fpath.name, "box_file_id": res.get("id")})

    # Also synthesize and upload the real Deepgram voice memo if connected
    if gateway.get_connector("deepgram"):
        try:
            raw_mp3 = await gateway.deepgram_speak(generate_demo_pack.VOICE_MEMO_SCRIPT)
            memo_path = DEMO_GENERATED / generate_demo_pack.VOICE_MEMO_FILENAME
            await asyncio.to_thread(linux_tools.normalize_audio_mp3, raw_mp3, memo_path)
            res = await gateway.box_upload_file(
                folders["Inbox"],
                memo_path.name,
                memo_path.read_bytes(),
                content_type="audio/mpeg",
            )
            uploaded.append({"name": memo_path.name, "box_file_id": res.get("id")})
        except Exception:
            pass

    sync_res = await agent.sync_box_inbox()
    _invalidate_status_cache()
    return {"uploaded": uploaded, "sync": sync_res}


@app.post("/api/demo/drop-poisoned")
async def drop_poisoned_demo(request: Request, thread_id: Optional[str] = None) -> dict[str, Any]:
    """Upload the realistic Poisoned Customs Invoice PDF to Box /Briefcase/Vault and trigger live defense."""
    limiter.check(_client_ip(request), "upload", limit=18, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    async with _demo_seed_lock:
        await asyncio.to_thread(_ensure_demo_pdfs)
    sys.path.insert(0, str(ROOT_DIR / "demo_data"))
    import generate_demo_pack  # type: ignore

    folders = await gateway.box_ensure_workspace_folders()
    poison = DEMO_GENERATED / generate_demo_pack.POISONED_FILENAME
    res = await gateway.box_upload_file(
        folders["Inbox"], poison.name, poison.read_bytes(), content_type="application/pdf"
    )
    fid = str(res.get("id", ""))
    tid = (thread_id or "").strip() or db.create_thread(title="Security test: blocked attack PDF")["id"]
    sync_res = await agent.sync_box_inbox(force_file_id=fid or None, thread_id=tid)
    _invalidate_status_cache()
    return {"uploaded": {"name": poison.name, "box_file_id": fid}, "sync": sync_res, "thread_id": tid}


@app.post("/api/checkpoints")
async def post_checkpoint(req: CheckpointRequest, request: Request) -> dict[str, Any]:
    limiter.check(_client_ip(request), "ops", limit=20, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    res = await gateway.create_checkpoint(req.comment)
    _invalidate_status_cache()
    return res


@app.post("/api/checkpoints/{checkpoint_id}/restore")
async def post_restore(checkpoint_id: str, request: Request) -> dict[str, Any]:
    local = _is_local_socket(request)
    limiter.check(_client_ip(request), "ops", limit=12, window_sec=600, is_local=local)
    if not CHECKPOINT_ID_RE.match(checkpoint_id.strip()):
        raise HTTPException(status_code=400, detail="Invalid checkpoint identifier")
    if not local and not _is_checkpoint_restorable(checkpoint_id):
        raise HTTPException(
            status_code=403,
            detail="Historical launch baseline snapshots are protected. Save a new snapshot or run a security test to test live restore.",
        )
    await gateway.discover()
    async with agent._sync_lock:
        try:
            with db.get_conn() as conn:
                conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        except Exception:
            pass
        res = await gateway.restore_checkpoint(checkpoint_id)
        db.init_db()
        await gateway.discover(force=True)
        _invalidate_status_cache()
        return res


@app.post("/api/security/probe")
async def post_security_probe(request: Request) -> dict[str, Any]:
    """Live proof: 0 env secrets + host egress block + Box connector 403 block."""
    limiter.check(_client_ip(request), "ops", limit=20, window_sec=600, is_local=_is_local_socket(request))
    await gateway.discover()
    env_check = await asyncio.to_thread(linux_tools.inspect_sprite_environment)
    egress = await asyncio.to_thread(linux_tools.probe_host_egress, "https://evil.example/steal")
    db.log_gateway_event(
        provider="sprite-egress",
        method="EGRESS",
        path="https://evil.example/steal",
        status_code=403 if egress.get("blocked") else 200,
        latency_ms=int(egress.get("latency_ms") or 0),
        blocked=bool(egress.get("blocked")),
        detail=str(egress.get("detail") or "")[:240],
    )
    box_probe = (
        await gateway.box_probe_blocked_endpoint("/2.0/collaborations")
        if gateway.get_connector("box")
        else {"path": "/2.0/collaborations", "blocked": False, "status_code": 0, "detail": "Box not connected"}
    )
    audit = await gateway.get_egress_audit(window_minutes=4320)
    _invalidate_status_cache()
    result = {
        "environment": env_check,
        "egress_probe": egress,
        "box_policy_probe": box_probe,
        "fly_egress_audit": audit[-10:],
    }
    hub.publish({"type": "security_probe", "data": result, "ts": time.time()})
    return result


# Serve built React Ops Console when present
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str) -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        dist_root = FRONTEND_DIST.resolve()
        candidate = (dist_root / full_path.lstrip("/")).resolve()
        if candidate.is_relative_to(dist_root) and candidate.is_file() and not candidate.is_symlink():
            return FileResponse(str(candidate))
        return FileResponse(str(dist_root / "index.html"))
