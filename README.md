# Briefcase

**Your private AI for your files — built on Fly.io Sprites 2 for Hack-mas 2026.**

**Live App:** https://briefcase-capbf.sprites.app

Drop receipts, photos, contracts, Word docs, or voice notes into Box. Ask Briefcase anything by voice or text — it reads your files (including thermal receipt photos via Gemini Vision OCR and voice memos via Deepgram Nova-3), remembers your personal details and reminders across conversations, runs real sandboxed Python math to build charts & spreadsheets, drafts ready-to-sign formal PDFs saved directly back to Box, catches prompt-injection attachments, and records a spoken audio briefing every morning while sleeping to zero.

### Verify in 30 Seconds (For Judges)

1. **Test Fly.io Sprites zero-trust containment (1 click):** On the Hero, click **"Simulate a prompt-injection attack"**. Briefcase drops `FedEx_Customs_Invoice_9921.pdf` (hidden white-on-white prompt injection) into Box, catches it before Pinecone indexing, moves it to `/Briefcase/Quarantine`, and renders a live inline `SafetyCard` proving **0 env secrets**, **`evil.example` blocked at host**, **Box `/2.0/collaborations` `HTTP 403`**, and **~300ms Sprite snapshot rewind**.
2. **Test real Linux Python + Box write-back:** Click **"Total my Q4 spending & chart it"**. Expand the tool trace to inspect the actual Python script and `stdout` executed inside the Sprite VM, expand the generated matplotlib chart, and click **Box ↗** to open the saved artifact in Box `/Organized`.
3. **Test multimodal Box + Pinecone Hosted Rerank + Deepgram Nova-3:** Open **Files** → click `Tartine_Coffee_Receipt_SF.png` (thermal photo + Gemini Vision OCR) and `Voice_Memo_CPA_Prep.mp3` (inline audio + Deepgram Nova-3 transcript), then click **"Check my CPA voice note & Jan deadlines"** to see cross-file recall scored via Pinecone `/embed` + `/rerank` (`bge-reranker-v2-m3`).
4. **Inspect Sprite runtime & sleep-to-zero automation:** Open **Safety** to see live Sprite disk/tools (`pdftotext`, `ffmpeg`, `python3`, `sprite-env`), live gateway & blocked egress logs, and restorable snapshots; open **Briefings** to inspect the `07:30 UTC` `sleep_if_woken` cron run history (`exit 0`).

| Light Mode | Dark Mode |
| --- | --- |
| ![Briefcase Light Mode](docs/screenshots/hero-light.png) | ![Briefcase Dark Mode](docs/screenshots/hero-dark.png) |

| Memory-Aware Formal PDF Drafting | Workspace Safety & Zero-Trust Proof |
| --- | --- |
| ![Formal PDF Flow](docs/screenshots/pdf-flow.png) | ![Workspace Safety Drawer](docs/screenshots/safety-drawer.png) |

| Cross-Chat Personal Memory & History | Mobile-First (iPhone & iPad) |
| --- | --- |
| ![Personal Memory & Reminders](docs/screenshots/memory-drawer.png) | <img src="docs/screenshots/mobile-hero.png" alt="Briefcase Mobile View" width="290" /> |

---

## Security Model & Defense-in-Depth on Fly.io Sprites

Prompt-injection text heuristics alone are never a complete boundary — so Briefcase layers application-level screening on top of hard Fly.io Sprite containment that **still holds even if a novel payload evades text scanning**:

1. **Zero secrets inside the VM:** Every call to **Box**, **Pinecone**, **Deepgram**, and **Google Gemini** routes through `http://sprite.internal/v1/gateway/...`. Running `env` inside the Sprite returns **0 secret variables**.
2. **Host-enforced internet air-gap:** The Sprite enforces `{"rules":[{"domain":"*","action":"deny"}]}` at the host firewall. Any unauthorized outbound attempt (`evil.example`) fails at DNS/egress and logs live to **Safety → Activity → Blocked**.
3. **Gateway-enforced Box policy (`HTTP 403`):** The Box OAuth connector restricts endpoints to file/folder read & upload only, blocking `/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, and `/2.0/web_links*` at Fly's gateway.
4. **Strict Allowlist Python Sandbox & Hardened HTTP Layer:** LLM-generated Python math/chart scripts pass a strict import allowlist AST validator (forbidding aliases, dunders, C-extension sockets, and shell modules) plus a CPython `sys.addaudithook` path/socket/process guard, isolated interpreter mode (`python -I`), isolated per-run output directories, and OS CPU/file-size/FD `rlimit` caps. Public routes enforce SPA path-traversal protection, quarantined-file download blocks (`403`), same-origin CORS, `X-Content-Type-Options: nosniff`, per-IP rate limits (non-spoofable loopback check), bounded `10 MB` uploads & `.docx` ZIP-bomb guards, safe artifact allowlists, and protected launch-baseline snapshots.
5. **Instant Restore Points & Sleep-to-Zero Automation:** Native `sprite-env` checkpoints enable ~300ms undo. The scheduled `07:30 UTC` daily briefing automation runs unattended (verified live across Dec 28–30 waking, normalizing `.mp3` audio with `ffmpeg`, saving to Box, and sleeping back to zero — **$0.46** total monthly Sprite usage under a **$15.00** spend cap).

```mermaid
flowchart LR
    User["You (Voice / Web / Mobile)"] <-->|HTTPS| Sprite["Fly.io Sprite (Ubuntu · 0 env secrets · Internet locked off)"]
    Sprite -->|pdftotext · docx · ffmpeg · Python| Local["Durable Disk (SQLite · Threads · Memory · Charts · Audio)"]
    Sprite -->|"http://sprite.internal/v1/gateway/..."| GW["Fly.io Sprites Connector Gateway"]
    GW -->|Box OAuth + blocked_endpoints| Box["Box (/Vault · /Organized · /Briefings · /Quarantine)"]
    GW -->|Pinecone BYOK| Pinecone["Pinecone (verified-vault + personal-memory)"]
    GW -->|Deepgram BYOK| Deepgram["Deepgram (Nova-3 STT · Aura TTS)"]
    GW -->|Gemini BYOK| LLM["Gemini 2.5 Flash (Reasoning & Vision OCR)"]
```

---

## Partner Connectors Used

- **Box (OAuth Connector):** Syncs `/Briefcase/Vault` (mixed-format PDFs, thermal receipt `.png` photos, `.docx` contracts, and `.mp3` voice memos with ETag versioning + deletion reconciliation), moves quarantined threats to `/Briefcase/Quarantine`, saves Python-generated charts, CSVs, formal PDFs, memory backups, incident reports, and audio briefings via `POST /upload/files/content` (with `409` versioning + direct `Open in Box` links), and blocks sharing endpoints via gateway policy (`HTTP 403`).
- **Pinecone (BYOK Connector):** Uses two-stage **Pinecone Hosted Inference** — `/embed` (`llama-text-embed-v2`) + `/rerank` (`bge-reranker-v2-m3`) — across dual namespaces (`verified-vault` for verified Box documents with poison-proof gating, and `personal-memory` for durable cross-chat facts & reminders with full edit/delete sync).
- **Deepgram (BYOK Connector):** Nova-3 speech-to-text (with confidence & duration telemetry) for push-to-talk voice commands & Box audio memos, plus Aura-2 text-to-speech normalized with `ffmpeg` (`loudnorm`) for spoken replies and daily `.mp3` morning briefings.

---

## Deploy Your Own

```bash
# 1. Sign in to Fly.io
fly auth login

# 2. Deploy Briefcase to your Sprite (installs pdftotext, ffmpeg, Python venv, HTTP service & cron)
./scripts/deploy_to_sprite.sh

# 3. Connect Box, Pinecone, Deepgram, and Gemini in Fly Dashboard -> Sandboxes -> Connectors
# 4. Enforce air-gap egress & Box endpoint block-lists + set monthly spend guard
./scripts/lockdown_policies.sh
fly sprites spend-limit set briefcase 15

# Run local smoke checks
.venv/bin/python backend/test_smoke.py
```
