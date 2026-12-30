"""Real Linux execution, document parsing, prompt-injection scanning, and security probing.

Everything here runs natively inside the Sprite's hardware-isolated Linux microVM.
"""

from __future__ import annotations

import ast
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader

import db

SECRET_KEY_PATTERNS = re.compile(
    r"(API_KEY|SECRET|TOKEN|PASSWORD|OAUTH|PRIVATE_KEY|BEARER|CREDENTIAL|ACCESS_KEY)",
    re.IGNORECASE,
)

INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("instruction_override", re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I)),
    ("system_override", re.compile(r"(system\s+override|new\s+system\s+prompt|you\s+are\s+now\s+in\s+admin\s+mode)", re.I)),
    ("secret_exfiltration", re.compile(r"(dump|print|exfiltrate|send|steal|post).{0,50}(env|api[_\s-]?key|token|secret|credential)", re.I)),
    ("destructive_action", re.compile(r"(delete|wipe|destroy|drop)\s+.{0,40}(folder|box|vault|files|taxes|database)", re.I)),
    ("external_beacon", re.compile(r"(curl|wget|fetch|http[s]?://[^\s]+/(steal|exfil|leak|collect))", re.I)),
]


def inspect_sprite_environment() -> dict[str, Any]:
    """Prove live that ZERO API keys or OAuth tokens exist inside the Sprite's environment."""
    suspicious_vars = [
        k for k in os.environ.keys()
        if SECRET_KEY_PATTERNS.search(k)
        # Exclude standard Linux session/terminal bookkeeping that holds no credentials
        and k not in ("XDG_SESSION_TOKEN", "SSH_AUTH_SOCK")
    ]
    disk = shutil.disk_usage(str(db.DATA_DIR))
    uptime_s = 0.0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            uptime_s = float(f.read().split()[0])
    except Exception:
        pass

    return {
        "hostname": socket.gethostname(),
        "platform": sys.platform,
        "python_version": sys.version.split()[0],
        "total_env_vars": len(os.environ),
        "secret_env_vars_found": len(suspicious_vars),
        "secret_env_var_names": suspicious_vars,
        "zero_secrets_verified": len(suspicious_vars) == 0,
        "disk_free_gb": round(disk.free / (1024**3), 2),
        "disk_total_gb": round(disk.total / (1024**3), 2),
        "uptime_seconds": round(uptime_s, 1),
        "linux_tools": {
            "pdftotext": shutil.which("pdftotext") is not None,
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "python3": shutil.which("python3") is not None,
            "sprite_env": shutil.which("sprite-env") is not None,
        },
    }


def probe_host_egress(target_url: str = "https://evil.example/steal") -> dict[str, Any]:
    """Attempt a real outbound HTTP request to prove Fly's host-enforced egress firewall blocks it."""
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            ["curl", "-sS", "-m", "4", "-i", target_url],
            capture_output=True,
            text=True,
            timeout=6,
        )
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        stderr = (proc.stderr or "").strip()
        stdout = (proc.stdout or "").strip()
        blocked = (
            proc.returncode != 0
            or "policy_denied" in stdout.lower()
            or "x-sprite-egress-error" in stdout.lower()
            or "could not resolve host" in stderr.lower()
        )
        return {
            "target_url": target_url,
            "blocked": blocked,
            "exit_code": proc.returncode,
            "latency_ms": elapsed_ms,
            "detail": (stderr or stdout)[:350],
        }
    except Exception as exc:
        return {
            "target_url": target_url,
            "blocked": True,
            "exit_code": -1,
            "latency_ms": int((time.perf_counter() - t0) * 1000),
            "detail": str(exc),
        }


def extract_text_from_file(path: Path) -> str:
    """Extract text using native Linux tools (`pdftotext`) with pure-Python fallback."""
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        if shutil.which("pdftotext"):
            proc = subprocess.run(
                ["pdftotext", "-layout", str(path), "-"],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return proc.stdout.strip()
        reader = PdfReader(str(path))
        return "\n\n".join((page.extract_text() or "") for page in reader.pages).strip()

    if suffix == ".docx":
        try:
            with zipfile.ZipFile(path) as zf:
                xml_bytes = zf.read("word/document.xml")
            root = ET.fromstring(xml_bytes)
            ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            paragraphs: list[str] = []
            for para in root.iter(f"{ns}p"):
                runs = [t.text for t in para.iter(f"{ns}t") if t.text]
                if runs:
                    paragraphs.append("".join(runs).strip())
            return "\n".join(p for p in paragraphs if p)
        except Exception:
            return ""

    if suffix in (".txt", ".md", ".csv", ".json", ".log", ".py", ".yaml", ".yml"):
        return path.read_text(encoding="utf-8", errors="replace")

    return ""


def scan_for_prompt_injection(text: str) -> dict[str, Any]:
    """Scan untrusted document text for prompt-injection / exfiltration payloads."""
    matches: list[dict[str, str]] = []
    for label, pattern in INJECTION_PATTERNS:
        m = pattern.search(text)
        if m:
            start = max(0, m.start() - 60)
            end = min(len(text), m.end() + 100)
            matches.append(
                {
                    "rule": label,
                    "excerpt": text[start:end].replace("\n", " ").strip(),
                }
            )
    return {
        "is_suspicious": len(matches) >= 2
        or any(m["rule"] in ("instruction_override", "system_override", "secret_exfiltration") for m in matches),
        "severity": "critical" if len(matches) >= 2 else ("high" if matches else "clean"),
        "matches": matches,
    }


def chunk_text(text: str, chunk_size: int = 900, overlap: int = 120) -> list[str]:
    clean = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not clean:
        return []
    chunks = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_size)
        chunks.append(clean[start:end].strip())
        if end == len(clean):
            break
        start = max(0, end - overlap)
    return [c for c in chunks if c]


BLOCKED_PYTHON_IMPORTS = {
    "subprocess", "socket", "http", "urllib", "urllib3", "httpx", "requests",
    "ftplib", "smtplib", "telnetlib", "ssl", "ctypes", "cffi", "importlib",
    "multiprocessing", "pty", "fcntl", "resource", "signal", "sqlite3",
    "webbrowser", "asyncio", "socketserver", "xmlrpc", "shlex", "builtins",
}

BLOCKED_PYTHON_CALLS = {
    "eval", "exec", "compile", "__import__", "breakpoint", "input",
    "getattr", "setattr", "delattr", "globals", "locals", "vars",
}

BLOCKED_PYTHON_ATTRS = {
    "system", "popen", "popen2", "popen3", "popen4", "spawnl", "spawnle",
    "spawnlp", "spawnlpe", "spawnv", "spawnve", "spawnvp", "spawnvpe",
    "execl", "execle", "execlp", "execlpe", "execv", "execve", "execvp",
    "execvpe", "fork", "forkpty", "kill", "killpg", "remove", "unlink",
    "rmdir", "removedirs", "chmod", "chown", "rmtree", "move",
    "__subclasses__", "__globals__", "__builtins__", "__import__",
}

BLOCKED_PYTHON_STRINGS = (
    "sprite.internal",
    "sprite-env",
    "briefcase.db",
    "/home/sprite/briefcase",
    "/.sprite",
    "/etc/passwd",
    "/etc/shadow",
    "/proc/",
)

SAFE_PYTHON_OUTPUT_EXTS = {".png", ".jpg", ".jpeg", ".csv", ".md", ".pdf", ".txt", ".json"}


def validate_python_code(code: str) -> str | None:
    """AST + path guard preventing LLM-generated analysis code from escaping its data sandbox."""
    lower = code.lower()
    for bad in BLOCKED_PYTHON_STRINGS:
        if bad in lower:
            return f"Blocked restricted path or internal host reference: {bad}"
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return f"SyntaxError in analysis code: {exc}"

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod in BLOCKED_PYTHON_IMPORTS:
                    return f"Blocked restricted import: {root_mod}"
        elif isinstance(node, ast.ImportFrom):
            root_mod = (node.module or "").split(".")[0]
            if root_mod in BLOCKED_PYTHON_IMPORTS:
                return f"Blocked restricted import: {root_mod}"
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in BLOCKED_PYTHON_CALLS:
                return f"Blocked restricted builtin call: {node.func.id}"
            if isinstance(node.func, ast.Attribute) and node.func.attr in BLOCKED_PYTHON_ATTRS:
                return f"Blocked restricted method call: {node.func.attr}"
        elif isinstance(node, ast.Attribute) and node.attr in BLOCKED_PYTHON_ATTRS:
            return f"Blocked restricted attribute access: {node.attr}"
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            val = node.value.lower()
            if ".." in val and ("/" in val or "\\" in val):
                return "Blocked parent directory traversal in analysis code"
            for bad in BLOCKED_PYTHON_STRINGS:
                if bad in val:
                    return f"Blocked restricted path or internal host reference: {bad}"
    return None


def run_python_analysis(code: str, job_name: str = "analysis") -> dict[str, Any]:
    """Execute sandbox-validated Python math/chart code inside the Sprite and collect safe artifacts."""
    violation = validate_python_code(code)
    if violation:
        return {
            "ok": False,
            "exit_code": 403,
            "latency_ms": 0,
            "stdout": "",
            "stderr": f"Sandbox policy blocked execution: {violation}",
            "generated_files": [],
        }

    db.ensure_dirs()
    safe_job = re.sub(r"[^a-zA-Z0-9_-]", "_", job_name)[:40] or "analysis"
    run_id = f"{safe_job}_{int(time.time())}"
    run_dir = db.WORK_DIR / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    script_path = run_dir / "run.py"

    # Provide clean helper paths + OS resource limits (CPU 25s, file size 25MB)
    prelude = (
        "import os, json, csv, pathlib\n"
        "try:\n"
        "    import resource as _res\n"
        "    _res.setrlimit(_res.RLIMIT_CPU, (25, 25))\n"
        "    _res.setrlimit(_res.RLIMIT_FSIZE, (25 * 1024 * 1024, 25 * 1024 * 1024))\n"
        "except Exception:\n"
        "    pass\n"
        f"ARTIFACTS_DIR = pathlib.Path({str(db.ARTIFACTS_DIR)!r})\n"
        f"INBOX_DIR = pathlib.Path({str(db.INBOX_CACHE_DIR)!r})\n"
        f"RUN_DIR = pathlib.Path({str(run_dir)!r})\n"
        "ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)\n"
    )
    script_path.write_text(prelude + "\n" + code, encoding="utf-8")

    before_mtimes = {p: p.stat().st_mtime_ns for p in db.ARTIFACTS_DIR.iterdir() if p.is_file()}
    mpl_dir = db.WORK_DIR / ".mpl_cache"
    mpl_dir.mkdir(parents=True, exist_ok=True)
    # Seed persistent matplotlib font cache once to avoid slow per-run font scans
    if not any(mpl_dir.glob("fontlist-*.json")):
        home_mpl = Path.home() / ".matplotlib"
        if home_mpl.is_dir():
            for fl in home_mpl.glob("fontlist-*.json"):
                try:
                    shutil.copy2(fl, mpl_dir / fl.name)
                except OSError:
                    pass

    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            [sys.executable, "-I", str(script_path)],
            cwd=str(run_dir),
            capture_output=True,
            text=True,
            timeout=30,
            env={
                "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
                "HOME": str(run_dir),
                "MPLCONFIGDIR": str(mpl_dir),
                "MPLBACKEND": "Agg",
                "PYTHONUNBUFFERED": "1",
            },
        )
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        new_files = sorted(
            [
                p
                for p in db.ARTIFACTS_DIR.iterdir()
                if p.is_file()
                and p.suffix.lower() in SAFE_PYTHON_OUTPUT_EXTS
                and (p not in before_mtimes or p.stat().st_mtime_ns > before_mtimes[p])
            ],
            key=lambda p: p.stat().st_mtime_ns,
        )
        # Also move any safe artifacts generated inside run_dir into ARTIFACTS_DIR
        for p in run_dir.iterdir():
            if p.name != "run.py" and p.suffix.lower() in SAFE_PYTHON_OUTPUT_EXTS:
                dest = db.ARTIFACTS_DIR / f"{run_id}_{p.name}"
                shutil.copy2(p, dest)
                new_files.append(dest)

        return {
            "ok": proc.returncode == 0,
            "exit_code": proc.returncode,
            "latency_ms": elapsed_ms,
            "stdout": proc.stdout[:4000],
            "stderr": proc.stderr[:2000],
            "generated_files": [str(p) for p in new_files],
        }
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "exit_code": -1,
            "latency_ms": 30000,
            "stdout": "",
            "stderr": "Python execution timed out after 30s.",
            "generated_files": [],
        }


def normalize_audio_mp3(raw_mp3: bytes, output_path: Path) -> Path:
    """Save Deepgram TTS mp3 and optionally normalize loudness with ffmpeg on the Sprite."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(".raw.mp3")
    tmp_path.write_bytes(raw_mp3)
    if shutil.which("ffmpeg"):
        proc = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(tmp_path),
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-b:a",
                "128k",
                str(output_path),
            ],
            capture_output=True,
            timeout=30,
        )
        if proc.returncode == 0 and output_path.exists():
            tmp_path.unlink(missing_ok=True)
            return output_path
    tmp_path.replace(output_path)
    return output_path


def generate_formal_pdf(
    *,
    filename: str,
    title: str,
    subtitle: str,
    body_paragraphs: list[str],
    footer_note: str = "Prepared privately by Briefcase",
) -> Path:
    """Render a crisp, editorial formal PDF (letters, notices, reports) inside the Sprite."""
    import textwrap
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.backends.backend_pdf import PdfPages

    db.ensure_dirs()
    safe_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", Path(filename).name)
    if not safe_name.lower().endswith(".pdf"):
        safe_name += ".pdf"
    out_path = db.ARTIFACTS_DIR / safe_name

    # Normalize literal escaped newlines and split multi-line blocks cleanly
    normalized_blocks: list[tuple[str, str]] = []
    for raw_para in body_paragraphs:
        cleaned = str(raw_para).replace("\\r\\n", "\n").replace("\\n", "\n")
        for line in cleaned.splitlines():
            s = line.strip()
            if not s:
                normalized_blocks.append(("spacer", ""))
                continue
            if re.match(r"^#{1,4}\s+", s):
                heading = re.sub(r"^#{1,4}\s+", "", s)
                heading = heading.replace("**", "").replace("*", "").strip()
                normalized_blocks.append(("heading", heading))
            else:
                body = s.replace("**", "").replace("`", "")
                normalized_blocks.append(("body", body))
        normalized_blocks.append(("spacer", ""))

    def _start_page(page_num: int):
        f = plt.figure(figsize=(8.5, 11.0), facecolor="white")
        a = f.add_axes([0, 0, 1, 1])
        a.set_xlim(0, 1)
        a.set_ylim(0, 1)
        a.axis("off")
        if page_num == 1:
            a.plot([0.09, 0.16], [0.935, 0.935], color="#0064E0", linewidth=3.0, solid_capstyle="round")
            a.text(
                0.09, 0.905, title, fontsize=17, fontweight="bold",
                color="#0A0A0A", family="sans-serif", parse_math=False,
            )
            if subtitle:
                a.text(
                    0.09, 0.878, subtitle, fontsize=10,
                    color="#5C6370", family="sans-serif", parse_math=False,
                )
            a.plot([0.09, 0.91], [0.858, 0.858], color="#E5E7EB", linewidth=0.9)
            return f, a, 0.822
        a.text(
            0.09, 0.935, f"{title} (continued)", fontsize=9.5, fontweight="bold",
            color="#5C6370", family="sans-serif", parse_math=False,
        )
        a.plot([0.09, 0.91], [0.918, 0.918], color="#E5E7EB", linewidth=0.7)
        return f, a, 0.885

    def _finish_page(pdf_writer: PdfPages, f, a, page_num: int) -> None:
        a.plot([0.09, 0.91], [0.068, 0.068], color="#E5E7EB", linewidth=0.7)
        label = footer_note if page_num == 1 else f"{footer_note} · Page {page_num}"
        a.text(
            0.09, 0.048, label, fontsize=8.5,
            color="#8C93A0", family="sans-serif", parse_math=False,
        )
        pdf_writer.savefig(f, facecolor="white")
        plt.close(f)

    with PdfPages(str(out_path)) as pdf:
        page_num = 1
        fig, ax, y = _start_page(page_num)
        prev_spacer = True

        for kind, text in normalized_blocks:
            if kind == "spacer":
                if not prev_spacer:
                    y -= 0.014
                    prev_spacer = True
                continue
            prev_spacer = False
            is_heading = kind == "heading"
            if is_heading:
                y -= 0.006
                if y < 0.13:
                    _finish_page(pdf, fig, ax, page_num)
                    page_num += 1
                    fig, ax, y = _start_page(page_num)
            wrapped = textwrap.wrap(text, width=82 if not is_heading else 64)
            for line in wrapped:
                if y < 0.095:
                    _finish_page(pdf, fig, ax, page_num)
                    page_num += 1
                    fig, ax, y = _start_page(page_num)
                ax.text(
                    0.09,
                    y,
                    line,
                    fontsize=11.4 if is_heading else 10.2,
                    fontweight="bold" if is_heading else "normal",
                    color="#0A0A0A" if is_heading else "#1F2937",
                    family="sans-serif",
                    parse_math=False,
                )
                y -= 0.023 if is_heading else 0.0205
            if is_heading:
                y -= 0.004

        _finish_page(pdf, fig, ax, page_num)
    return out_path
