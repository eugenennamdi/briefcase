# Briefcase

**Your private AI for your files — built on Fly.io Sprites 2 for Hack-mas 2026.**

**Live App:** https://briefcase-capbf.sprites.app

Drop receipts, photos, contracts, Word docs, or voice notes into Box. Ask Briefcase anything by voice or text — it reads your files (including receipt photos and scanned PDFs), remembers your personal details and reminders across conversations, runs real Python math to build charts & spreadsheets, drafts ready-to-sign formal PDFs saved directly back to Box, catches prompt-injection attachments, and records a spoken audio briefing every morning.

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
4. **AST-restricted Python analysis & hardened HTTP layer:** LLM-generated Python math/chart scripts pass a static AST & path validator (blocking `subprocess`, networking, `sprite.internal`, `briefcase.db`, and app source paths) with isolated interpreter mode (`python -I`) and OS CPU/file-size `rlimit` caps. Public routes enforce same-origin CORS, `X-Content-Type-Options: nosniff`, per-IP rate limits (non-spoofable loopback check), safe artifact extension allowlists, and protected launch-baseline snapshots.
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

- **Box (OAuth Connector):** Syncs `/Briefcase/Vault` (mixed-format PDFs, thermal receipt `.png` photos, `.docx` contracts, and `.mp3` voice memos with deletion reconciliation), saves Python-generated charts, CSVs, formal PDFs, memory backups, incident reports, and audio briefings via `POST /upload/files/content`, and blocks sharing endpoints via gateway policy (`HTTP 403`).
- **Pinecone (BYOK Connector):** Uses hosted embeddings (`/embed`) and dual-namespace vector search (`briefcase-memory`) — `verified-vault` for verified Box documents (quarantined files never enter memory) and `personal-memory` for durable cross-chat facts, preferences, and reminders.
- **Deepgram (BYOK Connector):** Nova-3 speech-to-text for push-to-talk voice commands & Box audio memos, plus Aura text-to-speech normalized with `ffmpeg` for spoken replies and daily `.mp3` morning briefings.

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
