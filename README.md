# Briefcase

**Your private AI for your files — built on Fly.io Sprites 2 for Hack-mas 2026.**

**Live App:** https://briefcase-capbf.sprites.app

Drop receipts, contracts, PDFs, or voice notes into Box. Ask Briefcase anything by voice or text — it reads your files, runs real math and builds charts & spreadsheets, drafts ready-to-sign formal PDFs (like a lease non-renewal notice), catches sketchy prompt-injection attachments, and records a 60-second audio briefing every morning.

| Light Studio | Dark Studio |
| --- | --- |
| ![Briefcase Light Studio](docs/screenshots/hero-light.png) | ![Briefcase Dark Studio](docs/screenshots/hero-dark.png) |

| 1-Click Formal PDF Drafting & Citations | Instant `⌘K` Spotlight Palette |
| --- | --- |
| ![Formal PDF Flow](docs/screenshots/pdf-flow.png) | ![Spotlight Command Palette](docs/screenshots/spotlight.png) |

---

## Why Briefcase Runs on a Fly.io Sprite

Underneath its calm, distraction-free interface, Briefcase runs inside its own hardware-isolated Ubuntu Linux **Sprite** with strict privacy boundaries that you can verify live in the **Safety** drawer:

1. **No passwords or API keys stored on the computer:** Every call to **Box**, **Pinecone**, **Deepgram**, and **Google Gemini** routes through `http://sprite.internal/v1/gateway/...`. Running `env` inside the Sprite returns **0 secret variables**.
2. **Internet access locked off at the host:** The Sprite runs under a strict `{"rules":[{"domain":"*","action":"deny"}]}` egress policy. Any rogue outbound attempt (like `evil.example`) fails at Fly's host firewall and appears in the live **Safety → Activity log**.
3. **Box sharing endpoints blocked at the gateway:** The Box connector enforces `blocked_endpoints` on `/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, and `/2.0/web_links*`, returning real `HTTP 403` denials if a hijacked document ever tries to share your files.
4. **~300ms Safety Snapshots & Scheduled Morning Briefings:** Before reading new files, Briefcase saves a native `sprite-env` checkpoint so you can undo in ~300ms. A scheduled Sprite automation wakes from sleep-to-zero every morning, records a Deepgram `.mp3` briefing normalized with `ffmpeg`, saves it to Box, and sleeps again.

```mermaid
flowchart LR
    User["You (Voice / Web)"] <-->|HTTPS| Sprite["Fly.io Sprite (Ubuntu · 0 env secrets · Internet locked off)"]
    Sprite -->|pdftotext · ffmpeg · Python| Local["Durable Disk (SQLite · Charts · Audio)"]
    Sprite -->|"http://sprite.internal/v1/gateway/..."| GW["Fly.io Sprites Connector Gateway"]
    GW -->|Box OAuth + blocked_endpoints| Box["Box (/Inbox · /Organized · /Briefings · /Quarantine)"]
    GW -->|Pinecone BYOK| Pinecone["Pinecone (Private File Memory)"]
    GW -->|Deepgram BYOK| Deepgram["Deepgram (Nova-3 STT · Aura TTS)"]
    GW -->|Gemini / OpenRouter / Claude| LLM["AI Reasoning"]
```

---

## Partner Connectors Used

- **Box (OAuth Connector):** Syncs `/Briefcase/Inbox`, saves Python-generated charts, CSVs, incident reports, and audio briefings via `POST /upload/files/content`, and blocks sharing endpoints via gateway policy.
- **Pinecone (BYOK Connector):** Uses hosted embeddings (`/embed`) and dual-namespace vector search (`briefcase-memory`) — `verified-vault` for verified Box documents (quarantined files never enter memory) and `personal-memory` for durable cross-chat facts, preferences, and reminders.
- **Deepgram (BYOK Connector):** Nova-3 speech-to-text for voice commands & audio memos, plus Aura text-to-speech normalized with `ffmpeg` for spoken replies and daily `.mp3` morning briefings.

---

## Deploy Your Own

```bash
# 1. Sign in to Fly.io
fly auth login

# 2. Deploy Briefcase to your Sprite (installs pdftotext, ffmpeg, Python venv, HTTP service & cron)
./scripts/deploy_to_sprite.sh

# 3. Connect Box, Pinecone, Deepgram, and an LLM in Fly Dashboard -> Sandboxes -> Connectors
# 4. Enforce air-gap egress & Box endpoint block-lists
./scripts/lockdown_policies.sh

# Run local smoke checks
.venv/bin/python backend/test_smoke.py
```
