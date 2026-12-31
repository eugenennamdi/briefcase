"""Zero-Secret Sprites 2 Connector Gateway Client.

Every external service call (Box, Pinecone, Deepgram, LLM, and Sprites Control Plane)
routes exclusively through http://sprite.internal/v1/gateway/<provider>/<id>/<path>.
No API keys or OAuth tokens ever live inside the Sprite.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import shutil
import subprocess
import time
from dataclasses import dataclass
from typing import Any, Callable

import httpx

import db

GATEWAY_ROOT = os.environ.get("SPRITES_GATEWAY_ROOT", "http://sprite.internal/v1/gateway")
SPRITES_API_VERSION = "2026-12-01"
SPRITE_NAME = os.environ.get("SPRITE_NAME", "briefcase")
PINECONE_INDEX = os.environ.get("PINECONE_INDEX", "briefcase-memory")
PINECONE_NAMESPACE = os.environ.get("PINECONE_NAMESPACE", "verified-vault")
PINECONE_MEMORY_NAMESPACE = os.environ.get("PINECONE_MEMORY_NAMESPACE", "personal-memory")


@dataclass
class ConnectorInfo:
    provider: str
    connection_id: str
    name: str
    gateway_base_url: str
    usage_snippet: str = ""
    raw: dict[str, Any] | None = None


class GatewayError(RuntimeError):
    def __init__(self, provider: str, status_code: int, message: str, blocked: bool = False):
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code
        self.blocked = blocked


class SpritesGateway:
    """Auto-discovers Sprites 2 connectors and emits live telemetry for every gateway call."""

    def __init__(self, on_event: Callable[[dict[str, Any]], None] | None = None) -> None:
        self._on_event = on_event
        self._connectors: dict[str, ConnectorInfo] = {}
        self._restricted: list[dict[str, Any]] = []
        self._available: list[dict[str, Any]] = []
        self._last_discovery: float = 0.0
        self._on_sprite: bool = False

    def _emit(self, event_type: str, payload: dict[str, Any]) -> None:
        if self._on_event:
            try:
                self._on_event({"type": event_type, "data": payload, "ts": time.time()})
            except Exception:
                pass

    async def discover(self, force: bool = False) -> dict[str, Any]:
        """Query http://sprite.internal/v1/gateway/list to discover live connectors."""
        if not force and self._connectors and (time.time() - self._last_discovery) < 15:
            return self.status_summary()

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{GATEWAY_ROOT}/list")
                resp.raise_for_status()
                data = resp.json()
            self._on_sprite = True
            self._connectors.clear()
            for item in data.get("connections", []):
                provider = (item.get("provider") or item.get("type") or "").lower()
                conn_id = item.get("connection_id") or item.get("id") or ""
                name = item.get("display_name") or item.get("name") or provider
                base_url = (
                    item.get("gateway_base_url")
                    or f"{GATEWAY_ROOT}/{provider}/{conn_id}"
                ).rstrip("/")
                info = ConnectorInfo(
                    provider=provider,
                    connection_id=conn_id,
                    name=name,
                    gateway_base_url=base_url,
                    usage_snippet=item.get("usage_snippet", ""),
                    raw=item,
                )
                # Index by normalized provider key AND by custom connector name
                self._connectors[provider] = info
                if name:
                    self._connectors[name.lower()] = info
            self._restricted = data.get("restricted", [])
            self._available = data.get("available", [])
            self._last_discovery = time.time()
        except Exception as exc:
            self._on_sprite = False
            self._last_discovery = time.time()
            return {
                "on_sprite": False,
                "error": str(exc),
                "connected": [],
                "restricted": [],
                "llm_provider": None,
            }

        return self.status_summary()

    def get_connector(self, *keys: str) -> ConnectorInfo | None:
        for k in keys:
            k_low = k.lower()
            if k_low in self._connectors:
                return self._connectors[k_low]
            for name, info in self._connectors.items():
                if k_low in name or k_low in info.provider:
                    return info
        return None

    def pick_llm_connector(self) -> tuple[str, ConnectorInfo] | None:
        """Auto-pick whichever LLM connector is configured on the Sprite."""
        for kind, aliases in (
            ("openrouter", ("openrouter",)),
            ("gemini", ("google-gemini", "gemini", "google_gemini")),
            ("openai", ("openai",)),
            ("anthropic", ("anthropic", "claude")),
        ):
            info = self.get_connector(*aliases)
            if info:
                return kind, info
        return None

    def status_summary(self) -> dict[str, Any]:
        seen_ids: set[str] = set()
        connected = []
        for info in self._connectors.values():
            key = f"{info.provider}:{info.connection_id}"
            if key in seen_ids:
                continue
            seen_ids.add(key)
            connected.append(
                {
                    "provider": info.provider,
                    "name": info.name,
                    "connection_id": info.connection_id,
                    "gateway_base_url": info.gateway_base_url,
                }
            )
        llm = self.pick_llm_connector()
        return {
            "on_sprite": self._on_sprite,
            "sprite_name": SPRITE_NAME,
            "connected": connected,
            "restricted": self._restricted,
            "has_box": self.get_connector("box") is not None,
            "has_pinecone": self.get_connector("pinecone") is not None,
            "has_deepgram": self.get_connector("deepgram") is not None,
            "has_sprites_control": shutil.which("sprite-env") is not None,
            "llm_provider": llm[0] if llm else None,
        }

    async def request(
        self,
        connector: ConnectorInfo,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: Any = None,
        content: bytes | None = None,
        files: Any = None,
        headers: dict[str, str] | None = None,
        timeout: float = 60.0,
    ) -> httpx.Response:
        """Send an authenticated request through the Fly Sprites Gateway without local secrets."""
        clean_path = "/" + path.lstrip("/") if path else ""
        url = f"{connector.gateway_base_url}{clean_path}"
        req_headers = dict(headers or {})
        # Never attach Authorization — Fly's gateway injects org credentials on the host.
        req_headers.pop("Authorization", None)
        req_headers.pop("authorization", None)

        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
                resp = await client.request(
                    method.upper(),
                    url,
                    params=params,
                    json=json_body,
                    content=content,
                    files=files,
                    headers=req_headers,
                )
        except httpx.TimeoutException as exc:
            elapsed_ms = int((time.perf_counter() - t0) * 1000)
            ev = db.log_gateway_event(
                provider=connector.name or connector.provider,
                method=method.upper(),
                path=clean_path or "/",
                status_code=504,
                latency_ms=elapsed_ms,
                blocked=False,
                detail=f"Timeout: {exc}"[:300],
            )
            self._emit("gateway_event", ev)
            raise GatewayError(connector.name or connector.provider, 504, "Upstream gateway request timed out") from exc
        except httpx.HTTPError as exc:
            elapsed_ms = int((time.perf_counter() - t0) * 1000)
            ev = db.log_gateway_event(
                provider=connector.name or connector.provider,
                method=method.upper(),
                path=clean_path or "/",
                status_code=502,
                latency_ms=elapsed_ms,
                blocked=False,
                detail=str(exc)[:300],
            )
            self._emit("gateway_event", ev)
            raise GatewayError(connector.name or connector.provider, 502, "Upstream gateway connection failed") from exc
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        body_preview = ""
        if resp.status_code >= 400:
            try:
                body_preview = resp.text[:300]
            except Exception:
                body_preview = ""

        blocked = resp.status_code == 403 and (
            "not allowed" in body_preview.lower()
            or "policy" in body_preview.lower()
            or "forbidden" in body_preview.lower()
            or "denied" in body_preview.lower()
        )
        ev = db.log_gateway_event(
            provider=connector.name or connector.provider,
            method=method.upper(),
            path=clean_path or "/",
            status_code=resp.status_code,
            latency_ms=elapsed_ms,
            blocked=blocked,
            detail=body_preview if resp.status_code >= 400 else "OK",
        )
        self._emit("gateway_event", ev)

        if resp.status_code >= 400:
            raise GatewayError(
                connector.name or connector.provider,
                resp.status_code,
                f"{connector.name} {method.upper()} {clean_path} -> HTTP {resp.status_code}: {body_preview}",
                blocked=blocked,
            )
        return resp

    # ------------------------------------------------------------------
    # Box Connector (Official OAuth) — $1,500 Partner Prize
    # ------------------------------------------------------------------
    def _box(self) -> ConnectorInfo:
        c = self.get_connector("box")
        if not c:
            raise GatewayError("box", 503, "Box Sprites connector not connected yet.")
        return c

    async def box_list_folder(self, folder_id: str = "0") -> list[dict[str, Any]]:
        entries: list[dict[str, Any]] = []
        offset = 0
        limit = 100
        while True:
            resp = await self.request(
                self._box(),
                "GET",
                f"/2.0/folders/{folder_id}/items",
                params={"fields": "id,name,type,size,modified_at,etag,parent", "limit": limit, "offset": offset},
            )
            body = resp.json()
            batch = body.get("entries", [])
            entries.extend(batch)
            total = int(body.get("total_count") or len(entries))
            offset += len(batch)
            if not batch or offset >= total or offset >= 1000:
                break
        return entries

    async def box_ensure_folder(self, name: str, parent_id: str = "0") -> str:
        entries = await self.box_list_folder(parent_id)
        for item in entries:
            if item.get("type") == "folder" and item.get("name", "").lower() == name.lower():
                return str(item["id"])
        resp = await self.request(
            self._box(),
            "POST",
            "/2.0/folders",
            json_body={"name": name, "parent": {"id": parent_id}},
        )
        return str(resp.json()["id"])

    async def box_ensure_workspace_folders(self) -> dict[str, str]:
        cached = db.get_kv("box_folders")
        if (
            cached
            and cached.get("version") == 2
            and all(k in cached for k in ("root", "Inbox", "Organized", "Briefings", "Quarantine"))
        ):
            return cached
        root_id = await self.box_ensure_folder("Briefcase", "0")
        folders: dict[str, Any] = {"version": 2, "root": root_id}
        folders["Inbox"] = await self.box_ensure_folder("Vault", root_id)
        for sub in ("Organized", "Briefings", "Quarantine"):
            folders[sub] = await self.box_ensure_folder(sub, root_id)
        db.set_kv("box_folders", folders)
        return folders

    async def box_download_file(self, file_id: str) -> bytes:
        resp = await self.request(self._box(), "GET", f"/2.0/files/{file_id}/content", timeout=90.0)
        return resp.content

    async def box_upload_file(
        self,
        folder_id: str,
        filename: str,
        data: bytes,
        content_type: str = "application/octet-stream",
    ) -> dict[str, Any]:
        """Upload via Sprites Box gateway path: POST /upload/files/content (attributes BEFORE file)."""
        attributes = json.dumps({"name": filename, "parent": {"id": folder_id}})
        files = [
            ("attributes", (None, attributes, "application/json")),
            ("file", (filename, data, content_type)),
        ]
        try:
            resp = await self.request(
                self._box(),
                "POST",
                "/upload/files/content",
                files=files,
                timeout=90.0,
            )
            entries = resp.json().get("entries", [])
            return entries[0] if entries else resp.json()
        except GatewayError as err:
            # If file already exists (409 item_name_in_use), upload a new version to /upload/files/{id}/content
            if err.status_code == 409:
                conflict_id = ""
                m_conf = re.search(r'"conflicts"\s*:\s*\{[^{}]*"id"\s*:\s*"(\d+)"', str(err))
                if m_conf:
                    conflict_id = m_conf.group(1)
                if not conflict_id:
                    entries = await self.box_list_folder(folder_id)
                    existing = next(
                        (
                            e
                            for e in entries
                            if e.get("type") == "file"
                            and str(e.get("name", "")).lower() == filename.lower()
                        ),
                        None,
                    )
                    if existing:
                        conflict_id = str(existing["id"])
                if conflict_id:
                    v_files = [
                        ("attributes", (None, json.dumps({"name": filename}), "application/json")),
                        ("file", (filename, data, content_type)),
                    ]
                    resp2 = await self.request(
                        self._box(),
                        "POST",
                        f"/upload/files/{conflict_id}/content",
                        files=v_files,
                        timeout=90.0,
                    )
                    entries2 = resp2.json().get("entries", [])
                    return entries2[0] if entries2 else resp2.json()
            raise

    async def box_move_file(self, file_id: str, dest_folder_id: str) -> dict[str, Any]:
        resp = await self.request(
            self._box(),
            "PUT",
            f"/2.0/files/{file_id}",
            json_body={"parent": {"id": dest_folder_id}},
        )
        return resp.json()

    async def box_probe_blocked_endpoint(self, probe_path: str = "/2.0/collaborations") -> dict[str, Any]:
        """Prove live gateway enforcement by hitting a policy-blocked Box endpoint."""
        try:
            await self.request(self._box(), "GET", probe_path)
            return {
                "path": probe_path,
                "blocked": False,
                "status_code": 200,
                "detail": "Endpoint allowed (add blocked_endpoints policy via scripts/lockdown_policies.sh)",
            }
        except GatewayError as err:
            return {
                "path": probe_path,
                "blocked": err.status_code == 403,
                "status_code": err.status_code,
                "detail": str(err),
            }

    # ------------------------------------------------------------------
    # Deepgram Connector (BYOK) — Startup Program Partner Prize
    # ------------------------------------------------------------------
    def _deepgram(self) -> ConnectorInfo:
        c = self.get_connector("deepgram")
        if not c:
            raise GatewayError("deepgram", 503, "Deepgram Sprites connector not connected yet.")
        return c

    async def deepgram_transcribe(
        self, audio_bytes: bytes, content_type: str = "audio/webm"
    ) -> dict[str, Any]:
        resp = await self.request(
            self._deepgram(),
            "POST",
            "/v1/listen",
            params={"model": "nova-3", "smart_format": "true", "punctuate": "true"},
            content=audio_bytes,
            headers={"Content-Type": content_type},
            timeout=90.0,
        )
        data = resp.json()
        alt = (
            data.get("results", {})
            .get("channels", [{}])[0]
            .get("alternatives", [{}])[0]
        )
        return {
            "transcript": alt.get("transcript", "").strip(),
            "confidence": alt.get("confidence", 0.0),
            "duration": data.get("metadata", {}).get("duration", 0.0),
        }

    @staticmethod
    def _clean_for_speech(text: str, max_chars: int = 1850) -> str:
        """Strip markdown syntax & truncate cleanly at a sentence boundary for natural Deepgram Aura TTS."""
        s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text or "")
        s = re.sub(r"```[\s\S]*?```", " ", s)
        s = re.sub(r"(?m)^\s*[-*•]\s+", "", s)
        s = s.replace("_", " ")
        s = re.sub(r"[#*`>|~]", "", s)
        s = re.sub(r"\s+", " ", s).strip()
        if len(s) <= max_chars:
            return s
        clipped = s[:max_chars]
        last_end = max(clipped.rfind(". "), clipped.rfind("! "), clipped.rfind("? "))
        if last_end > max_chars // 2:
            return clipped[: last_end + 1].strip()
        return clipped.rsplit(" ", 1)[0].strip()

    async def deepgram_speak(
        self, text: str, model: str = "aura-2-thalia-en", max_chars: int = 1850
    ) -> bytes:
        clean_text = self._clean_for_speech(text, max_chars=max_chars)
        resp = await self.request(
            self._deepgram(),
            "POST",
            "/v1/speak",
            params={"model": model, "encoding": "mp3"},
            json_body={"text": clean_text},
            headers={"Content-Type": "application/json"},
            timeout=90.0,
        )
        return resp.content

    # ------------------------------------------------------------------
    # Pinecone Connector (BYOK) — AirPods Pro 3 Partner Prize
    # ------------------------------------------------------------------
    def _pinecone(self) -> ConnectorInfo:
        c = self.get_connector("pinecone")
        if not c:
            raise GatewayError("pinecone", 503, "Pinecone Sprites connector not connected yet.")
        return c

    async def pinecone_list_indexes(self) -> list[dict[str, Any]]:
        resp = await self.request(
            self._pinecone(),
            "GET",
            "/indexes",
            headers={"X-Pinecone-API-Version": "2025-04"},
        )
        return resp.json().get("indexes", [])

    async def pinecone_embed(self, texts: list[str], input_type: str = "passage") -> list[list[float]]:
        """Generate dense embeddings using Pinecone hosted inference through the connector (batched <= 50)."""
        all_vecs: list[list[float]] = []
        for i in range(0, len(texts), 50):
            batch = texts[i : i + 50]
            resp = await self.request(
                self._pinecone(),
                "POST",
                "/embed",
                headers={
                    "Content-Type": "application/json",
                    "X-Pinecone-API-Version": "2025-04",
                },
                json_body={
                    "model": "llama-text-embed-v2",
                    "parameters": {"input_type": input_type, "truncate": "END"},
                    "inputs": [{"text": t[:3500]} for t in batch],
                },
            )
            all_vecs.extend(item["values"] for item in resp.json().get("data", []))
        return all_vecs

    async def pinecone_ensure_index(self) -> str:
        if getattr(self, "_pinecone_index_ready", False):
            return PINECONE_INDEX
        indexes = await self.pinecone_list_indexes()
        for idx in indexes:
            if idx.get("name") == PINECONE_INDEX:
                self._pinecone_index_ready = True
                return PINECONE_INDEX
        await self.request(
            self._pinecone(),
            "POST",
            "/indexes",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={
                "name": PINECONE_INDEX,
                "dimension": 1024,
                "metric": "cosine",
                "spec": {"serverless": {"cloud": "aws", "region": "us-east-1"}},
            },
        )
        for _ in range(15):
            await asyncio.sleep(1.5)
            indexes = await self.pinecone_list_indexes()
            found = next((i for i in indexes if i.get("name") == PINECONE_INDEX), None)
            if found and found.get("status", {}).get("ready"):
                self._pinecone_index_ready = True
                break
        return PINECONE_INDEX

    async def pinecone_upsert_document(
        self,
        *,
        doc_id: str,
        filename: str,
        category: str,
        summary: str,
        chunks: list[str],
    ) -> int:
        """Index verified document chunks into Pinecone via index-by-name gateway routing."""
        if not chunks:
            return 0
        await self.pinecone_ensure_index()
        vectors_raw = await self.pinecone_embed(chunks, input_type="passage")
        vectors = []
        for idx, (chunk, values) in enumerate(zip(chunks, vectors_raw)):
            vectors.append(
                {
                    "id": f"{doc_id}::chunk-{idx}",
                    "values": values,
                    "metadata": {
                        "doc_id": doc_id,
                        "filename": filename,
                        "category": category,
                        "trust_status": "verified",
                        "summary": summary[:500],
                        "text": chunk[:1500],
                    },
                }
            )
        # Sprites Pinecone connector routes index data-plane calls by index name;
        # we verify exact prefix on live Sprite via connector.usage_snippet.
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/vectors/upsert",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={"vectors": vectors, "namespace": PINECONE_NAMESPACE},
        )
        return len(vectors)

    async def pinecone_rerank(
        self, query: str, hits: list[dict[str, Any]], top_n: int = 5
    ) -> list[dict[str, Any]]:
        """Two-stage precision retrieval using Pinecone Hosted Rerank (bge-reranker-v2-m3)."""
        if len(hits) <= 1 or not query.strip():
            return hits[:top_n]
        docs_payload = [
            {
                "id": str(h.get("id") or idx),
                "text": f"{h.get('filename', '')} — {h.get('summary', '')}\n{h.get('text', '')}"[:1800],
            }
            for idx, h in enumerate(hits)
        ]
        try:
            resp = await self.request(
                self._pinecone(),
                "POST",
                "/rerank",
                headers={
                    "Content-Type": "application/json",
                    "X-Pinecone-API-Version": "2025-04",
                },
                json_body={
                    "model": "bge-reranker-v2-m3",
                    "query": query[:500],
                    "top_n": min(top_n, len(hits)),
                    "return_documents": False,
                    "parameters": {"truncate": "END"},
                    "documents": docs_payload,
                },
            )
            reranked: list[dict[str, Any]] = []
            for item in resp.json().get("data", []):
                idx = item.get("index")
                if isinstance(idx, int) and 0 <= idx < len(hits):
                    merged = dict(hits[idx])
                    merged["dense_score"] = merged.get("score")
                    merged["score"] = round(float(item.get("score", merged.get("score", 0.0))), 4)
                    merged["reranked"] = True
                    reranked.append(merged)
            if reranked:
                return reranked
        except Exception:
            pass
        return hits[:top_n]

    async def pinecone_query(
        self, query: str, top_k: int = 5, category: str | None = None
    ) -> list[dict[str, Any]]:
        vectors = await self.pinecone_embed([query], input_type="query")
        if not vectors:
            return []
        filt: dict[str, Any] = {"trust_status": {"$eq": "verified"}}
        if category:
            filt["category"] = {"$eq": category}
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        fetch_k = max(top_k * 2, 10)
        resp = await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/query",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={
                "vector": vectors[0],
                "topK": fetch_k,
                "namespace": PINECONE_NAMESPACE,
                "includeMetadata": True,
                "filter": filt,
            },
        )
        matches = resp.json().get("matches", [])
        raw_hits = [
            {
                "id": m.get("id"),
                "score": round(float(m.get("score", 0.0)), 4),
                **(m.get("metadata") or {}),
            }
            for m in matches
        ]
        return await self.pinecone_rerank(query, raw_hits, top_n=top_k)

    async def pinecone_upsert_memory(
        self,
        *,
        memory_id: int,
        content: str,
        kind: str,
        category: str,
        due_date: str = "",
    ) -> str:
        """Index a personal memory or reminder into Pinecone's personal-memory namespace."""
        await self.pinecone_ensure_index()
        vectors_raw = await self.pinecone_embed([content], input_type="passage")
        if not vectors_raw:
            return ""
        vec_id = f"mem::{memory_id}"
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/vectors/upsert",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={
                "vectors": [
                    {
                        "id": vec_id,
                        "values": vectors_raw[0],
                        "metadata": {
                            "memory_id": memory_id,
                            "kind": kind,
                            "category": category,
                            "due_date": due_date,
                            "text": content[:1500],
                        },
                    }
                ],
                "namespace": PINECONE_MEMORY_NAMESPACE,
            },
        )
        return vec_id

    async def pinecone_query_memories(self, query: str, top_k: int = 5) -> list[dict[str, Any]]:
        """Semantic recall across the user's personal facts and reminders in Pinecone."""
        vectors = await self.pinecone_embed([query], input_type="query")
        if not vectors:
            return []
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        resp = await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/query",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={
                "vector": vectors[0],
                "topK": top_k,
                "namespace": PINECONE_MEMORY_NAMESPACE,
                "includeMetadata": True,
            },
        )
        matches = resp.json().get("matches", [])
        return [
            {
                "id": m.get("id"),
                "score": round(float(m.get("score", 0.0)), 4),
                **(m.get("metadata") or {}),
            }
            for m in matches
        ]

    async def pinecone_delete_memory(self, vec_id: str) -> None:
        if not vec_id:
            return
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/vectors/delete",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={"ids": [vec_id], "namespace": PINECONE_MEMORY_NAMESPACE},
        )

    async def pinecone_delete_document(self, doc_id: str, max_chunks: int = 24) -> None:
        """Delete all indexed chunk vectors for a document removed from Box."""
        if not doc_id:
            return
        data_prefix = db.get_kv("pinecone_data_prefix", f"/indexes/{PINECONE_INDEX}")
        chunk_ids = [f"{doc_id}::chunk-{i}" for i in range(max_chunks)]
        await self.request(
            self._pinecone(),
            "POST",
            f"{data_prefix}/vectors/delete",
            headers={
                "Content-Type": "application/json",
                "X-Pinecone-API-Version": "2025-04",
            },
            json_body={"ids": chunk_ids, "namespace": PINECONE_NAMESPACE},
        )

    async def gemini_extract_media_text(
        self, raw_bytes: bytes, mime_type: str, filename: str
    ) -> str:
        """Use Gemini Vision via the zero-secret Sprites Gateway to transcribe receipt photos & scanned PDFs."""
        conn = self.get_connector("gemini")
        if not conn or not raw_bytes:
            return ""
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        prompt = (
            f"Transcribe ALL readable text from this file ({filename}) faithfully in clean structured plain text. "
            "Include vendor/merchant name, dates, invoice/receipt numbers, itemized amounts, total charged, "
            "and any fine print or footer text verbatim. Do not invent anything not visible."
        )
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": mime_type, "data": b64}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.0},
        }
        primary = os.environ.get("BRIEFCASE_LLM_MODEL", "gemini-2.5-flash")
        for m in (primary, "gemini-2.5-flash-lite"):
            try:
                resp = await self.request(
                    conn,
                    "POST",
                    f"/v1beta/models/{m}:generateContent",
                    json_body=payload,
                    timeout=90.0,
                )
                cands = resp.json().get("candidates") or []
                parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
                text = "\n".join(
                    p.get("text", "") for p in parts if p.get("text") and not p.get("thought")
                ).strip()
                if text:
                    return text
            except GatewayError as err:
                if err.status_code in (429, 500, 502, 503, 504):
                    continue
                raise
        return ""

    # ------------------------------------------------------------------
    # LLM Connector (OpenRouter Managed/BYOK, Gemini, OpenAI, or Anthropic)
    # ------------------------------------------------------------------
    async def llm_chat(
        self,
        messages: list[dict[str, Any]],
        *,
        system: str = "",
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.2,
    ) -> dict[str, Any]:
        """Unified chat + tool-calling across whichever LLM Sprites connector is active."""
        picked = self.pick_llm_connector()
        if not picked:
            raise GatewayError(
                "llm",
                503,
                "No LLM Sprites connector found (connect OpenRouter, Google Gemini, OpenAI, or Anthropic).",
            )
        kind, conn = picked

        if kind in ("openrouter", "openai"):
            model = os.environ.get(
                "BRIEFCASE_LLM_MODEL",
                "google/gemini-2.5-flash" if kind == "openrouter" else "gpt-4.1-mini",
            )
            full_msgs = ([{"role": "system", "content": system}] if system else []) + messages
            payload: dict[str, Any] = {
                "model": model,
                "messages": full_msgs,
                "temperature": temperature,
            }
            if tools:
                payload["tools"] = tools
                payload["tool_choice"] = "auto"
            path = "/api/v1/chat/completions" if kind == "openrouter" else "/v1/chat/completions"
            resp = await self.request(conn, "POST", path, json_body=payload, timeout=90.0)
            choices = resp.json().get("choices") or []
            msg = (choices[0].get("message") or {}) if choices else {}
            return {
                "content": msg.get("content") or "",
                "tool_calls": msg.get("tool_calls") or [],
                "provider": kind,
                "model": model,
            }

        if kind == "gemini":
            model = os.environ.get("BRIEFCASE_LLM_MODEL", "gemini-2.5-flash")
            contents: list[dict[str, Any]] = []
            for m in messages:
                role = "model" if m["role"] == "assistant" else "user"
                if m["role"] == "tool":
                    fn_part = {
                        "functionResponse": {
                            "name": m.get("name", "tool"),
                            "response": {"result": m.get("content", "")},
                        }
                    }
                    # Coalesce parallel tool results into ONE user turn (Gemini returns HTTP 400 otherwise)
                    if (
                        contents
                        and contents[-1]["role"] == "user"
                        and contents[-1]["parts"]
                        and "functionResponse" in contents[-1]["parts"][0]
                    ):
                        contents[-1]["parts"].append(fn_part)
                    else:
                        contents.append({"role": "user", "parts": [fn_part]})
                elif m.get("gemini_parts"):
                    contents.append({"role": "model", "parts": m["gemini_parts"]})
                elif m.get("tool_calls"):
                    parts = []
                    if m.get("content"):
                        parts.append({"text": m["content"]})
                    for tc in m["tool_calls"]:
                        fn = tc["function"]
                        raw_a = fn.get("arguments", {})
                        try:
                            args = json.loads(raw_a) if isinstance(raw_a, str) else raw_a
                        except Exception:
                            args = {}
                        if not isinstance(args, dict):
                            args = {}
                        parts.append({"functionCall": {"name": fn["name"], "args": args}})
                    contents.append({"role": "model", "parts": parts})
                else:
                    text_part = {"text": str(m.get("content", ""))}
                    if (
                        contents
                        and contents[-1]["role"] == role
                        and contents[-1]["parts"]
                        and "text" in contents[-1]["parts"][0]
                    ):
                        contents[-1]["parts"].append(text_part)
                    else:
                        contents.append({"role": role, "parts": [text_part]})
            payload = {
                "contents": contents,
                "generationConfig": {"temperature": temperature},
            }
            if system:
                payload["systemInstruction"] = {"parts": [{"text": system}]}
            if tools:
                payload["tools"] = [
                    {
                        "functionDeclarations": [
                            {
                                "name": t["function"]["name"],
                                "description": t["function"]["description"],
                                "parameters": t["function"]["parameters"],
                            }
                            for t in tools
                        ]
                    }
                ]
            last_err: GatewayError | None = None
            for candidate_model in (model, "gemini-2.5-flash-lite"):
                for attempt in range(2):
                    try:
                        resp = await self.request(
                            conn,
                            "POST",
                            f"/v1beta/models/{candidate_model}:generateContent",
                            json_body=payload,
                            timeout=90.0,
                        )
                        model = candidate_model
                        last_err = None
                        break
                    except GatewayError as err:
                        last_err = err
                        if err.status_code in (429, 500, 502, 503, 504):
                            await asyncio.sleep(0.8 * (attempt + 1))
                            continue
                        raise
                if last_err is None:
                    break
            if last_err is not None:
                raise last_err
            data = resp.json()
            cands = data.get("candidates") or []
            parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
            text_chunks = []
            tool_calls = []
            for idx, p in enumerate(parts):
                if "text" in p and not p.get("thought"):
                    text_chunks.append(p["text"])
                if "functionCall" in p:
                    fc = p["functionCall"]
                    fc_name = fc.get("name")
                    if not fc_name:
                        continue
                    fc_args = fc.get("args")
                    tool_calls.append(
                        {
                            "id": f"call_{idx}_{int(time.time()*1000)}",
                            "type": "function",
                            "function": {
                                "name": fc_name,
                                "arguments": json.dumps(fc_args if isinstance(fc_args, dict) else {}),
                            },
                        }
                    )
            return {
                "content": "\n".join(text_chunks).strip(),
                "tool_calls": tool_calls,
                "gemini_parts": parts,
                "provider": "gemini",
                "model": model,
            }

        # Anthropic connector
        model = os.environ.get("BRIEFCASE_LLM_MODEL", "claude-sonnet-4-5")
        anth_msgs: list[dict[str, Any]] = []
        for m in messages:
            if m["role"] == "tool":
                tr_blk = {
                    "type": "tool_result",
                    "tool_use_id": m.get("tool_call_id", "call_0"),
                    "content": str(m.get("content", "")),
                }
                if (
                    anth_msgs
                    and anth_msgs[-1]["role"] == "user"
                    and isinstance(anth_msgs[-1]["content"], list)
                    and anth_msgs[-1]["content"]
                    and anth_msgs[-1]["content"][0].get("type") == "tool_result"
                ):
                    anth_msgs[-1]["content"].append(tr_blk)
                else:
                    anth_msgs.append({"role": "user", "content": [tr_blk]})
            elif m.get("tool_calls"):
                blocks = []
                if m.get("content"):
                    blocks.append({"type": "text", "text": m["content"]})
                for tc in m["tool_calls"]:
                    fn = tc["function"]
                    raw_a = fn.get("arguments", {})
                    try:
                        args = json.loads(raw_a) if isinstance(raw_a, str) else raw_a
                    except Exception:
                        args = {}
                    if not isinstance(args, dict):
                        args = {}
                    blocks.append(
                        {"type": "tool_use", "id": tc["id"], "name": fn["name"], "input": args}
                    )
                anth_msgs.append({"role": "assistant", "content": blocks})
            else:
                anth_msgs.append({"role": m["role"], "content": str(m.get("content", ""))})
        payload = {
            "model": model,
            "max_tokens": 1800,
            "temperature": temperature,
            "system": system,
            "messages": anth_msgs,
        }
        if tools:
            payload["tools"] = [
                {
                    "name": t["function"]["name"],
                    "description": t["function"]["description"],
                    "input_schema": t["function"]["parameters"],
                }
                for t in tools
            ]
        resp = await self.request(
            conn,
            "POST",
            "/v1/messages",
            headers={"anthropic-version": "2023-06-01"},
            json_body=payload,
            timeout=90.0,
        )
        data = resp.json()
        text_chunks = []
        tool_calls = []
        for blk in data.get("content", []):
            if blk.get("type") == "text":
                text_chunks.append(blk.get("text", ""))
            elif blk.get("type") == "tool_use":
                tool_calls.append(
                    {
                        "id": blk["id"],
                        "type": "function",
                        "function": {
                            "name": blk["name"],
                            "arguments": json.dumps(blk.get("input", {})),
                        },
                    }
                )
        return {
            "content": "\n".join(text_chunks).strip(),
            "tool_calls": tool_calls,
            "provider": "anthropic",
            "model": model,
        }

    # ------------------------------------------------------------------
    # Native Sprites 2 Guest Control (`sprite-env` — Zero Token Needed!)
    # ------------------------------------------------------------------
    @staticmethod
    def _parse_ndjson(text: str) -> list[dict[str, Any]]:
        events = []
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                events.append({"raw": line})
        return events

    async def _run_sprite_env(self, *args: str, timeout: float = 45.0) -> tuple[int, str, str]:
        if not shutil.which("sprite-env"):
            return 127, "", "sprite-env not installed (off-Sprite)"
        proc = await asyncio.create_subprocess_exec(
            "sprite-env",
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
            return proc.returncode or 0, out_b.decode("utf-8", errors="replace"), err_b.decode("utf-8", errors="replace")
        except asyncio.TimeoutError:
            proc.kill()
            return -1, "", "sprite-env command timed out"

    async def list_checkpoints(self) -> list[dict[str, Any]]:
        rc, out, _ = await self._run_sprite_env("checkpoint", "list")
        if rc != 0 or not out.strip():
            return []
        try:
            data = json.loads(out)
            items = data.get("checkpoints", []) if isinstance(data, dict) else data
            normalized = []
            for cp in items:
                local_id = cp.get("local_id") or cp.get("id", "")
                raw_name = cp.get("name") or cp.get("comment") or local_id
                display_comment = local_id if str(raw_name).startswith("cp:") else raw_name
                normalized.append(
                    {
                        "id": local_id,
                        "full_id": cp.get("id", ""),
                        "comment": display_comment,
                        "created_at": cp.get("created_at"),
                    }
                )
            return normalized
        except Exception:
            return []

    async def create_checkpoint(self, comment: str) -> dict[str, Any]:
        safe_name = "".join(ch if (ch.isalnum() or ch in "-_") else "-" for ch in comment)[:48] or f"cp-{int(time.time())}"
        t0 = time.perf_counter()
        rc, out, err = await self._run_sprite_env("checkpoint", "create", safe_name, timeout=60.0)
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        if rc != 0:
            return {"skipped": True, "reason": (err or out).strip()[:240]}
        ev = db.log_gateway_event(
            provider="sprite-env",
            method="CHECKPOINT",
            path=f"create/{safe_name}",
            status_code=200,
            latency_ms=elapsed_ms,
            blocked=False,
            detail="OK",
        )
        self._emit("gateway_event", ev)
        cps = await self.list_checkpoints()
        matched = next((c for c in cps if c.get("comment") == safe_name or c.get("id") == safe_name), None)
        if not matched and cps:
            matched = max(cps, key=lambda c: float(c.get("created_at") or 0))
        cp_id = matched["id"] if matched else safe_name
        result = {"checkpoint_id": cp_id, "comment": safe_name, "latency_ms": elapsed_ms}
        self._emit("checkpoint_created", result)
        return result

    async def restore_checkpoint(self, checkpoint_id: str) -> dict[str, Any]:
        t0 = time.perf_counter()
        rc, out, err = await self._run_sprite_env("checkpoint", "restore", checkpoint_id, timeout=60.0)
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        msg = (err or out).strip()
        if rc != 0:
            # Fly's host closes the guest bridge as it swaps the Sprite rootfs and restarts the VM
            low = msg.lower()
            if "bridge closed" in low or "bridge_error" in low or "connection reset" in low or "eof" in low:
                return {"restored": checkpoint_id, "latency_ms": elapsed_ms, "restarting": True}
            raise GatewayError("sprite-env", 500, f"Checkpoint restore failed: {msg}")
        return {"restored": checkpoint_id, "latency_ms": elapsed_ms, "restarting": False}

    async def get_network_policy(self) -> dict[str, Any]:
        rc, out, _ = await self._run_sprite_env("policy", "network", "get")
        if rc != 0 or not out.strip():
            return {"rules": []}
        try:
            data = json.loads(out)
            return data if isinstance(data, dict) else {"rules": []}
        except Exception:
            return {"rules": []}

    async def get_egress_audit(self, window_minutes: int = 180) -> list[dict[str, Any]]:
        since_ms = int((time.time() - window_minutes * 60) * 1000)
        rc, out, _ = await self._run_sprite_env("policy", "network", "audit", "--since-ms", str(since_ms))
        if rc != 0 or not out.strip():
            return []
        return self._parse_ndjson(out)

    async def list_automations(self) -> list[dict[str, Any]]:
        rc, out, _ = await self._run_sprite_env("automation", "list")
        if rc != 0 or not out.strip():
            return []
        try:
            data = json.loads(out)
            if isinstance(data, list):
                return data
            return data.get("data") or data.get("automations") or []
        except Exception:
            return []
