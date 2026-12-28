# Briefcase — Zero-Trust Personal Chief of Staff on Fly.io Sprites 2

Built for **Fly.io Hack-mas 2026**.

**Live Demo:** https://briefcase-capbf.sprites.app

**Briefcase** is a voice-first personal operations agent that lives on a persistent **Fly.io Sprite** Linux microVM — with **zero API keys or OAuth tokens anywhere inside the VM**, **strict host-enforced egress lockdown**, **live ~300ms Sprite checkpoints**, and **scheduled morning audio briefings**.

---

## Why This Only Works Cleanly on Fly.io Sprites 2

1. **Zero-Secret-In-Sandbox Connectors (`http://sprite.internal/v1/gateway/...`):**
   Every call to **Box**, **Pinecone**, **Deepgram**, your **LLM**, and even **Sprites Control** (checkpoints & egress audit) routes through Fly's host gateway. Running `env` inside the Sprite proves **0 secrets**.
2. **Air-Gapped Host-Enforced Egress (`{"rules": [{"domain": "*", "action": "deny"}]}`):**
   Even though Briefcase executes real Python scripts, `pdftotext`, `ffmpeg`, and `matplotlib` against untrusted personal files, arbitrary outbound internet is hard-blocked on the host outside the microVM.
3. **Gateway Endpoint Block-Lists (`403 Forbidden — endpoint not allowed`):**
   The Box connector explicitly blocks `/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, and `/2.0/web_links*` at the Fly gateway — so even a prompt-injected agent cannot share your vault or add attackers.
4. **~300ms Live Checkpoints + Scheduled Automations:**
   Before ingesting untrusted Box files, Briefcase snapshots the Sprite filesystem so you can roll back in ~300ms. A Sprite Scheduled Automation wakes the sleeping Sprite every morning to synthesize and upload a Deepgram `.mp3` briefing to Box, then sleeps back to zero.

```mermaid
flowchart LR
    User["User (Voice / Web UI)"] <-->|HTTPS per-service URL| Sprite["Fly.io Sprite (Ubuntu Linux · 0 env secrets · Air-gapped Egress)"]
    Sprite -->|pdftotext · ffmpeg · Python| Local["Durable Disk (SQLite + Charts + Audio)"]
    Sprite -->|"http://sprite.internal/v1/gateway/..."| GW["Fly.io Sprites Connector Gateway"]
    GW -->|Box OAuth + blocked_endpoints| Box["Box (/Inbox · /Organized · /Briefings · /Quarantine)"]
    GW -->|Pinecone BYOK| Pinecone["Pinecone (Verified Semantic Memory)"]
    GW -->|Deepgram BYOK| Deepgram["Deepgram (Nova-3 STT + Aura TTS)"]
    GW -->|OpenRouter Managed / Gemini / Claude| LLM["Frontier LLM"]
    GW -->|Custom API · Scoped| Control["Sprites Control API (Checkpoints + Egress Audit)"]
```

---

## Partner Integrations (Sprites Connectors)

- **Box (Official OAuth Connector):** Pulls files from `/Briefcase/Inbox`, uploads Python-generated charts/CSVs/briefings via `POST /upload/files/content`, organizes clean files into `/Briefcase/Organized`, and isolates prompt-injection threats into `/Briefcase/Quarantine`.
- **Pinecone (Official BYOK Connector):** Generates hosted embeddings (`/embed`) and indexes verified document chunks into `briefcase-memory` (`trust_status == "verified"`). Quarantined files never touch Pinecone.
- **Deepgram (Official BYOK Connector):** Nova-3 STT (`/v1/listen`) for push-to-talk voice commands & dropped audio memos, plus Aura TTS (`/v1/speak`) + Sprite `ffmpeg` loudness normalization for spoken replies and daily `.mp3` briefings.

---

## Quickstart & Deployment

1. **Authenticate with Fly.io:**
   ```bash
   fly auth login
   ```
2. **Deploy Briefcase to a new Sprite:**
   ```bash
   ./scripts/deploy_to_sprite.sh
   ```
3. **Connect Sprites Connectors in Fly Dashboard (`Sandboxes -> Connectors`):**
   - **Box** (OAuth)
   - **Pinecone** (API key)
   - **Deepgram** (API key)
   - **LLM** — **Google Gemini** (free AI Studio key), **OpenRouter**, **Anthropic**, or **OpenAI**
   *(Checkpoints, Scheduled Automations, and Fly Egress Audit Logs run natively via `sprite-env` with zero tokens!)*
4. **Enforce Air-Gap Egress & Box Connector Block-Lists:**
   ```bash
   ./scripts/lockdown_policies.sh
   ```
5. **Run local smoke checks:**
   ```bash
   .venv/bin/python backend/test_smoke.py
   ```
