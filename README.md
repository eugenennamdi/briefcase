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

## Why Briefcase Runs on a Fly.io Sprite

Underneath its calm, distraction-free interface, Briefcase runs inside its own hardware-isolated Ubuntu Linux **Sprite** with strict privacy boundaries verifiable live in **Safety**:

1. **Zero passwords or API keys on the computer:** Every call to **Box**, **Pinecone**, **Deepgram**, and **Google Gemini** routes through `http://sprite.internal/v1/gateway/...`. Running `env` inside the Sprite returns **0 secret variables**.
2. **Internet access locked off at the host:** The Sprite runs under a strict `{"rules":[{"domain":"*","action":"deny"}]}` egress policy. Any unauthorized outbound request (such as `evil.example`) fails at Fly's host firewall and appears in **Safety → Activity → Blocked**.
3. **Box sharing endpoints blocked at the gateway:** The Box connector enforces `blocked_endpoints` on `/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, and `/2.0/web_links*`, returning real `HTTP 403` denials if a hijacked attachment ever attempts to share your files.
4. **Instant Restore Points & Scheduled Morning Briefings:** Before reading untrusted files, Briefcase creates a native `sprite-env` snapshot for ~300ms undo. A scheduled Sprite automation wakes from sleep-to-zero every morning at `07:30 UTC`, records a Deepgram `.mp3` briefing normalized with `ffmpeg`, saves it to Box, and sleeps again.
5. **Real Multimodal & Linux Processing:** Native `pdftotext`, stdlib `.docx` extraction, `ffmpeg` audio normalization, Python + `matplotlib` analysis, and Gemini Vision OCR for phone receipt photos & scanned PDFs — all protected by prompt-injection quarantine and per-IP rate limiting.

```mermaid
flowchart LR
    User["You (Voice / Web / Mobile)"] <-->|HTTPS| Sprite["Fly.io Sprite (Ubuntu · 0 env secrets · Internet locked off)"]
    Sprite -->|pdftotext · docx · ffmpeg · Python| Local["Durable Disk (SQLite · Threads · Memory · Charts · Audio)"]
    Sprite -->|"http://sprite.internal/v1/gateway/..."| GW["Fly.io Sprites Connector Gateway"]
    GW -->|Box OAuth + blocked_endpoints| Box["Box (/Inbox · /Organized · /Briefings · /Quarantine)"]
    GW -->|Pinecone BYOK| Pinecone["Pinecone (verified-vault + personal-memory)"]
    GW -->|Deepgram BYOK| Deepgram["Deepgram (Nova-3 STT · Aura TTS)"]
    GW -->|Gemini BYOK| LLM["Gemini 2.5 Flash (Reasoning & Vision OCR)"]
```

---

## Partner Connectors Used

- **Box (OAuth Connector):** Syncs `/Briefcase/Inbox` (including deletion reconciliation), saves Python-generated charts, CSVs, formal PDFs, memory backups, incident reports, and audio briefings via `POST /upload/files/content`, and blocks sharing endpoints via gateway policy (`HTTP 403`).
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
