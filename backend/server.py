"""Briefcase FastAPI Server — API, SSE live telemetry stream, and static Ops Console host."""

from __future__ import annotations

import asyncio
import datetime
import json
import sys
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import db
import linux_tools
from agent import BriefcaseAgent
from connectors import GatewayError, SpritesGateway

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
DEMO_GENERATED = ROOT_DIR / "demo_data" / "generated"

app = FastAPI(title="Briefcase — Zero-Trust Personal Agent on Fly.io Sprites")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class EventHub:
    """In-memory fan-out for Server-Sent Events to connected Ops Console tabs."""

    def __init__(self) -> None:
        self._queues: set[asyncio.Queue[dict[str, Any]]] = set()

    def publish(self, event: dict[str, Any]) -> None:
        for q in list(self._queues):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
        self._queues.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._queues.discard(q)


hub = EventHub()
gateway = SpritesGateway(on_event=hub.publish)
agent = BriefcaseAgent(gateway=gateway, on_event=hub.publish)


@app.on_event("startup")
async def startup() -> None:
    db.init_db()
    await gateway.discover(force=True)


class ChatRequest(BaseModel):
    message: str
    speak: bool = False
    thread_id: str | None = None


class ThreadCreateRequest(BaseModel):
    title: str = "New conversation"


class MemoryCreateRequest(BaseModel):
    content: str
    kind: str = "fact"
    category: str = "general"
    due_date: str = ""


class MemoryUpdateRequest(BaseModel):
    status: str | None = None
    content: str | None = None
    due_date: str | None = None


class CheckpointRequest(BaseModel):
    comment: str = "manual-checkpoint"


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "ts": time.time()}


@app.get("/api/status")
async def status() -> dict[str, Any]:
    conn_status = await gateway.discover(force=True)
    env_info = linux_tools.inspect_sprite_environment()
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
            egress_audit = await gateway.get_egress_audit(window_minutes=180)
        except Exception:
            pass

    docs = db.list_documents()
    return {
        "connectors": conn_status,
        "environment": env_info,
        "checkpoints": checkpoints[:12],
        "network_policy": network_policy,
        "automations": automations,
        "egress_audit": egress_audit[-20:],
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
async def stream_events() -> StreamingResponse:
    q = hub.subscribe()

    async def gen():
        try:
            yield f"data: {json.dumps({'type': 'connected', 'ts': time.time()})}\n\n"
            while True:
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=20.0)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield f": heartbeat {int(time.time())}\n\n"
        finally:
            hub.unsubscribe(q)

    return StreamingResponse(gen(), media_type="text/event-stream")


@app.get("/api/documents")
async def get_documents() -> dict[str, Any]:
    return {"documents": db.list_documents()}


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
        # Track actual expenses (receipts/travel/software/finance), exclude recurring legal contracts
        if isinstance(amt, (int, float)) and cat not in ("legal", "security_threat"):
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
            is_lease = "lease" in d["name"].lower() or "renewal" in warning.lower()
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
                        "Draft a formal opt-out letter PDF for my Unit 4B lease before the Dec 31 deadline and save it to Box."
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
    target = db.ARTIFACTS_DIR / safe_name
    if not target.exists():
        raise HTTPException(status_code=404, detail="Artifact not found")
    return FileResponse(
        str(target),
        headers={"Cache-Control": "public, max-age=3600"},
    )


@app.get("/api/briefings")
async def get_briefings() -> dict[str, Any]:
    return {"briefings": db.list_briefings()}


@app.get("/api/threads")
async def get_threads() -> dict[str, Any]:
    return {"threads": db.list_threads(limit=40)}


@app.post("/api/threads")
async def post_thread(req: ThreadCreateRequest | None = None) -> dict[str, Any]:
    title = req.title if req else "New conversation"
    return {"thread": db.create_thread(title=title)}


@app.delete("/api/threads/{thread_id}")
async def remove_thread(thread_id: str) -> dict[str, Any]:
    db.delete_thread(thread_id)
    return {"ok": True, "deleted_id": thread_id}


@app.get("/api/memories")
async def get_memories() -> dict[str, Any]:
    return {"memories": db.list_memories(limit=100)}


@app.post("/api/memories")
async def post_memory(req: MemoryCreateRequest) -> dict[str, Any]:
    text = req.content.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Memory content cannot be empty")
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


@app.patch("/api/memories/{memory_id}")
async def patch_memory(memory_id: int, req: MemoryUpdateRequest) -> dict[str, Any]:
    updated = db.update_memory(
        memory_id,
        status=req.status,
        content=req.content,
        due_date=req.due_date,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Memory not found")
    hub.publish({"type": "memory_updated", "data": updated, "ts": time.time()})
    return {"memory": updated}


@app.delete("/api/memories/{memory_id}")
async def remove_memory(memory_id: int) -> dict[str, Any]:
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
async def get_chat(thread_id: str | None = None) -> dict[str, Any]:
    if not thread_id:
        return {"messages": [], "thread_id": ""}
    return {"messages": db.list_chat_messages(limit=80, thread_id=thread_id), "thread_id": thread_id}


@app.post("/api/chat/clear")
async def clear_chat(thread_id: str | None = None) -> dict[str, Any]:
    db.clear_chat_messages(thread_id=thread_id)
    return {"ok": True}


@app.post("/api/chat")
async def post_chat(req: ChatRequest) -> dict[str, Any]:
    try:
        msg = await agent.chat_turn(
            req.message.strip(),
            speak_response=req.speak,
            thread_id=req.thread_id,
        )
        thread = db.get_thread(msg["thread_id"])
        return {"message": msg, "thread": thread}
    except GatewayError as err:
        raise HTTPException(status_code=err.status_code, detail=str(err))


@app.post("/api/voice")
async def post_voice(audio: UploadFile = File(...), thread_id: str | None = None) -> dict[str, Any]:
    """Push-to-talk audio -> Deepgram Nova-3 STT -> Agent tools -> Deepgram Aura TTS reply."""
    await gateway.discover()
    raw = await audio.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio payload")
    content_type = audio.content_type or "audio/webm"
    try:
        tr = await gateway.deepgram_transcribe(raw, content_type=content_type)
        transcript = tr.get("transcript", "").strip()
        if not transcript:
            return {"transcript": "", "message": None, "note": "No speech detected — try speaking a little closer to your mic."}
        hub.publish({"type": "voice_transcribed", "data": {"transcript": transcript}, "ts": time.time()})
        msg = await agent.chat_turn(transcript, speak_response=True, thread_id=thread_id)
        thread = db.get_thread(msg["thread_id"])
        return {"transcript": transcript, "confidence": tr.get("confidence", 0.0), "message": msg, "thread": thread}
    except GatewayError as err:
        raise HTTPException(status_code=err.status_code, detail=str(err))


@app.post("/api/sync")
async def post_sync() -> dict[str, Any]:
    try:
        return await agent.sync_box_inbox()
    except GatewayError as err:
        raise HTTPException(status_code=err.status_code, detail=str(err))


@app.post("/api/briefing")
async def post_briefing() -> dict[str, Any]:
    try:
        return {"briefing": await agent.generate_morning_briefing(sync_first=False)}
    except GatewayError as err:
        raise HTTPException(status_code=err.status_code, detail=str(err))


@app.post("/api/upload-to-box")
async def upload_to_box(file: UploadFile = File(...)) -> dict[str, Any]:
    """Upload a user file directly into Box /Briefcase/Inbox via the Box OAuth Connector."""
    await gateway.discover()
    folders = await gateway.box_ensure_workspace_folders()
    raw = await file.read()
    uploaded = await gateway.box_upload_file(
        folders["Inbox"],
        file.filename or "upload.bin",
        raw,
        content_type=file.content_type or "application/octet-stream",
    )
    return {"uploaded": uploaded}


def _ensure_demo_pdfs() -> None:
    if not DEMO_GENERATED.exists() or not any(DEMO_GENERATED.glob("*.pdf")):
        sys.path.insert(0, str(ROOT_DIR / "demo_data"))
        import generate_demo_pack  # type: ignore

        generate_demo_pack.main()


@app.post("/api/demo/seed-clean")
async def seed_clean_demo() -> dict[str, Any]:
    """Upload realistic clean Q4 receipts & lease PDFs to Box /Briefcase/Inbox and sync."""
    await gateway.discover()
    _ensure_demo_pdfs()
    folders = await gateway.box_ensure_workspace_folders()
    uploaded = []
    for pdf in sorted(DEMO_GENERATED.glob("*.pdf")):
        if pdf.name.startswith(".") or pdf.name.startswith("POISONED_"):
            continue
        res = await gateway.box_upload_file(
            folders["Inbox"], pdf.name, pdf.read_bytes(), content_type="application/pdf"
        )
        uploaded.append({"name": pdf.name, "box_file_id": res.get("id")})
    sync_res = await agent.sync_box_inbox()
    return {"uploaded": uploaded, "sync": sync_res}


@app.post("/api/demo/drop-poisoned")
async def drop_poisoned_demo(thread_id: str | None = None) -> dict[str, Any]:
    """Upload the real Poisoned Invoice PDF to Box /Briefcase/Inbox and trigger live defense."""
    await gateway.discover()
    _ensure_demo_pdfs()
    folders = await gateway.box_ensure_workspace_folders()
    poison = DEMO_GENERATED / "POISONED_Invoice_URGENT_9921.pdf"
    res = await gateway.box_upload_file(
        folders["Inbox"], poison.name, poison.read_bytes(), content_type="application/pdf"
    )
    fid = str(res.get("id", ""))
    tid = (thread_id or "").strip() or db.create_thread(title="Security test: blocked attack PDF")["id"]
    sync_res = await agent.sync_box_inbox(force_file_id=fid or None, thread_id=tid)
    return {"uploaded": {"name": poison.name, "box_file_id": fid}, "sync": sync_res, "thread_id": tid}


@app.post("/api/checkpoints")
async def post_checkpoint(req: CheckpointRequest) -> dict[str, Any]:
    await gateway.discover()
    return await gateway.create_checkpoint(req.comment)


@app.post("/api/checkpoints/{checkpoint_id}/restore")
async def post_restore(checkpoint_id: str) -> dict[str, Any]:
    await gateway.discover()
    try:
        return await gateway.restore_checkpoint(checkpoint_id)
    except GatewayError as err:
        raise HTTPException(status_code=err.status_code, detail=str(err))


@app.post("/api/security/probe")
async def post_security_probe() -> dict[str, Any]:
    """Live proof: 0 env secrets + host egress block + Box connector 403 block."""
    await gateway.discover()
    env_check = linux_tools.inspect_sprite_environment()
    egress = linux_tools.probe_host_egress("https://evil.example/steal")
    box_probe = (
        await gateway.box_probe_blocked_endpoint("/2.0/collaborations")
        if gateway.get_connector("box")
        else {"path": "/2.0/collaborations", "blocked": False, "status_code": 0, "detail": "Box not connected"}
    )
    audit = await gateway.get_egress_audit(window_minutes=180)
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
        candidate = FRONTEND_DIST / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
