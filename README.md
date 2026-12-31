<div align="center">
  <img src="frontend/public/briefcase-emblem.png" width="68" alt="Briefcase emblem" />
  <h1>Briefcase</h1>
  <p><strong>Your private AI for your files — running air-gapped on Fly.io Sprites with zero stored secrets.</strong></p>
  <p>
    <a href="https://briefcase-capbf.sprites.app"><strong>Launch Live App ↗</strong></a>
    &nbsp;·&nbsp;
    <a href="#verify-live-in-30-seconds-for-judges">30-Second Judge Guide</a>
    &nbsp;·&nbsp;
    <a href="#architecture--defense-in-depth">Security Architecture</a>
    &nbsp;·&nbsp;
    <a href="#deploy-your-own-on-flyio-sprites">Deploy Your Own</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Fly.io-Sprites_2-6366F1?style=flat-square" alt="Fly.io Sprites 2" />
    <img src="https://img.shields.io/badge/Box-OAuth_Connector-0061D5?style=flat-square" alt="Box OAuth Connector" />
    <img src="https://img.shields.io/badge/Pinecone-Embed_%2B_Rerank-111111?style=flat-square" alt="Pinecone Hosted Inference" />
    <img src="https://img.shields.io/badge/Deepgram-Nova--3_%2B_Aura--2-13EF93?style=flat-square" alt="Deepgram Nova-3 + Aura-2" />
    <img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT License" />
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/hero-light.png" alt="Briefcase Light Mode Hero" width="100%" />
</p>

Drop receipts, thermal photos, leases, Word contracts, or voice memos into Box. Ask Briefcase anything by voice or text — it reads every format natively, remembers your personal details and deadlines across conversations, executes real sandboxed Python inside its own Linux VM to build verified charts and CSV ledgers, drafts ready-to-sign formal PDFs saved straight back to Box, isolates prompt-injection attachments before they can touch your memory, and records a spoken morning briefing at `07:30 UTC` before sleeping back to zero.

---

## Why Only Fly.io Sprites?

Briefcase isn't a stateless wrapper around an LLM API. Its core guarantee — **an agent that can run real Python and Linux binaries on untrusted personal documents without ever being able to steal your keys or leak your files** — relies on four Fly.io Sprites primitives working together:

| Capability | Typical Serverless AI Agent | Briefcase on Fly.io Sprites |
| --- | --- | --- |
| **API Keys & OAuth Tokens** | Stored in `.env` / process memory — one prompt-injection RCE dumps everything | **0 secrets inside the VM.** Every call to Box, Pinecone, Deepgram & Gemini proxies through `http://sprite.internal/v1/gateway/...` |
| **Outbound Internet Access** | Open egress by default — compromised code can `curl` files anywhere | **Host-enforced air-gap** (`{"rules":[{"domain":"*","action":"deny"}]}`). Even `evil.example` DNS lookup fails at the host firewall |
| **Cloud Storage Blast Radius** | Broad OAuth scope can share, overwrite, or wipe folders | **Gateway-enforced Box policy:** `/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, `/2.0/web_links*` return `HTTP 403`, and Fly's append-only Box connector blocks destructive `PUT`/`DELETE` file ops |
| **State, Compute & Recovery** | Cold containers, no real disk, no instant rollback | **Persistent Ubuntu VM (`100 GB` disk):** runs `pdftotext`, `python3`, `matplotlib`, `ffmpeg`, SQLite, **~300ms `sprite-env` checkpoint rewind**, and `07:30 UTC` `sleep_if_woken` cron (< **$1/mo** actual usage) |

---

## Verify Live in 30 Seconds (For Judges)

Open **[https://briefcase-capbf.sprites.app](https://briefcase-capbf.sprites.app)** — no sign-up required:

1. **Trigger & Rewind a Live Prompt-Injection Attack (1 click):** Click **"Simulate a prompt-injection attack"** on the Hero. Briefcase drops `FedEx_Customs_Invoice_9921.pdf` (hidden white-on-white prompt injection) into Box, quarantines it locally before Pinecone indexing, writes a forensic report into Box `/Briefcase/Quarantine`, and renders a live inline `SafetyCard` verifying **0 env keys**, **`evil.example` blocked at host**, **Box `/2.0/collaborations` `HTTP 403`**, and **0 Pinecone vectors**. Click **"Rewind Sprite (~300ms)"** to watch the live microVM restore its pre-ingest checkpoint and automatically reconnect.
2. **Run Real Sandboxed Linux Python + Box Write-Back:** Click **"Total my Q4 spending & chart it"**. Briefcase executes real Python (`csv` + `matplotlib`) inside the Sprite VM to compute penny-exact totals (**`$1,199.99`** Travel + **`$148.40`** Software = **`$1,348.39`**), renders the bar chart inline, uploads both `q4_spending_chart.png` and `q4_receipts_summary.csv` to Box `/Briefcase/Organized`, and lets you expand the tool trace to inspect the exact executed Python script & `stdout` or click **Box ↗**.
3. **Inspect Multimodal Box Files + Pinecone Rerank + Deepgram Nova-3:** Open **Files** → click `Tartine_Coffee_Receipt_SF.png` (real thermal receipt image + structured Gemini Vision OCR + `Open in Box ↗`) and `Voice_Memo_CPA_Prep.mp3` (inline audio + Deepgram Nova-3 transcript with confidence & duration). Then click **"Check my CPA voice note & Jan deadlines"** to see cross-file recall powered by Pinecone `/embed` + `/rerank` (`bge-reranker-v2-m3`).
4. **Audit Live Sprite Telemetry & Sleep-to-Zero Cron:** Open **Safety** to inspect live Sprite runtime specs (`pdftotext`, `ffmpeg`, `python3`, `sprite-env`, free disk), live **Gateway / Blocked** logs (`DENY` egress + `403` Box blocks), and restorable snapshots; open **Briefings** to play the `07:30 UTC` daily `ffmpeg`-normalized Deepgram Aura-2 audio briefing and inspect its `sleep_if_woken` run history (`exit 0`).

---

## Product Tour

| Live Attack Containment & ~300ms Rewind | Sandboxed Sprite Python Math, Chart & Box Save |
| --- | --- |
| ![Prompt Injection Containment Card](docs/screenshots/attack-defense.png) | ![Q4 Python Math and Matplotlib Chart](docs/screenshots/python-chart.png) |

| Thermal Receipt Vision OCR & Box Quick-Look | Workspace Safety, Live Gateway & Snapshots |
| --- | --- |
| ![Tartine Thermal Receipt Vision OCR](docs/screenshots/receipt-vision.png) | ![Workspace Safety Drawer](docs/screenshots/safety-drawer.png) |

| Obsidian Dark Mode | Mobile-First (iPhone `390×844`) |
| --- | --- |
| ![Briefcase Dark Mode Hero](docs/screenshots/hero-dark.png) | <div align="center"><img src="docs/screenshots/mobile-hero.png" alt="Briefcase Mobile Hero" width="245" /></div> |

---

## Architecture & Defense-in-Depth

```mermaid
flowchart LR
    User["You (Voice / Desktop / Mobile)"] <-->|HTTPS| Sprite["Fly.io Sprite (Ubuntu · 0 env secrets · Internet locked off)"]
    Sprite -->|"pdftotext · docx · ffmpeg · python3"| Local["Persistent Disk (SQLite · Threads · Memory · Charts · Audio)"]
    Sprite -->|"http://sprite.internal/v1/gateway/..."| GW["Fly.io Sprites Connector Gateway"]
    GW -->|"Box OAuth + blocked_endpoints"| Box["Box (/Vault · /Organized · /Briefings · /Quarantine)"]
    GW -->|"Pinecone BYOK"| Pinecone["Pinecone (/embed + /rerank · 2 namespaces)"]
    GW -->|"Deepgram BYOK"| Deepgram["Deepgram (Nova-3 STT · Aura-2 TTS)"]
    GW -->|"Gemini BYOK"| LLM["Gemini 2.5 Flash (Reasoning & Vision OCR)"]
```

Prompt-injection text heuristics alone are never a complete boundary — Briefcase layers application-level screening on top of hard Fly.io Sprite containment that **still holds even if a novel payload evades text scanning**:

1. **Zero secrets inside the VM:** Every external provider call routes exclusively over `http://sprite.internal/v1/gateway/...`. Running `env` inside the Sprite returns **0 secret variables**.
2. **Host-enforced internet air-gap:** `scripts/lockdown_policies.sh` enforces `{"rules":[{"domain":"*","action":"deny"}]}` at the host firewall. Any unauthorized egress attempt fails at DNS/network level and logs live to **Safety → Activity → Blocked**.
3. **Gateway-enforced Box policy & append-only safety:** Fly's Box connector enforces `blocked_endpoints` (`/2.0/collaborations*`, `/2.0/shared_items*`, `/2.0/users*`, `/2.0/web_links*` → `HTTP 403`) and intentionally blocks destructive `PUT`/`DELETE /2.0/files/*` operations. Suspicious files are quarantined locally (cached bytes unlinked, `HTTP 403` on file download, zero Pinecone vectors indexed) with a forensic markdown incident report uploaded to Box `/Briefcase/Quarantine`.
4. **Hardened Python Analysis Sandbox & HTTP Layer:** LLM-generated Python runs with `python -I` inside an isolated per-run output directory, enforced by a strict import allowlist AST validator (blocking aliases, dunders, shell/socket modules), a CPython `sys.addaudithook` runtime guard (blocking sockets, subprocesses, symlinks, and reads of `briefcase.db` / `backend/` / `.env`), and OS `RLIMIT_CPU` / `RLIMIT_FSIZE` / `RLIMIT_NOFILE` caps. HTTP endpoints enforce SPA path-traversal checks, same-origin CORS, non-spoofable rate limits, bounded `10 MB` uploads & `.docx` ZIP-bomb caps, `<untrusted_document>` prompt delimiters, and protected launch-baseline snapshots.
5. **Instant Checkpoints & Sleep-to-Zero Automation:** Native `sprite-env` checkpoints power instant pre-ingest undo and manual restore points. The `07:30 UTC` `morning-briefing` cron wakes the Sprite, syncs Box, synthesizes and `ffmpeg`-normalizes (`loudnorm`) the spoken briefing, uploads it to Box `/Briefcase/Briefings`, and sleeps back to zero (`$0.74` total monthly usage under a `$15.00` spend cap).

---

## Partner Connectors (Sprites Gateway)

| Partner | Connector Type | How Briefcase Uses It |
| --- | --- | --- |
| **Box** | OAuth (`root_readwrite` + `blocked_endpoints`) | Syncs `/Briefcase/Vault` (PDFs, `.png`/`.jpg` receipt photos, `.docx` contracts, `.mp3`/`.wav` voice memos with ETag versioning + deletion reconciliation); uploads charts, CSVs, signed-ready PDFs, memory snapshots, briefings & forensic incident reports via `POST /upload/files/content` (with `409` automatic versioning + `Open in Box ↗` links); blocks sharing & user enumeration at Fly's gateway (`HTTP 403`). |
| **Pinecone** | BYOK (`llama-text-embed-v2` + `bge-reranker-v2-m3`) | Two-stage **Pinecone Hosted Inference** (`/embed` + `/rerank`) across dual isolated namespaces: `verified-vault` (poison-proof verified Box chunks only) and `personal-memory` (cross-chat durable facts & reminders with full edit/completion/deletion vector sync). |
| **Deepgram** | BYOK (`nova-3` + `aura-2`) | **Nova-3** speech-to-text (capturing confidence & duration telemetry) for browser push-to-talk voice commands and Box `.mp3` voice memos; **Aura-2** text-to-speech normalized via `ffmpeg` (`loudnorm`) for spoken replies and unattended daily morning briefings. |
| **Google Gemini** | BYOK (`gemini-2.5-flash`) | Multi-step tool-calling agent orchestration, document metadata/deadline extraction, and multimodal Vision OCR for thermal receipt photos & scanned image-only PDFs. |

---

## Project Structure

```text
briefcase/
├── backend/
│   ├── server.py          # FastAPI app, SSE event stream, hardened file/artifact/checkpoint APIs
│   ├── agent.py           # Tool-calling agent loop, Box sync/quarantine, memory & daily briefings
│   ├── connectors.py      # Zero-secret Fly.io Sprites Gateway client (Box, Pinecone, Deepgram, Gemini)
│   ├── linux_tools.py     # Strict AST + sys.addaudithook Python sandbox, pdftotext, docx, fpdf2, ffmpeg
│   ├── db.py              # WAL SQLite state (documents, threads, personal memory, briefings, audit logs)
│   └── test_smoke.py      # End-to-end self-check suite (sandbox escapes, prompt-injection, API routes)
├── frontend/              # React + TypeScript + Tailwind editorial UI (Light/Dark + Mobile 390px)
├── demo_data/             # Reproducible vault generator (receipts, lease, SOW, voice memo, attack PDF)
├── scripts/
│   ├── deploy_to_sprite.sh    # One-command Sprite provisioning, build, HTTP service & 07:30 UTC cron
│   └── lockdown_policies.sh   # Host egress air-gap + Box connector blocked_endpoints enforcement
└── docs/screenshots/      # Live screenshots captured directly from briefcase-capbf.sprites.app
```

---

## Deploy Your Own on Fly.io Sprites

```bash
# 1. Authenticate with Fly.io
fly auth login

# 2. Provision & deploy Briefcase to your Sprite (installs poppler-utils, ffmpeg, venv, HTTP service & 07:30 UTC cron)
./scripts/deploy_to_sprite.sh

# 3. Connect Box, Pinecone, Deepgram, and Google Gemini in Fly Dashboard -> Sandboxes -> Connectors
# 4. Enforce host internet air-gap, Box endpoint block-lists, and a monthly spend cap
./scripts/lockdown_policies.sh
fly sprites spend-limit set briefcase 15

# Run the local security & functional smoke suite
.venv/bin/python backend/test_smoke.py
```

---

## License

Released under the [MIT License](LICENSE).
